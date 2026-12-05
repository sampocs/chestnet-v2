# Maestro flows

UI flows that drive the debug app on the iOS simulator. Chestnut stores everything on the device, so there is no backend to start; each flow begins with a clean install (`launch.yaml` uses `clearState`).

| Flow | What it proves |
| --- | --- |
| `extraneous_add.yaml` | Extraneous tab empty state, add a purchase from its +, the row lands under this month and the month heading and "this year" pill show its amount |
| `move_buckets.yaml` | Add from Everyday straight into Extraneous with the ✈ button (toast, gone from Everyday, present on Extraneous), move it back with the receipt button, Undo, move it again and find it on Everyday |
| `history_monthly.yaml` | One purchase in each bucket; Trends → Monthly shows the combined month total and its "$40 + $300" split; Weekly shows only the Everyday spend |
| `week_swipe.yaml` | Add an Everyday purchase, swipe right across the spent / budget totals to the previous (empty) week, swipe left to come back to it |
| `launch.yaml` | Shared preamble (fresh install, waits for the tab bar); not run on its own |
| `add_purchase.yaml` | Shared step that fills the open sheet's name and amount from `NAME` / `AMOUNT`; not run on its own |

## One-time setup

- Java 17+: `brew install openjdk@17`
- Maestro: `curl -fsSL "https://get.maestro.mobile.dev" | bash`
- The Makefile puts both on `PATH` itself (`/opt/homebrew/opt/openjdk@17/bin` and `~/.maestro/bin`).

## Running

1. Boot an iOS simulator (e.g. iPhone 17 Pro) and install the debug build: `npx expo run:ios`. Leave Metro running.
2. `make maestro`. With more than one simulator booted, pick one: `make maestro MAESTRO_DEVICE=<udid>` (`xcrun simctl list devices booted`).

If the first Debug build after clearing DerivedData fails to link with `Undefined symbols … facebook::react::Sealable::Sealable()`, run `npx expo run:ios` again: React Native's prebuilt core can get the wrong flavor on a fresh first Debug build (react-native#57293), and the second build picks the right one.
