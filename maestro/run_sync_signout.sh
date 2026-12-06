#!/usr/bin/env bash
# Sign out with an unsynced change asks first; once the server is back and the change syncs, sign out goes through.
set -euo pipefail

cd "$(dirname "$0")/.."
source maestro/sync_lib.sh

DEVICE="${MAESTRO_DEVICE:-$(simulator_udid "iPhone 17 Pro")}"
trap stop_server EXIT

reset_server_db
start_server
maestro --device "$DEVICE" test maestro/sync_signout_1_signin.yaml

stop_server
maestro --device "$DEVICE" test maestro/sync_signout_2_blocked.yaml

start_server
maestro --device "$DEVICE" test maestro/sync_signout_3_signout.yaml

# The change made while the server was down reached it before sign-out cleared the device.
assert_server_count "Unsynced snack" 1
