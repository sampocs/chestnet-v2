"""Wire shapes: camelCase on the wire, snake_case in Python."""

from enum import StrEnum
from typing import Any

import pydantic
import pydantic.alias_generators

MAX_PUSH_ENTRIES = 100


class ChangeKind(StrEnum):
    UPSERT_PURCHASE = "upsert_purchase"
    DELETE_PURCHASE = "delete_purchase"
    SET_WEEK_BUDGET = "set_week_budget"
    SET_DEFAULT_BUDGET = "set_default_budget"


class Bucket(StrEnum):
    EVERYDAY = "everyday"
    EXTRANEOUS = "extraneous"


class PushStatus(StrEnum):
    APPLIED = "applied"
    REJECTED = "rejected"


class WireModel(pydantic.BaseModel):
    model_config = pydantic.ConfigDict(alias_generator=pydantic.alias_generators.to_camel, populate_by_name=True)


class OutboxEntry(WireModel):
    id: str
    created_at: str
    # Left as a dict and validated by hand in sync.py, so one bad change rejects its entry, not the request.
    change: dict[str, Any]


class PushRequest(WireModel):
    entries: list[OutboxEntry] = pydantic.Field(max_length=MAX_PUSH_ENTRIES)


class PushResult(WireModel):
    id: str
    status: PushStatus
    reason: str | None = None


class PushResponse(WireModel):
    results: list[PushResult]


class PulledPurchase(WireModel):
    id: str
    bucket: Bucket
    name: str
    amount: int
    date: str
    position: int
    deleted: bool


class PulledWeekBudget(WireModel):
    week_start: str
    budget: int


class PulledSettings(WireModel):
    default_budget: int


class PullResponse(WireModel):
    purchases: list[PulledPurchase]
    week_budgets: list[PulledWeekBudget]
    settings: PulledSettings | None
    position: int
    more: bool


class AppleSignInRequest(WireModel):
    identity_token: str
    email: str | None = None


class DevSignInRequest(WireModel):
    name: str = pydantic.Field(min_length=1, max_length=200)


class SignInResponse(WireModel):
    session_key: str
    user_id: str
    email: str | None


class HealthResponse(WireModel):
    ok: bool
