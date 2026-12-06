#!/usr/bin/env bash
# Sign in, add a purchase, see it sync; then check the server holds it exactly once.
set -euo pipefail

cd "$(dirname "$0")/.."
source maestro/sync_lib.sh

DEVICE="${MAESTRO_DEVICE:-$(simulator_udid "iPhone 17 Pro")}"
trap stop_server EXIT

reset_server_db
start_server
maestro --device "$DEVICE" test maestro/sync_signin.yaml
assert_server_count "Synced lunch" 1
