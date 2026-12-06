# Accounts and offline-first sync

Chestnut adds Sign in with Apple, keeps working fully offline, and syncs each user's data across their devices through a small Railway-hosted API backed by SQLite. Signed out, the app behaves exactly as it does today, with data on the device only. Signing in uploads the device's data and turns on sync. The design takes archie's offline-sync shape (local outbox, push then pull, a per-device "changes since" position, per-user data) in a smaller form.

## Goals and non-goals

- **Goals:**
  - Works offline: every change is applied locally at once and queued.
  - Multiple devices per user.
  - Stays signed in until the user signs out or deletes the account.
  - Never introduces duplicates, lost changes, or a purchase in the wrong bucket.
  - Costs about $0.50–1.50 a month on Railway.
- **Non-goals:**
  - Other login providers.
  - Real-time push between devices.
  - Sharing between users.
  - Syncing UI preferences (the theme stays per-device).
  - A web client.
  - Moving the device to SQLite. The app keeps its AsyncStorage JSON state; this was approach A from brainstorming.

## Data model

### Server (SQLite, one file at `/data/chestnut.db`, WAL mode)

| Table | Columns | Key |
|---|---|---|
| `users` | `id` (uuid text), `apple_sub` (unique), `email` (nullable), `created_at`, `last_seq` (int, default 0) | `id` |
| `sessions` | `key_hash` (sha256 hex), `user_id`, `created_at`, `revoked_at` (nullable) | `key_hash` |
| `purchases` | `user_id`, `id` (client uuid), `bucket` (`everyday` \| `extraneous`), `name`, `amount` (int ≥ 0), `date` (`YYYY-MM-DD`), `position` (int ≥ 0), `deleted` (0/1), `change_seq` | `(user_id, id)` |
| `week_budgets` | `user_id`, `week_start` (`YYYY-MM-DD`, a Sunday), `budget` (int ≥ 0), `change_seq` | `(user_id, week_start)` |
| `settings` | `user_id`, `default_budget` (int ≥ 0), `change_seq` | `user_id` |

- **`change_seq`:** every write takes `users.last_seq + 1`, stores it in the row and in `users.last_seq`, all in one transaction. The numbers are per user and only go up.
- **Indexes:** `(user_id, change_seq)` on each data table.
- **Migrations:** numbered `.sql` files in `server/chestnut_api/migrations/`, applied in order at startup and tracked by `PRAGMA user_version`.

### Device (AsyncStorage, the existing single key)

`AppData` gains:
- `account: { userId: string; email: string | null } | null`. This is null when signed out.
- `sync: { outbox: OutboxEntry[]; position: number; lastError: string | null; lastSyncedAt: string | null }`.
- `Purchase` gains no field. Its position is its index among the purchases on the same date in the same container, which is the existing array order.

The session key lives in `expo-secure-store` (Keychain) under `chestnut.sessionKey`, never in AsyncStorage. Old saved data without `account` or `sync` loads with `account: null` and an empty `sync`.

`OutboxEntry = { id: uuid; createdAt: ISO string; change: Change }` where `Change` is one of:
- `{ kind: 'upsert_purchase', purchase: { id, bucket, name, amount, date, position } }`
- `{ kind: 'delete_purchase', id }`
- `{ kind: 'set_week_budget', weekStart, budget }`
- `{ kind: 'set_default_budget', budget }`

Each change is a whole-record write. Applying it twice gives the same state as applying it once, but a replay can still overwrite a newer edit another device pushed in between (A pushes X=20, the response is lost, B sets X=30, A replays). So the server records each applied or rejected entry id per user (`applied_entries`) in the same transaction and treats a replayed entry as a no-op.

## Recording changes: state diff, not hand-mapped actions

The reducer stays the single source of truth for local behaviour. A pure function `recordChanges(prev: AppData, next: AppData, action): Change[]` runs after every local action when signed in, and appends its changes to `next.sync.outbox` in the same state object, so they are persisted in the same AsyncStorage write.

