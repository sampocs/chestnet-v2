import pathlib
import sqlite3

import pytest

from chestnut_api import db


def user_version(connection: sqlite3.Connection) -> int:
    return connection.execute("PRAGMA user_version").fetchone()[0]


def table_names(connection: sqlite3.Connection) -> set[str]:
    return {
        row["name"]
        for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        )
    }


def test_migrate_applies_every_migration_once(tmp_path: pathlib.Path) -> None:
    connection = db.connect(str(tmp_path / "test.db"))

    db.migrate(connection)
    db.migrate(connection)

    assert user_version(connection) == 2
    assert {
        "users",
        "sessions",
        "purchases",
        "week_budgets",
        "settings",
        "applied_entries",
    } <= table_names(connection)
    assert connection.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert connection.execute("PRAGMA foreign_keys").fetchone()[0] == 1


def test_a_failing_migration_rolls_back_and_keeps_the_version(
    tmp_path: pathlib.Path,
) -> None:
    migrations = tmp_path / "migrations"
    migrations.mkdir()
    (migrations / "0001_first.sql").write_text("CREATE TABLE first (id INTEGER);")
    (migrations / "0002_broken.sql").write_text(
        "CREATE TABLE second (id INTEGER);\nTHIS IS NOT SQL;"
    )
    connection = db.connect(str(tmp_path / "test.db"))

    with pytest.raises(sqlite3.Error):
        db.migrate(connection, migrations_dir=migrations)

    assert user_version(connection) == 1
    assert "first" in table_names(connection)
    assert "second" not in table_names(connection)


def test_next_seq_counts_up_per_user(tmp_path: pathlib.Path) -> None:
    connection = db.connect(str(tmp_path / "test.db"))
    db.migrate(connection)
    with db.transaction(connection):
        for user_id in ("a", "b"):
            connection.execute(
                "INSERT INTO users (id, apple_sub, created_at) VALUES (?, ?, '2026-12-05')",
                (user_id, f"sub-{user_id}"),
            )

    with db.transaction(connection):
        seqs = [
            db.next_seq(connection, "a"),
            db.next_seq(connection, "a"),
            db.next_seq(connection, "b"),
        ]

    assert seqs == [1, 2, 1]
