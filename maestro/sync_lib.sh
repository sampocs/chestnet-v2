# Shared helpers for the run_sync_*.sh scripts: a throwaway local server and simulator lookup.
# Sourced, not run. Callers `cd` to the repo root first.

export PATH="/opt/homebrew/opt/openjdk@17/bin:$HOME/.maestro/bin:$PATH"

SERVER_URL="http://localhost:8000"
SERVER_LOG="${TMPDIR:-/tmp}/chestnut-maestro-server.log"
DEV_DB="server/chestnut-dev.db"
# The app's Dev sign in button signs in under this name (DEV_USER_NAME in src/sync/syncController.ts).
DEV_USER_NAME="Dev user"
SERVER_PID=""

# Every run starts from an empty database so assertions about row counts are repeatable.
reset_server_db() {
  rm -f "$DEV_DB" "$DEV_DB-wal" "$DEV_DB-shm"
}

start_server() {
  if curl -fs "$SERVER_URL/health" >/dev/null 2>&1; then
    echo "something is already serving $SERVER_URL; stop it first"
    exit 1
  fi

  # Job control gives the server its own process group so stop_server takes down make, uv and uvicorn together.
  set -m
  make server-dev >>"$SERVER_LOG" 2>&1 &
  SERVER_PID=$!
  set +m

  local waited=0
  until curl -fs "$SERVER_URL/health" >/dev/null 2>&1; do
    kill -0 "$SERVER_PID" 2>/dev/null || { echo "server exited early; see $SERVER_LOG"; exit 1; }
    [ "$waited" -lt 60 ] || { echo "server never became healthy; see $SERVER_LOG"; exit 1; }
    waited=$((waited + 1))
    sleep 1
  done
}

stop_server() {
  [ -n "$SERVER_PID" ] || return 0
  kill -TERM -- "-$SERVER_PID" 2>/dev/null || true
  # Reaping the job keeps bash's "Terminated" notice out of the output.
  { wait "$SERVER_PID"; } 2>/dev/null || true

  # Bounded: a health check that keeps answering means this script's server isn't what is serving :8000.
  local waited=0
  while curl -fs "$SERVER_URL/health" >/dev/null 2>&1; do
    if [ "$waited" -ge 60 ]; then
      echo "server still answering on $SERVER_URL (another server running?)"
      exit 1
    fi
    waited=$((waited + 1))
    sleep 0.5
  done
  SERVER_PID=""
}

# Prints every purchase the dev user has on the server, as JSON lines.
pull_dev_purchases() {
  local session_key
  session_key=$(curl -fs -X POST "$SERVER_URL/auth/dev" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg name "$DEV_USER_NAME" '{name: $name}')" | jq -r '.sessionKey')
  curl -fs "$SERVER_URL/sync/pull?since=0" -H "Authorization: Bearer $session_key" | jq -c '.purchases[]'
}

# Fails unless the server holds exactly `expected` live purchases named `name`.
assert_server_count() {
  local name=$1 expected=$2 actual
  actual=$(pull_dev_purchases | jq -s --arg name "$name" '[.[] | select(.name == $name and (.deleted | not))] | length')
  if [ "$actual" != "$expected" ]; then
    echo "FAIL: server has $actual live purchase(s) named \"$name\", expected $expected"
    exit 1
  fi
  echo "OK: server has exactly $expected live purchase(s) named \"$name\""
}

# Prints the UDID of a simulator named $1, preferring a booted one; boots it if none is.
simulator_udid() {
  local name=$1 udid
  udid=$(xcrun simctl list devices available -j | jq -r --arg name "$name" \
    '[.devices[][] | select(.name == $name)] | (map(select(.state == "Booted")) + .) | .[0].udid // empty')
  [ -n "$udid" ] || { echo "no simulator named \"$name\"" >&2; exit 1; }
  xcrun simctl bootstatus "$udid" -b >/dev/null
  echo "$udid"
}

# The most recently built debug Chestnut.app (from npx expo run:ios).
debug_app_path() {
  ls -dt "$HOME"/Library/Developer/Xcode/DerivedData/Chestnut-*/Build/Products/Debug-iphonesimulator/Chestnut.app 2>/dev/null | head -1
}
