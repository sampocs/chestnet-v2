"""Settings, read from the environment once at startup."""

import os
from dataclasses import dataclass

DEFAULT_DATABASE_PATH = "./chestnut-dev.db"
DEFAULT_APPLE_BUNDLE_ID = "com.pochyly.chestnut"
DEFAULT_APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys"


@dataclass(frozen=True)
class Settings:
    database_path: str
    apple_bundle_id: str
    allow_dev_login: bool
    apple_jwks_url: str


def load() -> Settings:
    return Settings(
        database_path=os.environ.get("DATABASE_PATH", DEFAULT_DATABASE_PATH),
        apple_bundle_id=os.environ.get("APPLE_BUNDLE_ID", DEFAULT_APPLE_BUNDLE_ID),
        allow_dev_login=os.environ.get("ALLOW_DEV_LOGIN") == "1",
        apple_jwks_url=os.environ.get("APPLE_JWKS_URL", DEFAULT_APPLE_JWKS_URL),
    )
