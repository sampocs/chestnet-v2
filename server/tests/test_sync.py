import sqlite3
import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient

from chestnut_api.models import Bucket, ChangeKind, PushStatus
from conftest import Headers, Login

SUNDAY = "2026-11-29"
MONDAY = "2026-11-30"


def make_purchase(**overrides: Any) -> dict[str, Any]:
    purchase = {
        "id": str(uuid.uuid4()),
        "bucket": Bucket.EVERYDAY,
        "name": "Coffee",
        "amount": 450,
        "date": "2026-12-01",
        "position": 0,
    }
    return purchase | overrides


def entry(change: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "createdAt": "2026-12-05T10:00:00.000Z",
        "change": change,
    }


def upsert(purchase: dict[str, Any]) -> dict[str, Any]:
    return entry({"kind": ChangeKind.UPSERT_PURCHASE, "purchase": purchase})


def delete(purchase_id: str) -> dict[str, Any]:
    return entry({"kind": ChangeKind.DELETE_PURCHASE, "id": purchase_id})


def set_week_budget(week_start: str, budget: Any) -> dict[str, Any]:
    return entry(
        {"kind": ChangeKind.SET_WEEK_BUDGET, "weekStart": week_start, "budget": budget}
    )


def set_default_budget(budget: Any) -> dict[str, Any]:
    return entry({"kind": ChangeKind.SET_DEFAULT_BUDGET, "budget": budget})


