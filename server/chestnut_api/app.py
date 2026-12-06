"""The FastAPI app. `app` is built from the environment for uvicorn; tests call `create_app` directly."""

import contextlib
from collections.abc import AsyncIterator

import fastapi

from chestnut_api import account, auth, config, db, models, sync


def create_app(settings: config.Settings) -> fastapi.FastAPI:
    """Open and migrate the database, then mount the routes. /auth/dev exists only when dev login is allowed."""
    connection = db.connect(settings.database_path)
    db.migrate(connection)

    @contextlib.asynccontextmanager
    async def lifespan(_: fastapi.FastAPI) -> AsyncIterator[None]:
        yield
        connection.close()

    app = fastapi.FastAPI(title="Chestnut API", lifespan=lifespan)
    app.state.settings = settings
    app.state.connection = connection
    app.state.jwks = auth.JwksCache(settings.apple_jwks_url)

    app.include_router(auth.router)
    if settings.allow_dev_login:
        app.include_router(auth.dev_router)
    app.include_router(sync.router)
    app.include_router(account.router)
    app.add_api_route(
        "/health", health, methods=["GET"], response_model=models.HealthResponse
    )
    return app


def health() -> models.HealthResponse:
    return models.HealthResponse(ok=True)


app = create_app(config.load())
