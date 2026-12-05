#!/usr/bin/env bash
# Builds the Release app and installs it on the first connected iPhone.
# The phone must be unlocked and paired with this Mac (cable, or the same Wi-Fi once paired).
# Usage: scripts/install_ios.sh
set -euo pipefail

TEAM_ID="3W3H65F89G"
APP_PATH="ios/build/Build/Products/Release-iphoneos/Chestnut.app"

cd "$(dirname "$0")/.."

# Find the phone first, so a missing device fails before a multi-minute build.
DEVICE=$(xcrun devicectl list devices | grep iPhone | grep -E "connected|available" \
  | grep -oE "[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}" | head -1 || true)
if [ -z "$DEVICE" ]; then
  echo "No available iPhone found. Unlock it, plug it in, and trust this Mac." >&2
  exit 1
fi

npx expo prebuild --platform ios --clean

xcodebuild \
  -workspace ios/Chestnut.xcworkspace \
  -scheme Chestnut \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -derivedDataPath ios/build \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  | tail -20

xcrun devicectl device install app --device "$DEVICE" "$APP_PATH"
echo "Installed Chestnut on $DEVICE"