def push(
    client: TestClient, headers: Headers, entries: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    response = client.post("/sync/push", json={"entries": entries}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["results"]


def pull(client: TestClient, headers: Headers, since: int) -> dict[str, Any]:
    response = client.get("/sync/pull", params={"since": since}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def assert_all_applied(results: list[dict[str, Any]]) -> None:
    assert [result["status"] for result in results] == [PushStatus.APPLIED] * len(
        results
    ), results


def test_push_then_pull_round_trips_every_field(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    purchase = make_purchase(
        bucket=Bucket.EXTRANEOUS, name="Concert tickets", amount=12000, position=3
    )

    entries = [
        upsert(purchase),
        set_week_budget(week_start=SUNDAY, budget=30000),
        set_default_budget(25000),
    ]
    results = push(client=client, headers=headers, entries=entries)

    assert [result["id"] for result in results] == [entry["id"] for entry in entries]
    assert_all_applied(results)
    assert all("reason" not in result for result in results)
    assert pull(client=client, headers=headers, since=0) == {
        "purchases": [purchase | {"deleted": False}],
        "weekBudgets": [{"weekStart": SUNDAY, "budget": 30000}],
        "settings": {"defaultBudget": 25000},
        "position": 3,
        "more": False,
    }


def test_pushing_the_same_entries_twice_is_idempotent(
    client: TestClient, login: Login, connection: sqlite3.Connection
) -> None:
    headers = login(client, "alice")
    entries = [
        upsert(make_purchase()),
        set_week_budget(week_start=SUNDAY, budget=100),
        set_default_budget(200),
    ]

    assert_all_applied(push(client=client, headers=headers, entries=entries))
    first = pull(client=client, headers=headers, since=0)
    assert_all_applied(push(client=client, headers=headers, entries=entries))
    second = pull(client=client, headers=headers, since=0)

    # The replay is a no-op: same rows, and no seq is taken.
    assert second == first
    assert connection.execute("SELECT COUNT(*) FROM purchases").fetchone()[0] == 1
    assert connection.execute("SELECT COUNT(*) FROM week_budgets").fetchone()[0] == 1


def test_upsert_after_delete_undeletes_the_purchase(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    purchase = make_purchase()

    assert_all_applied(
        push(
            client=client,
            headers=headers,
            entries=[upsert(purchase), delete(purchase["id"])],
        )
    )
    assert pull(client=client, headers=headers, since=0)["purchases"] == [
        purchase | {"deleted": True}
    ]

    assert_all_applied(push(client=client, headers=headers, entries=[upsert(purchase)]))
    assert pull(client=client, headers=headers, since=0)["purchases"] == [
        purchase | {"deleted": False}
    ]


def test_deleting_an_unknown_id_is_applied_and_changes_nothing(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")

    assert_all_applied(
        push(client=client, headers=headers, entries=[delete(str(uuid.uuid4()))])
    )

    page = pull(client=client, headers=headers, since=0)
    assert page == {
        "purchases": [],
        "weekBudgets": [],
        "settings": None,
        "position": 0,
        "more": False,
    }


@pytest.mark.parametrize(
    "bad_entry",
    [
        pytest.param(upsert(make_purchase(bucket="savings")), id="bad-bucket"),
        pytest.param(upsert(make_purchase(amount=-1)), id="negative-amount"),
        pytest.param(upsert(make_purchase(amount=1.5)), id="non-integer-amount"),
        pytest.param(upsert(make_purchase(amount="450")), id="string-amount"),
        pytest.param(upsert(make_purchase(amount=True)), id="boolean-amount"),
        pytest.param(upsert(make_purchase(amount=2**63)), id="huge-amount"),
        pytest.param(upsert(make_purchase(position=-1)), id="negative-position"),
        pytest.param(upsert(make_purchase(date="2026-02-30")), id="impossible-date"),
        pytest.param(upsert(make_purchase(date="2026-2-3")), id="unpadded-date"),
        pytest.param(upsert(make_purchase(name="")), id="empty-name"),
        pytest.param(upsert(make_purchase(name="   ")), id="blank-name"),
        pytest.param(upsert(make_purchase(name="x" * 201)), id="201-character-name"),
        pytest.param(upsert(make_purchase(id="")), id="empty-id"),
        pytest.param(
            entry({"kind": ChangeKind.UPSERT_PURCHASE}), id="missing-purchase"
        ),
        pytest.param(
            set_week_budget(week_start=MONDAY, budget=100), id="monday-week-start"
        ),
        pytest.param(
            set_week_budget(week_start=SUNDAY, budget=-1), id="negative-week-budget"
        ),
        pytest.param(set_default_budget(-1), id="negative-default-budget"),
        pytest.param(set_default_budget(10.5), id="non-integer-default-budget"),
        pytest.param(entry({"kind": "rename_everything"}), id="unknown-kind"),
        pytest.param(entry({"id": "p1"}), id="missing-kind"),
    ],
)
def test_invalid_entries_are_rejected_and_the_rest_still_apply(
    client: TestClient, login: Login, bad_entry: dict[str, Any]
) -> None:
    headers = login(client, "alice")
    good = make_purchase()

    results = push(client=client, headers=headers, entries=[bad_entry, upsert(good)])

    assert results[0]["id"] == bad_entry["id"]
    assert results[0]["status"] == PushStatus.REJECTED
    assert results[0]["reason"]
    assert results[1]["status"] == PushStatus.APPLIED

    # A rejected entry takes no change_seq, so the only row pulled is the good purchase at position 1.
    page = pull(client=client, headers=headers, since=0)
    assert page["purchases"] == [good | {"deleted": False}]
    assert page["weekBudgets"] == []
    assert page["settings"] is None
    assert page["position"] == 1


def test_name_of_200_characters_after_trimming_is_accepted(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    purchase = make_purchase(name=f"  {'x' * 200}  ")

    assert_all_applied(push(client=client, headers=headers, entries=[upsert(purchase)]))
    assert pull(client=client, headers=headers, since=0)["purchases"] == [
        purchase | {"deleted": False}
    ]


def test_pushing_more_than_100_entries_is_a_422(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    entries = [upsert(make_purchase()) for _ in range(101)]

    response = client.post("/sync/push", json={"entries": entries}, headers=headers)

    assert response.status_code == 422
    assert pull(client=client, headers=headers, since=0)["purchases"] == []


def test_pull_pages_through_1200_rows(client: TestClient, login: Login) -> None:
    headers = login(client, "alice")
    purchases = [make_purchase(position=index) for index in range(1200)]
    for start in range(0, 1200, 100):
        assert_all_applied(
            push(
                client=client,
                headers=headers,
                entries=[upsert(p) for p in purchases[start : start + 100]],
            )
        )

    first = pull(client=client, headers=headers, since=0)
    second = pull(client=client, headers=headers, since=first["position"])
    third = pull(client=client, headers=headers, since=second["position"])

    assert [len(page["purchases"]) for page in (first, second, third)] == [
        500,
        500,
        200,
    ]
    assert [page["more"] for page in (first, second, third)] == [True, True, False]
    assert [page["position"] for page in (first, second, third)] == [500, 1000, 1200]
    pulled_ids = [p["id"] for page in (first, second, third) for p in page["purchases"]]
    assert pulled_ids == [p["id"] for p in purchases]

    caught_up = pull(client=client, headers=headers, since=third["position"])
    assert caught_up == {
        "purchases": [],
        "weekBudgets": [],
        "settings": None,
        "position": 1200,
        "more": False,
    }


def test_pull_merges_tables_by_seq_and_returns_settings_only_in_its_page(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    assert_all_applied(
        push(client=client, headers=headers, entries=[set_default_budget(500)])
    )
    for _ in range(6):
        assert_all_applied(
            push(
                client=client,
                headers=headers,
                entries=[upsert(make_purchase()) for _ in range(100)],
            )
        )
    assert_all_applied(
        push(
            client=client,
            headers=headers,
            entries=[set_week_budget(week_start=SUNDAY, budget=1)],
        )
    )

    first = pull(client=client, headers=headers, since=0)
    second = pull(client=client, headers=headers, since=first["position"])

    # Seq 1 is the settings row, so the first page is settings plus 499 purchases.
    assert first["settings"] == {"defaultBudget": 500}
    assert len(first["purchases"]) == 499
    assert first["weekBudgets"] == []
    assert (first["position"], first["more"]) == (500, True)
    assert second["settings"] is None
    assert len(second["purchases"]) == 101
    assert second["weekBudgets"] == [{"weekStart": SUNDAY, "budget": 1}]
    assert (second["position"], second["more"]) == (602, False)


def test_users_are_isolated_even_when_ids_collide(
    client: TestClient, login: Login
) -> None:
    alice = login(client, "alice")
    bob = login(client, "bob")
    alice_purchase = make_purchase(name="Alice's lunch", amount=1500)
    bob_purchase = make_purchase(
        id=alice_purchase["id"], name="Bob's lunch", amount=9900
    )

    assert_all_applied(
        push(client=client, headers=alice, entries=[upsert(alice_purchase)])
    )
    assert_all_applied(
        push(
            client=client,
            headers=bob,
            entries=[upsert(bob_purchase), delete(alice_purchase["id"])],
        )
    )

    assert pull(client=client, headers=alice, since=0)["purchases"] == [
        alice_purchase | {"deleted": False}
    ]
    assert pull(client=client, headers=bob, since=0)["purchases"] == [
        bob_purchase | {"deleted": True}
    ]


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-bearer"),
        pytest.param({"Authorization": "Bearer not-a-real-key"}, id="unknown-bearer"),
        pytest.param({"Authorization": "Basic dXNlcjpwYXNz"}, id="wrong-scheme"),
    ],
)
def test_sync_without_a_valid_bearer_is_a_401(
    client: TestClient, headers: Headers
) -> None:
    assert (
        client.get("/sync/pull", params={"since": 0}, headers=headers).status_code
        == 401
    )
    assert (
        client.post("/sync/push", json={"entries": []}, headers=headers).status_code
        == 401
    )


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_replayed_entry_does_not_overwrite_a_newer_edit(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    purchase = make_purchase(amount=10)
    first = upsert(purchase | {"amount": 20})
    second = upsert(purchase | {"amount": 30})

    assert_all_applied(push(client=client, headers=headers, entries=[first]))
    assert_all_applied(push(client=client, headers=headers, entries=[second]))
    replayed = push(client=client, headers=headers, entries=[first])

    assert replayed == [{"id": first["id"], "status": PushStatus.APPLIED}]
    page = pull(client=client, headers=headers, since=0)
    assert [row["amount"] for row in page["purchases"]] == [30]
    assert page["position"] == 2


def test_replayed_rejected_entry_is_rejected_again_without_effect(
    client: TestClient, login: Login
) -> None:
    headers = login(client, "alice")
    bad = set_default_budget(-1)

    first = push(client=client, headers=headers, entries=[bad])
    second = push(client=client, headers=headers, entries=[bad])

    assert first == second
    assert second[0]["status"] == PushStatus.REJECTED
    assert pull(client=client, headers=headers, since=0)["settings"] is None


def test_entry_ids_are_scoped_per_user(client: TestClient, login: Login) -> None:
    shared = upsert(make_purchase())

    assert_all_applied(
        push(client=client, headers=login(client, "alice"), entries=[shared])
    )
    bob = login(client, "bob")
    assert_all_applied(push(client=client, headers=bob, entries=[shared]))

    assert len(pull(client=client, headers=bob, since=0)["purchases"]) == 1