- **Purchases:** both states are flattened to `{id → {bucket, name, amount, date, position}}`.
  - A record that is new or has changed becomes `upsert_purchase`.
  - A record that disappeared becomes `delete_purchase`.
  - This automatically covers every action: add, edit, delete, restore, move between days, move between buckets, and reorder. A bucket move is an upsert of the same id, so it can never produce two copies.
- **Week budgets:** only an explicit `SET_BUDGET` action emits `set_week_budget`, along with `set_default_budget`, since `SET_BUDGET` also updates the default.
  - `ENSURE_WEEK_EXISTS` emits nothing. Otherwise a device that hasn't pulled yet would overwrite another device's budget with its default.
  - When a week has no budget row, its budget is the user's `default_budget`.
- **Ignored actions:** `LOAD_DATA` and the new sync-only actions below emit nothing.

New reducer actions:
- `APPLY_PULL`: applies a pulled page.
- `REMOVE_OUTBOX`: removes the given entry ids after the server confirms them.
- `SET_SYNC_STATUS`
- `SIGN_IN`: sets `account` and seeds the outbox for the first-sign-in merge.
- `SIGN_OUT_CLEAR`: resets to the empty signed-out state.
- `DROP_SESSION`: a 401. Keeps the data, clears `account` and the outbox, and sets a notice.

## Sync protocol

All endpoints except `/health` and `/auth/*` need `Authorization: Bearer <sessionKey>`.

- **`POST /sync/push`:**
  - Request: `{ entries: OutboxEntry[] }`, up to 100 per request, oldest first.
  - The server applies them in order, in one transaction. Each one is validated:
    - bucket is in the enum;
    - amount is an integer of at least 0;
    - date is a real calendar date;
    - name is 1–200 characters after trimming;
    - `week_start` is a Sunday;
    - budget is at least 0.
  - A valid entry is applied as an upsert keyed by `(user_id, id)` or `(user_id, week_start)`:
    - `delete_purchase` sets `deleted=1` and is a no-op for an unknown id;
    - `upsert_purchase` on a deleted row un-deletes it.
  - An invalid entry is skipped. The response is `{ results: [{ id, status: 'applied' | 'rejected', reason? }] }`.
- **`GET /sync/pull?since=N`:**
  - Returns this user's rows with `change_seq > N`, merged across the three tables in `change_seq` order, at most 500.
  - Response: `{ purchases: [...including deleted], weekBudgets: [...], settings: {...} | null, position, more }`.
  - `position` is the largest `change_seq` included, or N if there is nothing new.

### Device sync run

The run is a pure-ish engine with injected `SyncStore` and `SyncTransport` interfaces, so it can be tested with fakes.

1. **Signed-out check:** if signed out, stop.
2. **Push loop:** while the outbox is not empty, send the oldest 100 entries.
   - On a response, `REMOVE_OUTBOX` the applied and rejected ids. A rejected entry is reported in `lastError` and never blocks the queue.
   - A network error or 5xx stops the run with `lastError = offline`, and the entries are kept.
   - A 401 triggers `DROP_SESSION`.
3. **Pull loop:** call `pull(since=position)` and `APPLY_PULL`, then repeat while `more` is true.
4. **Finish:** set `lastSyncedAt` and clear `lastError`.

`APPLY_PULL` rules:
- **Skip unsent records.** A pulled purchase is skipped if the outbox holds any entry for the same id. Likewise a week budget with an unsent `set_week_budget` for that week, and settings with an unsent `set_default_budget`. Skipped rows come back on a later pull, because pushing bumps their `change_seq`.
- **Deleted purchases** are removed locally wherever they are.
- **Live purchases:** remove any local copy with that id, wherever it is. Then put it in its container:
  - `everyday` goes in week `getWeekStart(date)`, creating the week with `defaultBudget` if needed;
  - `extraneous` goes in the extraneous list.

  Within the same date, it's inserted ordered by `position`.
- **Week budgets** set `weeks[weekStart].budget`, creating an empty week if needed. **Settings** set `defaultBudget`.
- **Position:** `position` is saved in the same state update.

### Triggers

