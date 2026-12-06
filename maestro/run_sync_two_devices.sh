#!/usr/bin/env bash
# Two simulators, one dev account: what device A adds shows up on a fresh device B exactly once.
set -euo pipefail

cd "$(dirname "$0")/.."
source maestro/sync_lib.sh

DEVICE_A="${MAESTRO_DEVICE:-$(simulator_udid "iPhone 17 Pro")}"
DEVICE_B="${MAESTRO_DEVICE_B:-$(simulator_udid "iPhone 17")}"
[ "$DEVICE_A" != "$DEVICE_B" ] || { echo "device A and B are the same simulator"; exit 1; }

# Both devices run the same debug build (its JS comes from the running Metro).
APP_PATH=$(debug_app_path)
[ -n "$APP_PATH" ] || { echo "no debug Chestnut.app; run npx expo run:ios first"; exit 1; }
xcrun simctl install "$DEVICE_A" "$APP_PATH"
xcrun simctl install "$DEVICE_B" "$APP_PATH"

trap stop_server EXIT
reset_server_db
start_server

maestro --device "$DEVICE_A" test maestro/sync_first_device.yaml
maestro --device "$DEVICE_B" test maestro/sync_second_device.yaml

# B's sign-in merge uploads nothing of its own, so the server still has A's row once.
assert_server_count "From A" 1
