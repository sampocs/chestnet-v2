import type { AppData } from '../types';
import type { Action } from '../context/AppContext';
import { mergeOnSignIn } from './mergeOnSignIn';
import { clearSessionKey } from './session';
import { ChangeKind, PUSH_BATCH } from './types';
import type { Account, Change, OutboxEntry, PullPage, PushResult } from './types';

export const OFFLINE_ERROR = 'offline';
export const REJECTED_ERROR = 'Some changes were rejected';
export const SYNC_FAILED_ERROR = 'Sync failed';

// Week budgets keyed by weekStart, the default budget by a fixed key; purchases have no budget key.
const DEFAULT_BUDGET_KEY = 'default';

export interface SyncStore {
  getState(): AppData; // latest state (read after each dispatch)
  dispatch(action: Action): void;
}

export interface SyncTransport {
  push(entries: OutboxEntry[]): Promise<PushResult[]>;
  pull(since: number): Promise<PullPage>;
}

// The server could not be reached, or answered 5xx: keep the outbox and try again later.
export class NetworkError extends Error {}

// The session key is missing, unknown or revoked.
export class UnauthorizedError extends Error {}

// The user signed out (or into another account) while a request was in flight; its result no longer applies.
class AccountChangedError extends Error {}

interface ServerKeys {
  weekStarts: Set<string>;
  settings: boolean;
}

// One sync run: push the whole outbox, then pull everything new. Never throws for offline or 401.
export async function runSync(store: SyncStore, transport: SyncTransport): Promise<void> {
  const account = store.getState().account;
  if (!account) return;

  try {
    const rejected = await pushOutbox(store, transport, account);
    await pullPages(store, transport, account);
    store.dispatch({
      type: 'SET_SYNC_STATUS',
      lastError: rejected ? REJECTED_ERROR : null,
      lastSyncedAt: new Date().toISOString(),
    });
  } catch (error) {
    await handleRunError(store, account, error);
  }
}

// Pulls every page newer than the saved position. Errors propagate to the caller.
export async function pullAll(store: SyncStore, transport: SyncTransport): Promise<void> {
  const account = store.getState().account;
  if (!account) return;
  await pullPages(store, transport, account);
}

// First sign-in on this device: merges local data with whatever the account already holds on the server.
// If the initial pull fails, the sign-in is undone (and the error rethrown) so the merge is never skipped.
export async function signInAndMerge(args: {
  store: SyncStore;
  transport: SyncTransport;
  account: Account;
}): Promise<void> {
  const { store, transport, account } = args;
  store.dispatch({ type: 'SIGN_IN', account });
  const local = store.getState();

  // Purchases are queued before the pull so the pull skips them: the device's copy of a purchase both sides
  // have wins, and any edit made while the pull is in flight is queued after (and so overrides) this upload.
  const nothingOnServer: ServerKeys = { weekStarts: new Set(), settings: true };
  store.dispatch({ type: 'ENQUEUE', changes: mergeOnSignIn(local, nothingOnServer).filter(isPurchaseChange) });

  const serverHad: ServerKeys = { weekStarts: new Set(), settings: false };
  try {
    await pullPages(store, transport, account, (page) => {
      for (const { weekStart } of page.weekBudgets) serverHad.weekStarts.add(weekStart);
      if (page.settings) serverHad.settings = true;
    });
  } catch (error) {
    if (error instanceof AccountChangedError) return;
    await undoSignIn(store);
    throw error;
  }

  // Budgets only fill gaps on the server, judged against the device's data from before the pull.
  // A budget edited during the pull is already queued, and is newer than anything computed here.
  const pending = pendingBudgetKeys(store.getState());
  const budgetChanges = mergeOnSignIn(local, serverHad).filter((change) => {
    const key = budgetKey(change);
    return key !== null && !pending.has(key);
  });
  store.dispatch({ type: 'ENQUEUE', changes: budgetChanges });

  await runSync(store, transport);
}

