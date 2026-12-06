"""Sign in with Apple, dev sign-in, and bearer sessions.

Session keys are random bearer tokens that never expire; only their sha256 is stored. Logout revokes one;
deleting the account removes them all.
"""

import datetime
import hashlib
import secrets
import sqlite3
import time
import uuid
from dataclasses import dataclass
from typing import Annotated, Any

import fastapi
import httpx
import jwt
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from chestnut_api import config, db, models

APPLE_ISSUER = "https://appleid.apple.com"
DEV_SUB_PREFIX = "dev:"
JWKS_LIFESPAN_SECONDS = 3600
# An unknown key id triggers a refetch (Apple rotated keys), but not more than once a minute, so forged
# tokens can't make us hammer Apple's endpoint.
JWKS_MIN_REFRESH_SECONDS = 60
_JWKS_FETCH_TIMEOUT_SECONDS = 10
_SESSION_KEY_BYTES = 32

_bearer = HTTPBearer(auto_error=False)

router = fastapi.APIRouter(prefix="/auth")
dev_router = fastapi.APIRouter(prefix="/auth")


class InvalidAppleToken(Exception):
    """The identity token failed verification; the route maps this to 401."""


@dataclass(frozen=True)
class AppleIdentity:
    sub: str
    email: str | None


@dataclass(frozen=True)
class StoredUser:
    id: str
    email: str | None


def fetch_jwks(url: str) -> dict[str, Any]:
    """Apple's current signing keys. Module-level so tests can monkeypatch it."""
    response = httpx.get(url, timeout=_JWKS_FETCH_TIMEOUT_SECONDS)
    response.raise_for_status()
    return response.json()


class JwksCache:
    """Apple's JWKS, kept in memory for an hour."""

    def __init__(self, url: str) -> None:
        self._url = url
        self._jwks: dict[str, Any] | None = None
        self._fetched_at = 0.0

    def get(self) -> dict[str, Any]:
        if self._jwks is None or self._age() > JWKS_LIFESPAN_SECONDS:
            return self._fetch()
        return self._jwks

    def refresh_if_old(self) -> dict[str, Any]:
        """Refetch for a possibly rotated key, unless the keys were fetched moments ago anyway."""
        if self._jwks is None or self._age() > JWKS_MIN_REFRESH_SECONDS:
            return self._fetch()
        return self._jwks

    def _age(self) -> float:
        return time.monotonic() - self._fetched_at

    def _fetch(self) -> dict[str, Any]:
        # Looked up on the module at call time, so a monkeypatched fetch_jwks takes effect.
        jwks = fetch_jwks(self._url)
        self._jwks = jwks
        self._fetched_at = time.monotonic()
        return jwks


