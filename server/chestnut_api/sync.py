"""Push and pull: each user's rows are stamped with a per-user, increasing change_seq.

Push applies outbox entries in order in one transaction; each applied change takes a fresh seq. Each
entry id is recorded once applied (or rejected), so a replayed entry (lost response, app killed before
it cleared its outbox) is a no-op and can't overwrite a newer edit another device pushed meanwhile. Pull
returns rows with change_seq > since, merged across the three tables in seq order, a page at a time.
"""

import datetime
import re
import sqlite3
from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated, Any

import fastapi

from chestnut_api import auth, db, models
from chestnut_api.models import Bucket, ChangeKind, PushStatus

PAGE_SIZE = 500
MAX_NAME_LENGTH = 200
MAX_ID_LENGTH = 100
# The app is JavaScript, so a larger number couldn't round-trip (and SQLite can't store past 2**63).
MAX_SAFE_INTEGER = 2**53 - 1
SUNDAY = 6
_DATE_PATTERN = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

router = fastapi.APIRouter(prefix="/sync")


class Rejection(StrEnum):
    UNKNOWN_KIND = "unknown kind"
    BAD_ID = "bad id"
    BAD_PURCHASE = "bad purchase"
    BAD_BUCKET = "bad bucket"
    BAD_AMOUNT = "bad amount"
    BAD_POSITION = "bad position"
    BAD_DATE = "bad date"
    BAD_NAME = "bad name"
    BAD_WEEK_START = "bad weekStart"
    BAD_BUDGET = "bad budget"


PulledRecord = models.PulledPurchase | models.PulledWeekBudget | models.PulledSettings


@dataclass(frozen=True)
class _SeqRow:
    seq: int
    record: PulledRecord


@router.post(
    "/push", response_model=models.PushResponse, response_model_exclude_none=True
)
def push_route(
    body: models.PushRequest,
    user_id: Annotated[str, fastapi.Depends(auth.current_user_id)],
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
) -> models.PushResponse:
    return models.PushResponse(
        results=apply_entries(connection, user_id=user_id, entries=body.entries)
    )


@router.get("/pull", response_model=models.PullResponse)
def pull_route(
    user_id: Annotated[str, fastapi.Depends(auth.current_user_id)],
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
    since: Annotated[int, fastapi.Query(ge=0)] = 0,
) -> models.PullResponse:
    return pull(connection, user_id=user_id, since=since)


def apply_entries(
    connection: sqlite3.Connection, user_id: str, entries: list[models.OutboxEntry]
) -> list[models.PushResult]:
    """Apply entries in order, in one transaction. A bad entry is rejected and skipped; the rest still apply."""
    with db.transaction(connection):
        return [
            _apply_entry(connection, user_id=user_id, entry=entry) for entry in entries
        ]


def pull(
    connection: sqlite3.Connection, user_id: str, since: int, limit: int = PAGE_SIZE
) -> models.PullResponse:
    """The user's rows with change_seq > since, in seq order, at most `limit` of them."""

    # One snapshot across the three tables. Each table gives at most limit + 1 rows, which is enough to
    # fill the merged page and to tell whether anything is left over.
    with db.transaction(connection):
        rows = [
            *_newer_purchases(
                connection, user_id=user_id, since=since, limit=limit + 1
            ),
            *_newer_week_budgets(
                connection, user_id=user_id, since=since, limit=limit + 1
            ),
            *_newer_settings(connection, user_id=user_id, since=since),
        ]
    newer = sorted(rows, key=lambda row: row.seq)
    page = newer[:limit]

    settings = [
        row.record for row in page if isinstance(row.record, models.PulledSettings)
    ]
    return models.PullResponse(
        purchases=[
            row.record for row in page if isinstance(row.record, models.PulledPurchase)
        ],
        week_budgets=[
            row.record
            for row in page
            if isinstance(row.record, models.PulledWeekBudget)
        ],
        settings=settings[0] if settings else None,
        position=page[-1].seq if page else since,
        more=len(newer) > limit,
    )


# --- Push: validation ---


