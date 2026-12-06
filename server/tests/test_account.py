import sqlite3

from fastapi.testclient import TestClient

from conftest import Headers, Login

DATA_TABLES = ("purchases", "week_budgets", "settings", "sessions")


def seed(client: TestClient, headers: Headers, purchase_id: str) -> None:
    entries = [
        {
            "id": f"entry-{purchase_id}",
            "createdAt": "2026-12-05T10:00:00.000Z",
            "change": {
                "kind": "upsert_purchase",
                "purchase": {
                    "id": purchase_id,
                    "bucket": "everyday",
                    "name": "Groceries",
                    "amount": 5000,
                    "date": "2026-12-01",
                    "position": 0,
                },
            },
        },
        {
            "id": f"week-{purchase_id}",
            "createdAt": "2026-12-05T10:00:00.000Z",
            "change": {
                "kind": "set_week_budget",
                "weekStart": "2026-11-29",
                "budget": 100,
            },
        },
        {
            "id": f"default-{purchase_id}",
            "createdAt": "2026-12-05T10:00:00.000Z",
            "change": {"kind": "set_default_budget", "budget": 200},
        },
    ]
    response = client.post("/sync/push", json={"entries": entries}, headers=headers)
    assert response.status_code == 200, response.text


def count_rows(connection: sqlite3.Connection, table: str, user_id: str) -> int:
    return connection.execute(
        f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", (user_id,)
    ).fetchone()[0]


def user_id_for(connection: sqlite3.Connection, name: str) -> str:
    return connection.execute(
        "SELECT id FROM users WHERE apple_sub = ?", (f"dev:{name}",)
    ).fetchone()["id"]


def test_delete_account_removes_only_that_users_data(
    client: TestClient, login: Login, connection: sqlite3.Connection
) -> None:
    alice = login(client, "alice")
    bob = login(client, "bob")
    seed(client=client, headers=alice, purchase_id="shared-id")
    seed(client=client, headers=bob, purchase_id="shared-id")
    alice_id = user_id_for(connection=connection, name="alice")
    bob_id = user_id_for(connection=connection, name="bob")
    bob_page_before = client.get("/sync/pull", params={"since": 0}, headers=bob).json()

    assert client.delete("/account", headers=alice).status_code == 204

    # Alice is gone everywhere; Bob's rows, including the one sharing Alice's purchase id, are untouched.
    assert {
        table: count_rows(connection=connection, table=table, user_id=alice_id)
        for table in DATA_TABLES
    } == {table: 0 for table in DATA_TABLES}
    assert (
        connection.execute(
            "SELECT COUNT(*) FROM users WHERE id = ?", (alice_id,)
        ).fetchone()[0]
        == 0
    )
    assert {
        table: count_rows(connection=connection, table=table, user_id=bob_id)
        for table in DATA_TABLES
    } == {table: 1 for table in DATA_TABLES}
    assert (
        client.get("/sync/pull", params={"since": 0}, headers=bob).json()
        == bob_page_before
    )


def test_deleted_account_session_is_a_401_and_signing_in_again_starts_fresh(
    client: TestClient, login: Login, connection: sqlite3.Connection
) -> None:
    alice = login(client, "alice")
    seed(client=client, headers=alice, purchase_id="p1")
    old_id = user_id_for(connection=connection, name="alice")

    assert client.delete("/account", headers=alice).status_code == 204
    assert (
        client.get("/sync/pull", params={"since": 0}, headers=alice).status_code == 401
    )

    fresh = login(client, "alice")
    page = client.get("/sync/pull", params={"since": 0}, headers=fresh).json()
    assert user_id_for(connection=connection, name="alice") != old_id
    assert page == {
        "purchases": [],
        "weekBudgets": [],
        "settings": None,
        "position": 0,
        "more": False,
    }


def test_delete_account_without_a_bearer_is_a_401(client: TestClient) -> None:
    assert client.delete("/account").status_code == 401
