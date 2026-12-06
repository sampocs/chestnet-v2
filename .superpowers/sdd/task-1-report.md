# Task 1 report: sync core

Status: DONE_WITH_CONCERNS (small, documented deviations below)
Commit: 5969705 "Record whole-record sync changes from reducer diffs; apply pulled pages"

## What was built
- `src/sync/types.ts`: verbatim from the brief (ChangeKind, SyncedPurchase, Change, OutboxEntry, Account, SyncState, EMPTY_SYNC, PulledPurchase, PullPage, PushResult, PUSH_BATCH).
- `src/sync/recordChanges.ts`:
  - `export function flattenPurchases(data: AppData): Map<string, SyncedPurchase>`
  - `export function recordChanges(prev: AppData, next: AppData, action: Action): Change[]`
- `src/sync/applyPull.ts`: `export function applyPull(data: AppData, page: PullPage): AppData`
- `src/sync/mergeOnSignIn.ts`: `export function mergeOnSignIn(data: AppData, serverHad: { weekStarts: Set<string>; settings: boolean }): Change[]`
- `src/types/index.ts`: `AppData` gains required `account: Account | null` and `sync: SyncState` (via `import type`).
- `src/context/AppContext.tsx`:
  - `export type Action` with new actions: `APPLY_PULL {page}`, `REMOVE_OUTBOX {ids}`, `SET_SYNC_STATUS {lastError?, lastSyncedAt?, notice?}`, `SIGN_IN {account}`, `ENQUEUE {changes}`, `SIGN_OUT_CLEAR`, `DROP_SESSION`.
  - `export const LOCAL_MUTATIONS: ReadonlySet<Action['type']>` (7 week actions + 6 extraneous/move actions).
  - `export function createRecordingReducer(makeId: () => string, now: () => string): (state: AppData, action: Action) => AppData`
  - `export const SESSION_DROPPED_NOTICE = 'You were signed out. Sign in to sync again.'`
  - `AppProvider` uses a module-level `createRecordingReducer(Crypto.randomUUID, () => new Date().toISOString())`, initial state `DEFAULT_APP_DATA`.
- `src/utils/storage.ts`: `DEFAULT_APP_DATA` now exported and includes `account: null, sync: EMPTY_SYNC`; `loadAppData` fills missing `extraneous`, `account`, `sync` (merged over EMPTY_SYNC) and `sync.notice`.
- `src/utils/seedData.ts`, `appReducer.test.ts`, `monthly.test.ts`: fixtures gained the two fields.

## Decisions / deviations
1. **applyPull insertion uses `>=`, not strictly "higher".** A pulled purchase is inserted before the first same-date purchase whose current local index (after removing the pulled one) is >= the pulled position, i.e. it lands at same-date index `position`. With strict `>`, a pulled reorder of existing siblings (server: B=0, A=1 for local [A,B]) leaves [A,B] unchanged; test "applies a reorder of existing purchases" covers it.
2. **ENQUEUE is handled in createRecordingReducer**, because entries need makeId/now. `appReducer` alone returns state unchanged for ENQUEUE. ENQUEUE appends regardless of `account` (it is an explicit request, dispatched after SIGN_IN). Task 2 must dispatch through the provider's dispatch (it does, since AppProvider uses the recording reducer).
3. **recordChanges returns [] when `prev === next`**, so SET_BUDGET on a missing week (reducer no-op) does not emit budget changes.
4. `DROP_SESSION` keeps the rest of `sync` (position, lastSyncedAt, lastError); SIGN_IN resets it to EMPTY_SYNC anyway.
5. `SIGN_OUT_CLEAR` returns `DEFAULT_APP_DATA` (equals `{weeks:{}, defaultBudget:400, extraneous:[], account:null, sync:EMPTY_SYNC}`).
6. `SET_SYNC_STATUS`: `undefined` fields are left unchanged; `null` clears lastError/notice.

## Tests
- `src/sync/__tests__/recordChanges.test.ts` (12): the 11 required cases + SET_BUDGET on missing week emits nothing.
- `src/sync/__tests__/applyPull.test.ts` (14): all brief cases + reorder of existing purchases + no input mutation.
- `src/sync/__tests__/mergeOnSignIn.test.ts` (3).
- `src/context/__tests__/syncActions.test.ts` (10): recording with ids/timestamps, extraneous recording, signed-out no-op, APPLY_PULL/LOAD_DATA/ENSURE_WEEK_EXISTS no-op, ENQUEUE, REMOVE_OUTBOX, SET_SYNC_STATUS, SIGN_IN, SIGN_OUT_CLEAR, DROP_SESSION.

Command: `npx tsc --noEmit && npx jest` -> tsc clean; Test Suites: 6 passed; Tests: 61 passed.

## Concerns
- Pulled positions are compared against local same-date indexes; if a page omits some siblings whose server positions shifted, local order can differ from server order until those siblings are pulled (recordChanges always pushes shifted siblings, so in practice the server sends them).
- A page applying purchases into a missing week creates it with the local `defaultBudget` before that page's `settings` is applied; budget for that week stays local-default unless the page carries a weekBudget for it (consistent with "budgets sync only on explicit edit").
- `expo-crypto` is now imported by AppContext; it loads fine under jest-expo (no mock needed).

## Minor fixes
- applyPull: page settings (unless set_default_budget pending) now applied before purchases, so weeks created by pulled purchases use the server default budget. Added 2 tests (server default; pending local default).
- recordChanges test: "unchanged state emits nothing" now diffs a distinct, structurally-equal state so sameRecord is exercised.
- tsc clean; jest src/sync: 31 passed.