def verify_apple_token(
    token: str, *, settings: config.Settings, jwks: JwksCache
) -> AppleIdentity:
    """Check an identity token's signature, issuer, audience and expiry; return who signed in."""
    try:
        signing_key = _signing_key(token=token, jwks=jwks)
        claims = jwt.decode(
            token,
            key=signing_key.key,
            algorithms=["RS256"],
            audience=settings.apple_bundle_id,
            issuer=APPLE_ISSUER,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as error:
        # One narrow boundary: every PyJWT failure means "not a valid sign-in", which the route maps to 401.
        raise InvalidAppleToken(str(error)) from error
    return AppleIdentity(sub=claims["sub"], email=claims.get("email"))


def find_or_create_user(
    connection: sqlite3.Connection, *, apple_sub: str, email: str | None
) -> StoredUser:
    """The user for `apple_sub`, created on first sign-in. Apple sends the email only on the first sign-in,
    so a stored email is never replaced; it is filled in only if it was missing."""
    row = connection.execute(
        """
        INSERT INTO users (id, apple_sub, email, created_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (apple_sub) DO UPDATE SET email = COALESCE(users.email, excluded.email)
        RETURNING id, email
        """,
        (str(uuid.uuid4()), apple_sub, email, _now()),
    ).fetchone()
    return StoredUser(id=row["id"], email=row["email"])


def create_session(connection: sqlite3.Connection, user_id: str) -> str:
    """Start a session and return its raw key, which is never stored."""
    raw_key = secrets.token_urlsafe(_SESSION_KEY_BYTES)
    connection.execute(
        "INSERT INTO sessions (key_hash, user_id, created_at) VALUES (?, ?, ?)",
        (_hash_key(raw_key), user_id, _now()),
    )
    return raw_key


def resolve_session(connection: sqlite3.Connection, raw_key: str) -> str | None:
    """The user id behind a live session key, or None if it is unknown or revoked."""
    row = connection.execute(
        "SELECT user_id FROM sessions WHERE key_hash = ? AND revoked_at IS NULL",
        (_hash_key(raw_key),),
    ).fetchone()
    return row["user_id"] if row else None


def revoke_session(connection: sqlite3.Connection, raw_key: str) -> None:
    """Revoke the session; an unknown or already-revoked key is a no-op."""
    connection.execute(
        "UPDATE sessions SET revoked_at = ? WHERE key_hash = ? AND revoked_at IS NULL",
        (_now(), _hash_key(raw_key)),
    )


# --- FastAPI dependencies ---


def bearer_key(
    credentials: Annotated[HTTPAuthorizationCredentials | None, fastapi.Depends(_bearer)],
) -> str | None:
    return credentials.credentials if credentials else None


def current_user_id(
    raw_key: Annotated[str | None, fastapi.Depends(bearer_key)],
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
) -> str:
    """The signed-in user's id; a missing, unknown or revoked bearer is a 401."""
    if raw_key is None:
        raise _unauthorized()

    with db.transaction(connection):
        user_id = resolve_session(connection, raw_key=raw_key)
    if user_id is None:
        raise _unauthorized()
    return user_id


# --- Routes ---


@router.post("/apple", response_model=models.SignInResponse)
def sign_in_with_apple(
    body: models.AppleSignInRequest,
    request: fastapi.Request,
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
) -> models.SignInResponse:
    try:
        identity = verify_apple_token(
            body.identity_token,
            settings=request.app.state.settings,
            jwks=request.app.state.jwks,
        )
    except InvalidAppleToken as error:
        raise _unauthorized() from error

    # The token's email is Apple-verified; the app's copy from the credential is the fallback.
    return _sign_in(
        connection=connection,
        apple_sub=identity.sub,
        email=identity.email or body.email,
    )


@dev_router.post("/dev", response_model=models.SignInResponse)
def sign_in_dev(
    body: models.DevSignInRequest,
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
) -> models.SignInResponse:
    return _sign_in(
        connection=connection, apple_sub=f"{DEV_SUB_PREFIX}{body.name}", email=None
    )


@router.post("/logout", status_code=204)
def logout(
    raw_key: Annotated[str | None, fastapi.Depends(bearer_key)],
    connection: Annotated[sqlite3.Connection, fastapi.Depends(db.request_connection)],
) -> None:
    """Revoke the caller's session; a missing, unknown or revoked bearer is a 401, as on every other route."""
    if raw_key is None:
        raise _unauthorized()

    with db.transaction(connection):
        if resolve_session(connection, raw_key=raw_key) is None:
            raise _unauthorized()
        revoke_session(connection, raw_key=raw_key)


def _sign_in(
    connection: sqlite3.Connection, *, apple_sub: str, email: str | None
) -> models.SignInResponse:
    with db.transaction(connection):
        user = find_or_create_user(connection, apple_sub=apple_sub, email=email)
        session_key = create_session(connection, user_id=user.id)
    return models.SignInResponse(
        session_key=session_key, user_id=user.id, email=user.email
    )


def _signing_key(token: str, jwks: JwksCache) -> jwt.PyJWK:
    key_id = jwt.get_unverified_header(token).get("kid")
    signing_key = _find_key(jwks=jwks.get(), key_id=key_id) or _find_key(
        jwks=jwks.refresh_if_old(), key_id=key_id
    )
    if signing_key is None:
        raise jwt.InvalidKeyError(f"no Apple signing key with kid {key_id!r}")
    return signing_key


def _find_key(jwks: dict[str, Any], key_id: str | None) -> jwt.PyJWK | None:
    return next(
        (jwt.PyJWK(key) for key in jwks.get("keys", []) if key.get("kid") == key_id),
        None,
    )


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401, detail="Unauthorized", headers={"WWW-Authenticate": "Bearer"}
    )


def _hash_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode()).hexdigest()


def _now() -> str:
    return datetime.datetime.now(tz=datetime.UTC).isoformat()
