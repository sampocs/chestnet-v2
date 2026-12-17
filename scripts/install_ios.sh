#!/usr/bin/env bash
# Builds the Release app and installs it on the first connected iPhone.
# The phone must be unlocked and paired with this Mac (cable, or the same Wi-Fi once paired).
# Usage: scripts/install_ios.sh
# On success it tells phone-installer (github.com/sampocs/phone-installer) which commit the phone has, so manual
# installs count too.
set -euo pipefail

TEAM_ID="3W3H65F89G"
APP_PATH="ios/build/Build/Products/Release-iphoneos/Chestnut.app"

cd "$(dirname "$0")/.."

# Find the phone first, so a missing device fails before a multi-minute build.
# Xcode 27 lists simulators too and identifies a phone by its UDID (00008160-000C7D343688000A), so keep physical
# devices and accept both ID formats; states are whole words because "unavailable" contains "available".
DEVICE=$(xcrun devicectl list devices --hide-headers | grep -w physical | grep iPhone | grep -wE "connected|available" \
  | grep -oE "[0-9A-F]{8}-[0-9A-F]{16}|[0-9A-F]{8}-([0-9A-F]{4}-){3}[0-9A-F]{12}" | head -1 || true)
if [ -z "$DEVICE" ]; then
  echo "No available iPhone found. Unlock it, plug it in, and trust this Mac." >&2
  exit 1
fi

npx expo prebuild --platform ios --clean

# Building for the phone itself, not a generic device, lets these flags register a new phone with
# the team and add it to the signing profile; a generic build keeps reusing a profile that lacks it.
xcodebuild \
  -workspace ios/Chestnut.xcworkspace \
  -scheme Chestnut \
  -configuration Release \
  -destination "id=$DEVICE" \
  -derivedDataPath ios/build \
  -allowProvisioningUpdates \
  -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  | tail -20

xcrun devicectl device install app --device "$DEVICE" "$APP_PATH"
echo "Installed Chestnut on $DEVICE"

# Only when phone-installer is set up: a manual install shouldn't create folders on the Mac.
if [ -d "$HOME/.phone-installer/installed" ]; then
  git rev-parse HEAD >"$HOME/.phone-installer/installed/chestnut"
fi
