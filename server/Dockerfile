FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY chestnut_api ./chestnut_api
RUN uv sync --frozen --no-dev
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 && rm -rf /var/lib/apt/lists/*
ENV DATABASE_PATH=/data/chestnut.db
CMD ["sh", "-c", "uv run --no-dev uvicorn chestnut_api.app:app --host 0.0.0.0 --port ${PORT:-8000}"]
