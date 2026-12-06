import datetime
import pathlib
import sqlite3
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from chestnut_api import app as app_module
from chestnut_api import auth, config
from conftest import Login, make_settings

KEY_ID = "test-key"
APPLE_ISSUER = "https://appleid.apple.com"


@dataclass
class FakeApple:
    """Signs identity tokens with a local RSA key and serves the matching JWKS."""

    private_key: rsa.RSAPrivateKey
    jwks: dict[str, Any]
    fetch_count: int = 0

    def fetch_jwks(self, url: str) -> dict[str, Any]:
        self.fetch_count += 1
        return self.jwks

    def token(self, **overrides: Any) -> str:
        return sign(private_key=self.private_key, claims=claims(**overrides))


def claims(**overrides: Any) -> dict[str, Any]:
    now = datetime.datetime.now(tz=datetime.UTC)
    base = {
        "iss": APPLE_ISSUER,
        "aud": config.DEFAULT_APPLE_BUNDLE_ID,
        "sub": "001234.apple-user",
        "iat": now,
        "exp": now + datetime.timedelta(minutes=10),
    }
    return base | overrides


def sign(
    private_key: rsa.RSAPrivateKey, claims: dict[str, Any], key_id: str = KEY_ID
) -> str:
    return jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": key_id})


def new_private_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def apple(monkeypatch: pytest.MonkeyPatch) -> FakeApple:
    private_key = new_private_key()
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(
        private_key.public_key(), as_dict=True
    )
    fake = FakeApple(
        private_key=private_key,
        jwks={"keys": [public_jwk | {"kid": KEY_ID, "alg": "RS256", "use": "sig"}]},
    )
    monkeypatch.setattr(auth, "fetch_jwks", fake.fetch_jwks)
    return fake


def sign_in(client: TestClient, token: str, email: str | None = None) -> Any:
    return client.post("/auth/apple", json={"identityToken": token, "email": email})


def test_valid_token_creates_the_user_once(
    client: TestClient, apple: FakeApple, connection: sqlite3.Connection
) -> None:
    first = sign_in(client=client, token=apple.token())
    second = sign_in(client=client, token=apple.token())

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["userId"] == second.json()["userId"]
    assert first.json()["sessionKey"] != second.json()["sessionKey"]
    assert connection.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 1
    assert connection.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 2


def test_session_keys_are_stored_only_as_hashes(
    client: TestClient, apple: FakeApple, connection: sqlite3.Connection
) -> None:
    session_key = sign_in(client=client, token=apple.token()).json()["sessionKey"]

    stored = [
        row["key_hash"] for row in connection.execute("SELECT key_hash FROM sessions")
    ]
    assert session_key not in stored
    assert len(stored) == 1 and len(stored[0]) == 64


def test_the_email_is_kept_from_the_first_sign_in(
    client: TestClient, apple: FakeApple
) -> None:
    first = sign_in(client=client, token=apple.token(email="first@example.com"))
    second = sign_in(client=client, token=apple.token(email="second@example.com"))
    third = sign_in(client=client, token=apple.token())

    assert [response.json()["email"] for response in (first, second, third)] == [
        "first@example.com"
    ] * 3


def test_the_request_email_is_used_when_the_token_has_none(
    client: TestClient, apple: FakeApple
) -> None:
    response = sign_in(
        client=client, token=apple.token(), email="relay@privaterelay.appleid.com"
    )

    assert response.json()["email"] == "relay@privaterelay.appleid.com"


def test_the_signed_in_session_can_sync(client: TestClient, apple: FakeApple) -> None:
    session_key = sign_in(client=client, token=apple.token()).json()["sessionKey"]

    response = client.get(
        "/sync/pull",
        params={"since": 0},
        headers={"Authorization": f"Bearer {session_key}"},
    )

    assert response.status_code == 200


def test_jwks_is_fetched_once_and_cached(client: TestClient, apple: FakeApple) -> None:
    for _ in range(3):
        assert sign_in(client=client, token=apple.token()).status_code == 200

    assert apple.fetch_count == 1


@pytest.mark.parametrize(
    "bad_claims",
    [
        pytest.param({"aud": "com.someone.else"}, id="wrong-audience"),
        pytest.param({"iss": "https://evil.example.com"}, id="wrong-issuer"),
        pytest.param(
            {
                "exp": datetime.datetime.now(tz=datetime.UTC)
                - datetime.timedelta(minutes=1)
            },
            id="expired",
        ),
    ],
)
def test_invalid_claims_are_a_401(
    client: TestClient, apple: FakeApple, bad_claims: dict[str, Any]
) -> None:
    response = sign_in(client=client, token=apple.token(**bad_claims))

    assert response.status_code == 401


def test_bad_signature_is_a_401(client: TestClient, apple: FakeApple) -> None:
    forged = sign(private_key=new_private_key(), claims=claims())

    assert sign_in(client=client, token=forged).status_code == 401


def test_unknown_key_id_is_a_401_without_refetching_fresh_keys(
    client: TestClient, apple: FakeApple
) -> None:
    token = sign(private_key=apple.private_key, claims=claims(), key_id="rotated-away")

    assert sign_in(client=client, token=token).status_code == 401
    # The keys were fetched moments ago, so the unknown kid doesn't trigger another fetch.
    assert apple.fetch_count == 1


def test_garbage_token_is_a_401(client: TestClient, apple: FakeApple) -> None:
    assert sign_in(client=client, token="not.a.jwt").status_code == 401


@pytest.fixture
def client_without_dev_login(tmp_path: pathlib.Path) -> Iterator[TestClient]:
    settings = make_settings(tmp_path=tmp_path, allow_dev_login=False)
    with TestClient(app_module.create_app(settings)) as test_client:
        yield test_client


def test_dev_login_is_a_404_when_not_allowed(
    client_without_dev_login: TestClient,
) -> None:
    assert (
        client_without_dev_login.post("/auth/dev", json={"name": "maestro"}).status_code
        == 404
    )


def test_dev_login_finds_or_creates_the_same_user(client: TestClient) -> None:
    first = client.post("/auth/dev", json={"name": "maestro"}).json()
    second = client.post("/auth/dev", json={"name": "maestro"}).json()

    assert first["userId"] == second["userId"]
    assert first["email"] is None


def test_logout_revokes_only_that_session(client: TestClient, login: Login) -> None:
    phone = login(client, "alice")
    tablet = login(client, "alice")

    assert client.post("/auth/logout", headers=phone).status_code == 204

    assert (
        client.get("/sync/pull", params={"since": 0}, headers=phone).status_code == 401
    )
    assert (
        client.get("/sync/pull", params={"since": 0}, headers=tablet).status_code == 200
    )


def test_logout_without_a_live_session_is_unauthorized(client: TestClient) -> None:
    assert client.post("/auth/logout").status_code == 401
    unknown = {"Authorization": "Bearer unknown"}
    assert client.post("/auth/logout", headers=unknown).status_code == 401

    key = client.post("/auth/dev", json={"name": "ada"}).json()["sessionKey"]
    live = {"Authorization": f"Bearer {key}"}
    assert client.post("/auth/logout", headers=live).status_code == 204
    assert client.post("/auth/logout", headers=live).status_code == 401
