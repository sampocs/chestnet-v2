# What Chestnut puts on the Mac

Everything this project leaves on the Mac outside the repo folder itself, and how to remove it. Anything new the
project installs on the Mac (a background job, a container, a folder outside the repo) gets a row here in the same
change.

## Runs in the background

| What | Where | Cost | Remove |
| --- | --- | --- | --- |
| Phone installs, through the shared [phone-installer](https://github.com/sampocs/phone-installer) job (registered by `phone-install.conf`): installs main's latest app change on the iPhone | One launchd job shared by all of Sam's apps, `~/Library/LaunchAgents/com.sampocs.phone-installer.plist`. Its own [MAC_FOOTPRINT.md](https://github.com/sampocs/phone-installer/blob/main/MAC_FOOTPRINT.md) lists everything it keeps | Nothing stays running. Every 15 min while awake, a few seconds' check. Only on a new app change, with the phone reachable (the Mac can be on battery): one Release build at a time, several minutes of full CPU and a few GB of memory | This app only: `~/.phone-installer/phone-installer unregister chestnut`. Everything: `~/.phone-installer/uninstall.sh`. Deleting the repo unregisters it on the next pass |

## Files outside the repo

| What | Where | Size | Remove |
| --- | --- | --- | --- |
| phone-installer's build checkout for Chestnut (its own clone of the repo from GitHub, with node_modules and the iOS build) | `~/.phone-installer/builds/chestnut/` | About 2 to 3 GB | `~/.phone-installer/phone-installer unregister chestnut` |
| Xcode build cache for the debug app (`npx expo run:ios`) | `~/Library/Developer/Xcode/DerivedData/Chestnut-*` | A few GB | `rm -rf ~/Library/Developer/Xcode/DerivedData/Chestnut-*` |
| Maestro and Java 17, used by the Maestro flows (shared with other projects) | `~/.maestro/`, Homebrew `openjdk@17` | About 500 MB together | `rm -rf ~/.maestro`, `brew uninstall openjdk@17`, only if no other project uses them |
| Sync flows' server log | `$TMPDIR/chestnut-maestro-server.log` | Small | macOS clears `$TMPDIR` on its own |