// Serialises sync runs: at most one at a time, and any number of requests during a run cause exactly one rerun.
export function createSyncScheduler(run: () => Promise<void>): { request(): void; idle(): Promise<void> } {
  let active: Promise<void> | null = null;
  let rerun = false;

  // Clears `active` synchronously after the last rerun check, so no request can land between the two and be lost.
  const loop = async (): Promise<void> => {
    try {
      do {
        rerun = false;
        try {
          await run();
        } catch (error) {
          console.warn('Sync run failed', error);
        }
      } while (rerun);
    } finally {
      active = null;
    }
  };

  return {
    request() {
      if (active) {
        rerun = true;
        return;
      }
      active = loop();
    },
    async idle() {
      while (active) await active;
    },
  };
}

// Sends the outbox oldest-first in batches until it is empty. Returns whether the server rejected any entry.
async function pushOutbox(store: SyncStore, transport: SyncTransport, account: Account): Promise<boolean> {
  let rejected = false;
  while (store.getState().sync.outbox.length > 0) {
    const batch = store.getState().sync.outbox.slice(0, PUSH_BATCH);
    const results = await transport.push(batch);
    assertSameAccount(store, account);

    // Applied and rejected entries are both done; a rejected one must never block the queue.
    const batchIds = new Set(batch.map((entry) => entry.id));
    const doneIds = results.map((result) => result.id).filter((id) => batchIds.has(id));
    if (doneIds.length === 0) throw new Error('Push response did not acknowledge any entry');
    store.dispatch({ type: 'REMOVE_OUTBOX', ids: doneIds });

    if (results.some((result) => result.status === 'rejected')) {
      rejected = true;
      store.dispatch({ type: 'SET_SYNC_STATUS', lastError: REJECTED_ERROR });
    }
  }
  return rejected;
}

async function pullPages(
  store: SyncStore,
  transport: SyncTransport,
  account: Account,
  onPage: (page: PullPage) => void = () => {},
): Promise<void> {
  let more = true;
  while (more) {
    const page = await transport.pull(store.getState().sync.position);
    assertSameAccount(store, account);
    onPage(page);
    store.dispatch({ type: 'APPLY_PULL', page });
    more = page.more;
  }
}

async function handleRunError(store: SyncStore, account: Account, error: unknown): Promise<void> {
  // A late failure must not touch a different session (or the signed-out state) that replaced this one.
  if (error instanceof AccountChangedError || !isSameAccount(store.getState().account, account)) return;
  if (error instanceof NetworkError) {
    store.dispatch({ type: 'SET_SYNC_STATUS', lastError: OFFLINE_ERROR });
    return;
  }
  if (error instanceof UnauthorizedError) {
    await clearSessionKey();
    store.dispatch({ type: 'DROP_SESSION' });
    return;
  }

  // Unexpected: surface it so a stuck outbox is visible, then let the caller see the error.
  store.dispatch({ type: 'SET_SYNC_STATUS', lastError: SYNC_FAILED_ERROR });
  throw error;
}

// Leaves the device signed out with its data intact, so a later sign-in redoes the whole merge.
async function undoSignIn(store: SyncStore): Promise<void> {
  await clearSessionKey();
  store.dispatch({ type: 'DROP_SESSION' });
  store.dispatch({ type: 'SET_SYNC_STATUS', notice: null, lastError: null });
}

function assertSameAccount(store: SyncStore, account: Account): void {
  if (!isSameAccount(store.getState().account, account)) throw new AccountChangedError();
}

export function isSameAccount(current: Account | null, expected: Account): boolean {
  return current?.userId === expected.userId;
}

function isPurchaseChange(change: Change): boolean {
  return change.kind === ChangeKind.UpsertPurchase || change.kind === ChangeKind.DeletePurchase;
}

function budgetKey(change: Change): string | null {
  if (change.kind === ChangeKind.SetWeekBudget) return change.weekStart;
  if (change.kind === ChangeKind.SetDefaultBudget) return DEFAULT_BUDGET_KEY;
  return null;
}

function pendingBudgetKeys(data: AppData): Set<string> {
  const keys = data.sync.outbox.map((entry) => budgetKey(entry.change));
  return new Set(keys.filter((key): key is string => key !== null));
}
