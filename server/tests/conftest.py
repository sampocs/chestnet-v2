import os
import pathlib
import sqlite3
from collections.abc import Callable, Iterator

import pytest
from fastapi.testclient import TestClient

# chestnut_api.app builds a module-level app from the environment when imported (for uvicorn). Point it at
# an in-memory database so importing it here never creates a database file in the working directory.
os.environ["DATABASE_PATH"] = ":memory:"

from chestnut_api import app as app_module  # noqa: E402
from chestnut_api import config  # noqa: E402

Headers = dict[str, str]
Login = Callable[[TestClient, str], Headers]


def make_settings(*, tmp_path: pathlib.Path, allow_dev_login: bool) -> config.Settings:
    return config.Settings(
        database_path=str(tmp_path / "chestnut-test.db"),
        apple_bundle_id=config.DEFAULT_APPLE_BUNDLE_ID,
        allow_dev_login=allow_dev_login,
        apple_jwks_url="https://example.test/auth/keys",
    )


@pytest.fixture
def settings(tmp_path: pathlib.Path) -> config.Settings:
    return make_settings(tmp_path=tmp_path, allow_dev_login=True)


@pytest.fixture
def client(settings: config.Settings) -> Iterator[TestClient]:
    with TestClient(app_module.create_app(settings)) as test_client:
        yield test_client


@pytest.fixture
def connection(client: TestClient) -> sqlite3.Connection:
    """The app's own connection, for asserting on stored rows."""
    return client.app.state.connection


def login(client: TestClient, name: str) -> Headers:
    """Sign in through /auth/dev and return the bearer headers for that user."""
    response = client.post("/auth/dev", json={"name": name})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['sessionKey']}"}


@pytest.fixture(name="login")
def login_fixture() -> Login:
    return login
