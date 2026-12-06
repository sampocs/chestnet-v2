#!/usr/bin/env bash
# The offline flow: sync with the server up, add a purchase with it down, bring it back, and check
# the offline purchase reached the server exactly once (no loss, no duplicate from a retried push).
set -euo pipefail

cd "$(dirname "$0")/.."
source maestro/sync_lib.sh

DEVICE="${MAESTRO_DEVICE:-$(simulator_udid "iPhone 17 Pro")}"
trap stop_server EXIT

reset_server_db
start_server
maestro --device "$DEVICE" test maestro/sync_offline_1_signin.yaml

stop_server
maestro --device "$DEVICE" test maestro/sync_offline_2_add.yaml

start_server
maestro --device "$DEVICE" test maestro/sync_offline_3_synced.yaml

assert_server_count "While offline" 1
assert_server_count "Before offline" 1