A scheduler serialises runs and merges triggers that arrive mid-run into one rerun (ported from archie's `createSyncScheduler`). Runs are triggered:
- at app launch, after state loads;
- when `AppState` becomes active;
- when `expo-network` reports connected;
- 1s after any change that appended to the outbox (debounced);
- after sign-in.

## Auth

- **`POST /auth/apple { identityToken, email? }`:**
  - Verify the JWT against Apple's JWKS (`https://appleid.apple.com/auth/keys`, cached): issuer `https://appleid.apple.com`, audience equal to the `APPLE_BUNDLE_ID` env (`com.pochyly.chestnut`), and not expired.
  - Find or create the user by `sub`. The email is stored only on the first sign-in, because Apple only sends it then.
  - Create a session with `secrets.token_urlsafe(32)`, storing only its sha256 hash.
  - Return `{ sessionKey, userId, email }`.
- **Sessions never expire.** Only `POST /auth/logout`, which sets `revoked_at`, and `DELETE /account` end them.
- **`POST /auth/dev { name }`:** exists only when the env `ALLOW_DEV_LOGIN=1`, which is never set on Railway. It finds or creates the user with `apple_sub = "dev:<name>"`. Debug builds show a "Dev sign in" button in the account sheet that calls it with `name = "Dev user"`.
- **`DELETE /account`:** deletes the user's purchases, week_budgets, settings, sessions and user row in one transaction.

### First sign-in on a device (`SIGN_IN` merge)

The server wins on first sign-in.

1. Store the session key, then set `account`. The `position` starts at 0 and the outbox is empty.
2. **Pull everything first:** run the pull loop to the end. With nothing queued, every server row is applied: server purchases replace local copies with the same id, server deletions remove local copies, and server week budgets and the default overwrite local ones. While pulling, collect every purchase id the server returned (live or deleted), the weeks with a budget row, and whether a settings row came back.
3. **Upload what the server lacks**, judged against the device's data from just before sign-in:
   - **Purchases:** an `upsert_purchase` only for local purchases whose id the server has never returned, live or deleted. A stale local copy never overwrites a server edit, and nothing deleted on another device is resurrected. Each record (including its position) is taken from the state after the pull.
   - **Week budgets:** a `set_week_budget` for each local week whose budget differs from the default and for which the server has no row.
   - **Default budget:** a `set_default_budget` only if the server had no settings row.
4. Then push, followed by a normal run.
5. If the first pull fails, undo the sign-in (sign back out, keep local data) so a later sign-in redoes the whole merge.

### Sign out

1. Run a push.
2. If the outbox is still not empty, the sheet asks "N changes haven't synced and will be lost. Sign out anyway?"
3. On confirm, call `POST /auth/logout` (best-effort, 3s timeout) and delete the key from SecureStore.
4. Finally `SIGN_OUT_CLEAR`: the device is left with empty signed-out data and the default budget of 400.

### 401 from any call

`DROP_SESSION`:
- delete the key;
- `account = null` and the outbox is cleared;
- the local purchases are kept;
- the account sheet shows "You were signed out. Sign in to sync again."

## UI

- **Header:** the Everyday header is unchanged, except that the moon button becomes a `person-circle-outline` button, testID `account-button`, which opens the account sheet. The theme toggle moves into the sheet.
- **Badge:** an amber count badge on that icon shows the outbox size only when `sync.lastError` is set and the outbox is not empty.
- **Account sheet** (`AccountSheet`, the same sliding-sheet style as `PurchaseSheet`):
  - **Signed out:** the title "Back up and sync" and one line of copy, Apple's `AppleAuthenticationButton` (sign in), a Dark mode switch, and, in `__DEV__`, a "Dev sign in" button (testID `dev-sign-in`).
  - **Signed in:**
    - a row "Signed in with Apple" with the email (or "Hidden email");
    - a row "Sync" reading "✓ Up to date · <relative time>", "N changes waiting · offline", or "Syncing…" (testID `sync-status`);
    - the Dark mode switch;
    - "Sign out" (testID `sign-out`) and "Delete account", the latter in red with a confirm step.
  - **Notice:** after a 401, a dismissible line at the top: "You were signed out. Sign in to sync again."
- **Confirmations** are built into the sheet; nothing uses `Alert`.

## Server layout and deploy

- **`server/`:** a uv project with Python 3.13, FastAPI, uvicorn, PyJWT with `cryptography`, and httpx (for JWKS).
  - `chestnut_api/app.py` builds the app and mounts the routers.
  - `db.py` handles connections, transactions and migrations.
  - `auth.py` covers Apple verification, sessions and the dev login.
  - `sync.py` covers push and pull.
  - `account.py` and `models.py` (the Pydantic shapes).
  - `migrations/0001_init.sql`.
  - Tests live in `server/tests/`.
  - Python conventions follow the user's AGENTS.md: module imports, typing, guard clauses, and named arguments.
- **`server/Dockerfile`:** uv-based. It runs `uvicorn chestnut_api.app:app --host 0.0.0.0 --port $PORT`. Migrations run on startup.
- **Railway:**
  - a new project `chestnut` with one service `api`, root directory `server`, built from the Dockerfile;
  - a volume mounted at `/data`;
  - env `DATABASE_PATH=/data/chestnut.db` and `APPLE_BUNDLE_ID=com.pochyly.chestnut`;
  - healthcheck `/health`, and a public domain.
- **App config:** `app.json` `extra.apiUrl` holds the Railway URL. In `__DEV__`, `EXPO_PUBLIC_API_URL` overrides it (`http://localhost:8000` for the simulator).
- **App capability:**
  - `expo-apple-authentication`, with `ios.usesAppleSignIn: true` in `app.json`;
  - `expo-secure-store`;
  - `expo-network`.

  These need a native rebuild.
- **`Makefile`:**
  - `server-dev` runs uvicorn locally with `ALLOW_DEV_LOGIN=1` and a local DB file;
  - `server-test` runs pytest;
  - `maestro-sync` runs the sync flows against the local server.

## Testing (correctness is the top priority)

1. **Jest, `src/sync/`:**
   - `recordChanges`: each reducer action gives exactly the expected changes. A bucket move is one upsert, never a delete plus an upsert; a reorder upserts only the shifted siblings; `ENSURE_WEEK_EXISTS` gives nothing.
   - `APPLY_PULL`: skipping unsent records, deletes, moving between containers, ordering by position, and creating missing weeks.
   - **The engine with a fake transport and an in-memory fake server** that implements the real push and pull semantics:
     - a push failing mid-batch;
     - the app being "killed" after the server applied a batch but before `REMOVE_OUTBOX`, with a replay;
     - a duplicate batch;
     - undo of a delete or a move while offline;
     - the first-sign-in merge with overlapping data;
     - sign-out with unsent changes;
     - a 401.
   - **A randomized two-device property test:** a seeded generator of add, edit, delete, move, reorder and budget changes and syncs, interleaved on two devices. After a final sync on both, each device's flattened purchases must equal the server's non-deleted rows, with no duplicate ids anywhere and every purchase in exactly one container.
2. **pytest, `server/tests/`** (a real temp SQLite file):
   - applying the same push twice gives the same result;
   - `change_seq` and pull paging (`more` and `position`);
   - un-delete;
   - validation rejects bad input;
   - user isolation: one user can't read or overwrite another's data;
   - logout revokes the session, and delete account removes everything;
   - Apple verification with a locally generated RSA key and JWKS;
   - the dev login is off unless its env var is set.
3. **Maestro against `make server-dev`:**
   - the existing four flows, still passing signed out;
   - `sync_signin.yaml`: dev sign in, add a purchase, and see the status "Up to date";
   - `sync_offline.yaml`: a script stops the server, edits offline, sees "changes waiting", restarts the server, sees "Up to date", and checks the row exists once;
   - `sync_second_device.yaml`: a script runs it on a second booted simulator, signs in to the same dev user, and asserts the same purchases are there exactly once;
   - `sync_signout.yaml`: sign out with pending changes shows the warning.

## Out of scope

Android or web login, conflict UI, server-side analytics, rate limiting beyond Railway's defaults, App Store submission.
