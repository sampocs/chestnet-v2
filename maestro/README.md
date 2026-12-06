# Maestro flows

UI flows that drive the debug app on the iOS simulator. Chestnut stores everything on the device, so the signed-out flows (`make maestro`) need no backend. The sync flows (`make maestro-sync`) run against the local sync API in `server/`, which their scripts start and stop themselves. Every flow begins with a clean install (`launch.yaml` uses `clearState` and `clearKeychain`, so no session key survives).

| Flow | What it proves |
| --- | --- |
| `extraneous_add.yaml` | Extraneous tab empty state, add a purchase from its +, the row lands under this month and the month heading and "this year" pill show its amount |
| `move_buckets.yaml` | Add from Everyday straight into Extraneous with the ✈ button (toast, gone from Everyday, present on Extraneous), move it back with the receipt button, Undo, move it again and find it on Everyday |
| `history_monthly.yaml` | One purchase in each bucket; Trends → Monthly shows the combined month total and its "$40 + $300" split; Weekly shows only the Everyday spend |
| `week_swipe.yaml` | Add an Everyday purchase, swipe right across the spent / budget totals to the previous (empty) week, swipe left to come back to it |
| `launch.yaml` | Shared preamble (fresh install, empty keychain, waits for the tab bar); not run on its own |
| `add_purchase.yaml` | Shared step that fills the open sheet's name and amount from `NAME` / `AMOUNT`; not run on its own |

### Sync flows (`make maestro-sync`)

Each `run_sync_*.sh` deletes `server/chestnut-dev.db`, starts `make server-dev` (port 8000, dev login on), runs its Maestro parts, stops the server when it needs the app offline, and finishes by pulling the dev user's purchases with `curl` + `jq` to check the server has each one exactly once. Shared shell helpers live in `sync_lib.sh`.

| Script | Flows | What it proves |
| --- | --- | --- |
| `run_sync_signin.sh` | `sync_signin.yaml` | Dev sign in on a fresh install reaches "Up to date"; "Synced lunch" ($12) syncs (status back to "Up to date", no badge) and is on the server once |
| `run_sync_offline.sh` | `sync_offline_1_signin` → server stopped → `sync_offline_2_add` → server restarted → `sync_offline_3_synced` | "While offline" added with the server down shows the badge and "1 changes waiting · offline"; returning to the foreground syncs it; both rows appear once on the device and once on the server |
| `run_sync_two_devices.sh` | `sync_first_device` on A, `sync_second_device` on B | Installs the same debug build on "iPhone 17 Pro" (A) and "iPhone 17" (B, booted if needed). A adds "From A"; a fresh B signing in as the same dev user shows `purchase-row-From A` exactly once; the server has it once |
| `run_sync_signout.sh` | `sync_signout_1_signin` → server stopped → `sync_signout_2_blocked` → server restarted → `sync_signout_3_signout` | Sign out with an unsynced purchase asks first ("1 changes haven't synced…"), Cancel keeps the account; once the server is back the change syncs and Sign out returns to "Back up and sync" |

Shared sync steps (not run on their own): `sync_sign_in.yaml` (account button → Dev sign in → "Up to date" → close), `sync_add_everyday.yaml` (add an Everyday purchase `NAME` / `AMOUNT`), `sync_assert_up_to_date.yaml` (open the sheet and wait for "Up to date").

"Exactly once" on the device is `assertVisible` on the row's testID plus `assertNotVisible` on the same id with `index: 1`; on the server it is a `jq` count of live rows with that name. The Dev sign in button always uses the dev user "Dev user" (`DEV_USER_NAME` in `src/sync/syncController.ts`), so the `curl` checks sign in as that name to read the same account.

## One-time setup

- Java 17+: `brew install openjdk@17`
- Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`
- The Makefile puts both on `PATH` itself (`/opt/homebrew/opt/openjdk@17/bin` and `~/.maestro/bin`).

## Running

1. Boot an iOS simulator (e.g. iPhone 17 Pro) and install the debug build: `npx expo run:ios`. Leave Metro running.
2. `make maestro`. With more than one simulator booted, pick one: `make maestro MAESTRO_DEVICE=<udid>` (`xcrun simctl list devices booted`).

### Sync flows

The debug build has to talk to the local server instead of `app.json`'s `extra.apiUrl`. `EXPO_PUBLIC_API_URL` overrides it in debug builds only (`src/sync/apiUrl.ts`), and Metro inlines it when it bundles, so it must be set on the command that starts Metro:

1. `EXPO_PUBLIC_API_URL=http://localhost:8000 npx expo run:ios --device "iPhone 17 Pro"` and leave Metro running. If you restart Metro on its own, use `EXPO_PUBLIC_API_URL=http://localhost:8000 npx expo start`, or the app will try the Railway URL. After adding a native module (or on a fresh checkout), run `npx expo prebuild --platform ios --clean` first.
2. Make sure nothing else is serving port 8000 (the scripts refuse to start otherwise).
3. `make maestro-sync`. Device A defaults to the simulator named "iPhone 17 Pro" and device B to "iPhone 17" (a booted one is preferred; otherwise it is booted). Override with `make maestro-sync MAESTRO_DEVICE=<udid> MAESTRO_DEVICE_B=<udid>`. Each script can also be run on its own, e.g. `maestro/run_sync_offline.sh`. Server output goes to `$TMPDIR/chestnut-maestro-server.log`.

Simulators reach the Mac's `localhost`, so both devices share the one server and the one Metro.

If the first Debug build after clearing DerivedData fails to link with `Undefined symbols … facebook::react::Sealable::Sealable()`, run `npx expo run:ios` again: React Native's prebuilt core can get the wrong flavor on a fresh first Debug build (react-native#57293), and the second build picks the right one.