def _apply_entry(
    connection: sqlite3.Connection, user_id: str, entry: models.OutboxEntry
) -> models.PushResult:
    rejection = _validate(entry.change)
    result = (
        models.PushResult(id=entry.id, status=PushStatus.REJECTED, reason=rejection)
        if rejection is not None
        else models.PushResult(id=entry.id, status=PushStatus.APPLIED)
    )

    # Recorded in the same transaction as the change, so an entry is either fully handled and recorded or
    # neither. Rejected entries are recorded too, so a replay gets the same answer.
    cursor = connection.execute(
        "INSERT OR IGNORE INTO applied_entries (user_id, entry_id) VALUES (?, ?)",
        (user_id, entry.id),
    )
    is_replay = cursor.rowcount == 0
    if rejection is None and not is_replay:
        _apply_change(connection, user_id=user_id, change=entry.change)
    return result


def _validate(change: dict[str, Any]) -> Rejection | None:
    """Why the change can't be applied, or None if it's valid. Mirrors the app's fake server."""
    kind = change.get("kind")
    if not _is_member(value=kind, enum=ChangeKind):
        return Rejection.UNKNOWN_KIND

    match ChangeKind(kind):
        case ChangeKind.UPSERT_PURCHASE:
            return _validate_purchase(change.get("purchase"))
        case ChangeKind.DELETE_PURCHASE:
            return None if _is_id(change.get("id")) else Rejection.BAD_ID
        case ChangeKind.SET_WEEK_BUDGET:
            if not _is_sunday(change.get("weekStart")):
                return Rejection.BAD_WEEK_START
            return None if _is_count(change.get("budget")) else Rejection.BAD_BUDGET
        case ChangeKind.SET_DEFAULT_BUDGET:
            return None if _is_count(change.get("budget")) else Rejection.BAD_BUDGET


def _validate_purchase(purchase: Any) -> Rejection | None:
    if not isinstance(purchase, dict):
        return Rejection.BAD_PURCHASE
    if not _is_id(purchase.get("id")):
        return Rejection.BAD_ID
    if not _is_member(value=purchase.get("bucket"), enum=Bucket):
        return Rejection.BAD_BUCKET
    if not _is_count(purchase.get("amount")):
        return Rejection.BAD_AMOUNT
    if not _is_count(purchase.get("position")):
        return Rejection.BAD_POSITION
    if _parse_date(purchase.get("date")) is None:
        return Rejection.BAD_DATE

    name = purchase.get("name")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= MAX_NAME_LENGTH:
        return Rejection.BAD_NAME
    return None


def _is_member(value: Any, enum: type[StrEnum]) -> bool:
    # The isinstance check comes first because `in` on an enum raises for unhashable values like a list.
    return isinstance(value, str) and value in enum


def _is_id(value: Any) -> bool:
    return isinstance(value, str) and 1 <= len(value) <= MAX_ID_LENGTH


def _is_count(value: Any) -> bool:
    """An integer of at least 0. JSON true/false parse as Python bools, which are ints, so they're excluded."""
    return (
        isinstance(value, int)
        and not isinstance(value, bool)
        and 0 <= value <= MAX_SAFE_INTEGER
    )


def _is_sunday(value: Any) -> bool:
    parsed = _parse_date(value)
    return parsed is not None and parsed.weekday() == SUNDAY


def _parse_date(value: Any) -> datetime.date | None:
    """A real calendar date written exactly as YYYY-MM-DD, or None."""
    if not isinstance(value, str) or not _DATE_PATTERN.match(value):
        return None
    try:
        return datetime.date.fromisoformat(value)
    except ValueError:
        # The shape is right but the day isn't real, e.g. 2026-02-30.
        return None


# --- Push: applying ---


def _apply_change(
    connection: sqlite3.Connection, user_id: str, change: dict[str, Any]
) -> None:
    """Apply an already-validated change, stamping the row it writes with the user's next seq."""
    match ChangeKind(change["kind"]):
        case ChangeKind.UPSERT_PURCHASE:
            _upsert_purchase(connection, user_id=user_id, purchase=change["purchase"])
        case ChangeKind.DELETE_PURCHASE:
            _delete_purchase(connection, user_id=user_id, purchase_id=change["id"])
        case ChangeKind.SET_WEEK_BUDGET:
            _set_week_budget(
                connection,
                user_id=user_id,
                week_start=change["weekStart"],
                budget=change["budget"],
            )
        case ChangeKind.SET_DEFAULT_BUDGET:
            _set_default_budget(connection, user_id=user_id, budget=change["budget"])


