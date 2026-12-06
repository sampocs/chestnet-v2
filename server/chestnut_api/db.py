"""The SQLite connection, transactions and migrations.

The app shares one connection across request threads. Every read and write goes through `transaction`,
which serialises them on a module-level lock: a pull must never see a push half-applied (it could skip
a change_seq that is then committed below its position), and `users.last_seq` must never race.
"""

import contextlib
import pathlib
import re
import sqlite3
import threading
from collections.abc import Iterator

import fastapi

MIGRATIONS_DIR = pathlib.Path(__file__).parent / "migrations"
_MIGRATION_NAME = re.compile(r"^(\d{4})_.+\.sql$")

_LOCK = threading.Lock()


def connect(path: str) -> sqlite3.Connection:
    connection = sqlite3.connect(path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("PRAGMA foreign_keys=ON")
    connection.execute("PRAGMA busy_timeout=5000")
    return connection


@contextlib.contextmanager
def transaction(connection: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """One serialised transaction: commits on success, rolls back if the block raises."""
    with _LOCK, connection:
        # IMMEDIATE takes SQLite's write lock up front, so the block is one consistent snapshot even if a
        # second process (e.g. a stray uvicorn worker) ever opens the same file.
        connection.execute("BEGIN IMMEDIATE")
        yield connection


def migrate(
    connection: sqlite3.Connection, migrations_dir: pathlib.Path = MIGRATIONS_DIR
) -> None:
    """Apply each `NNNN_*.sql` newer than `PRAGMA user_version`, each in its own transaction."""
    current = connection.execute("PRAGMA user_version").fetchone()[0]
    for number, path in _migrations(migrations_dir):
        if number <= current:
            continue

        # The script and its version bump commit together, so a failing migration leaves the old version.
        with _LOCK, connection:
            connection.executescript(
                f"BEGIN IMMEDIATE;\n{path.read_text()}\nPRAGMA user_version = {number};"
            )


def next_seq(connection: sqlite3.Connection, user_id: str) -> int:
    """Take the user's next change_seq. Call inside `transaction` so the bump commits with the row it stamps."""
    row = connection.execute(
        "UPDATE users SET last_seq = last_seq + 1 WHERE id = ? RETURNING last_seq",
        (user_id,),
    ).fetchone()
    if row is None:
        raise LookupError(f"user {user_id} does not exist")
    return row["last_seq"]


def request_connection(request: fastapi.Request) -> sqlite3.Connection:
    """FastAPI dependency: the app's shared connection."""
    return request.app.state.connection


def _migrations(migrations_dir: pathlib.Path) -> list[tuple[int, pathlib.Path]]:
    matches = [
        (_MIGRATION_NAME.match(path.name), path) for path in migrations_dir.iterdir()
    ]
    return sorted((int(match.group(1)), path) for match, path in matches if match)
