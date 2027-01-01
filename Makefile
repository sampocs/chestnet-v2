# Everything a fresh checkout needs. ~/.agents/bin/new-worktree runs it in each new worktree.
.PHONY: setup
setup:
	npm ci --silent

bump-patch:
	@current=$$(jq -r '.expo.version' app.json); \
	major=$$(echo $$current | cut -d. -f1); \
	minor=$$(echo $$current | cut -d. -f2); \
	patch=$$(echo $$current | cut -d. -f3); \
	new="$$major.$$minor.$$((patch + 1))"; \
	jq --arg v "$$new" '.expo.version = $$v' app.json > app.json.tmp && mv app.json.tmp app.json; \
	echo "Bumped version: $$current -> $$new"

bump-minor:
	@current=$$(jq -r '.expo.version' app.json); \
	major=$$(echo $$current | cut -d. -f1); \
	minor=$$(echo $$current | cut -d. -f2); \
	new="$$major.$$((minor + 1)).0"; \
	jq --arg v "$$new" '.expo.version = $$v' app.json > app.json.tmp && mv app.json.tmp app.json; \
	echo "Bumped version: $$current -> $$new"

bump-and-build: bump-patch
	npx expo prebuild --platform ios --clean
	open ios/Chestnut.xcworkspace

install-ios:
	scripts/install_ios.sh

# Maestro drives the debug app on the booted simulator; see maestro/README.md for the setup.
MAESTRO_PATH := /opt/homebrew/opt/openjdk@17/bin:$(HOME)/.maestro/bin:$(PATH)

.PHONY: maestro
maestro:
	@PATH="$(MAESTRO_PATH)" maestro $(if $(MAESTRO_DEVICE),--device $(MAESTRO_DEVICE)) test maestro/extraneous_add.yaml maestro/move_buckets.yaml maestro/history_monthly.yaml maestro/week_swipe.yaml

# The sync flows start and stop their own local server (port 8000, fresh dev DB) and need a debug build whose
# Metro was started with EXPO_PUBLIC_API_URL=http://localhost:8000; see maestro/README.md.
.PHONY: maestro-sync
maestro-sync:
	maestro/run_sync_signin.sh
	maestro/run_sync_offline.sh
	maestro/run_sync_two_devices.sh
	maestro/run_sync_signout.sh

# The sync API (server/): run it locally with dev login enabled, or run its tests.
.PHONY: server-dev server-test
server-dev:
	cd server && ALLOW_DEV_LOGIN=1 DATABASE_PATH=./chestnut-dev.db uv run uvicorn chestnut_api.app:app --reload --port 8000

server-test:
	cd server && uv run pytest -q