def _upsert_purchase(
    connection: sqlite3.Connection, user_id: str, purchase: dict[str, Any]
) -> None:
    # An upsert of a deleted row un-deletes it: the client re-sending a purchase means it exists again.
    connection.execute(
        """
        INSERT INTO purchases (user_id, id, bucket, name, amount, date, position, deleted, change_seq)
        VALUES (:user_id, :id, :bucket, :name, :amount, :date, :position, 0, :seq)
        ON CONFLICT (user_id, id) DO UPDATE SET
            bucket = excluded.bucket, name = excluded.name, amount = excluded.amount, date = excluded.date,
            position = excluded.position, deleted = 0, change_seq = excluded.change_seq
        """,
        {
            "user_id": user_id,
            "id": purchase["id"],
            "bucket": purchase["bucket"],
            "name": purchase["name"],
            "amount": purchase["amount"],
            "date": purchase["date"],
            "position": purchase["position"],
            "seq": db.next_seq(connection, user_id=user_id),
        },
    )


def _delete_purchase(
    connection: sqlite3.Connection, user_id: str, purchase_id: str
) -> None:
    # Deleting an id the server never saw is a no-op (it was added and deleted offline), so no seq is taken.
    exists = connection.execute(
        "SELECT 1 FROM purchases WHERE user_id = ? AND id = ?", (user_id, purchase_id)
    ).fetchone()
    if exists is None:
        return

    connection.execute(
        "UPDATE purchases SET deleted = 1, change_seq = ? WHERE user_id = ? AND id = ?",
        (db.next_seq(connection, user_id=user_id), user_id, purchase_id),
    )


def _set_week_budget(
    connection: sqlite3.Connection, user_id: str, week_start: str, budget: int
) -> None:
    connection.execute(
        """
        INSERT INTO week_budgets (user_id, week_start, budget, change_seq) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, week_start) DO UPDATE SET budget = excluded.budget, change_seq = excluded.change_seq
        """,
        (user_id, week_start, budget, db.next_seq(connection, user_id=user_id)),
    )


def _set_default_budget(
    connection: sqlite3.Connection, user_id: str, budget: int
) -> None:
    connection.execute(
        """
        INSERT INTO settings (user_id, default_budget, change_seq) VALUES (?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET default_budget = excluded.default_budget, change_seq = excluded.change_seq
        """,
        (user_id, budget, db.next_seq(connection, user_id=user_id)),
    )


# --- Pull ---


def _newer_purchases(
    connection: sqlite3.Connection, user_id: str, since: int, limit: int
) -> list[_SeqRow]:
    cursor = connection.execute(
        """
        SELECT id, bucket, name, amount, date, position, deleted, change_seq FROM purchases
        WHERE user_id = ? AND change_seq > ? ORDER BY change_seq LIMIT ?
        """,
        (user_id, since, limit),
    )
    return [
        _SeqRow(
            seq=row["change_seq"],
            record=models.PulledPurchase(
                id=row["id"],
                bucket=Bucket(row["bucket"]),
                name=row["name"],
                amount=row["amount"],
                date=row["date"],
                position=row["position"],
                deleted=bool(row["deleted"]),
            ),
        )
        for row in cursor
    ]


def _newer_week_budgets(
    connection: sqlite3.Connection, user_id: str, since: int, limit: int
) -> list[_SeqRow]:
    cursor = connection.execute(
        """
        SELECT week_start, budget, change_seq FROM week_budgets
        WHERE user_id = ? AND change_seq > ? ORDER BY change_seq LIMIT ?
        """,
        (user_id, since, limit),
    )
    return [
        _SeqRow(
            seq=row["change_seq"],
            record=models.PulledWeekBudget(
                week_start=row["week_start"], budget=row["budget"]
            ),
        )
        for row in cursor
    ]


def _newer_settings(
    connection: sqlite3.Connection, user_id: str, since: int
) -> list[_SeqRow]:
    # At most one row per user.
    cursor = connection.execute(
        "SELECT default_budget, change_seq FROM settings WHERE user_id = ? AND change_seq > ?",
        (user_id, since),
    )
    return [
        _SeqRow(
            seq=row["change_seq"],
            record=models.PulledSettings(default_budget=row["default_budget"]),
        )
        for row in cursor
    ]
