jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => 'session'),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import * as SecureStore from 'expo-secure-store';
import { Bucket } from '../../types';
import type { AppData, Purchase } from '../../types';
import { SESSION_DROPPED_NOTICE } from '../../context/AppContext';
import {
  NetworkError,
  REJECTED_ERROR,
  OFFLINE_ERROR,
  SYNC_FAILED_ERROR,
  createSyncScheduler,
  pullAll,
  runSync,
  signInAndMerge,
} from '../engine';
import type { SyncStore, SyncTransport } from '../engine';
import { flattenPurchases } from '../recordChanges';
import { ChangeKind } from '../types';
import type { Change, OutboxEntry, PulledPurchase, SyncedPurchase } from '../types';
import { createFakeServer } from './fakeServer';
import { createTestStore, emptyData } from './testStore';

const USER = 'u1';
const ACCOUNT = { userId: USER, email: null };
const WEEK = '2026-11-29';
const OTHER_WEEK = '2026-11-22';
const DAY = '2026-12-01';

function buy(id: string, amount = 10, date = DAY): Purchase {
  return { id, name: id, amount, date };
}

function signedInStore(purchases: Purchase[] = []): SyncStore {
  return createTestStore(
    emptyData({ account: ACCOUNT, weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases } } }),
  );
}

function upsert(purchase: Purchase, position = 0, bucket = Bucket.Everyday): Change {
  return { kind: ChangeKind.UpsertPurchase, purchase: { ...purchase, bucket, position } };
}

function stripDeleted({ deleted: _deleted, ...purchase }: PulledPurchase): SyncedPurchase {
  return purchase;
}

function allIds(data: AppData): string[] {
  return [...Object.values(data.weeks).flatMap((week) => week.purchases), ...data.extraneous].map((p) => p.id);
}

describe('runSync', () => {
  it('keeps the outbox while offline and empties it on the next run', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });

    server.failNextPush();
    await runSync(store, transport);
    expect(store.getState().sync.outbox).toHaveLength(1);
    expect(store.getState().sync.lastError).toBe(OFFLINE_ERROR);

    await runSync(store, transport);
    expect(store.getState().sync.outbox).toEqual([]);
    expect(store.getState().sync.lastError).toBeNull();
    expect(store.getState().sync.lastSyncedAt).not.toBeNull();
    expect(server.livePurchases(USER).map((p) => p.id)).toEqual(['p1']);
  });

  it('replays a push whose response was lost without duplicating rows', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });

    server.failAfterApply();
    await runSync(store, transport);
    expect(store.getState().sync.outbox).toHaveLength(1);
    expect(server.rows(USER).purchases.size).toBe(1);

    await runSync(store, transport);
    expect(store.getState().sync.outbox).toEqual([]);
    expect(server.rows(USER).purchases.size).toBe(1);
    expect(allIds(store.getState())).toEqual(['p1']);
  });

  it('applies the same entries twice idempotently', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const entries: OutboxEntry[] = [
      { id: 'e1', createdAt: 'now', change: upsert(buy('p1')) },
      { id: 'e2', createdAt: 'now', change: { kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 300 } },
    ];

    await transport.push(entries);
    const firstPurchases = server.livePurchases(USER);
    const firstSeq = server.rows(USER).lastSeq;
    await transport.push(entries);

    expect(server.livePurchases(USER)).toEqual(firstPurchases);
    expect(server.rows(USER).purchases.size).toBe(1);
    expect(server.rows(USER).weekBudgets.get(WEEK)?.budget).toBe(300);
    expect(server.rows(USER).lastSeq).toBe(firstSeq);
  });

  it('leaves a purchase live after an offline delete and undo', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1', 25) });
    await runSync(store, transport);

    store.dispatch({ type: 'DELETE_PURCHASE', weekStart: WEEK, purchaseId: 'p1' });
    server.failNextPush();
    await runSync(store, transport);
    store.dispatch({ type: 'RESTORE_PURCHASE', weekStart: WEEK, purchase: buy('p1', 25), index: 0 });
    await runSync(store, transport);

    expect(server.livePurchases(USER)).toEqual([
      { ...buy('p1', 25), bucket: Bucket.Everyday, position: 0, deleted: false },
    ]);
    expect(store.getState().weeks[WEEK].purchases).toEqual([buy('p1', 25)]);
  });

  it('leaves a purchase in everyday after an offline move to extraneous and undo', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });
    await runSync(store, transport);

    store.dispatch({ type: 'MOVE_TO_EXTRANEOUS', weekStart: WEEK, purchaseId: 'p1', purchase: buy('p1') });
    server.failNextPush();
    await runSync(store, transport);
    store.dispatch({ type: 'MOVE_TO_EVERYDAY', purchaseId: 'p1', purchase: buy('p1') });
    await runSync(store, transport);

    expect(server.rows(USER).purchases.get('p1')?.bucket).toBe(Bucket.Everyday);
    expect(store.getState().extraneous).toEqual([]);
    expect(store.getState().weeks[WEEK].purchases).toEqual([buy('p1')]);
  });

  it('skips a pulled purchase with a pending local change, then converges', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1', 10) });
    await runSync(store, transport);

    server.apply(USER, [upsert(buy('p1', 99))]);
    store.dispatch({ type: 'EDIT_PURCHASE', weekStart: WEEK, purchase: buy('p1', 50) });
    await pullAll(store, transport);
    expect(store.getState().weeks[WEEK].purchases).toEqual([buy('p1', 50)]);

    await runSync(store, transport);
    expect(server.rows(USER).purchases.get('p1')?.amount).toBe(50);
    expect(store.getState().weeks[WEEK].purchases).toEqual([buy('p1', 50)]);
  });

  it('pulls 1,200 rows in three pages of 500', async () => {
    const server = createFakeServer({ pageSize: 500 });
    const transport = server.transportFor(USER);
    const seeded = Array.from({ length: 1200 }, (_, index) => upsert(buy(`p${index}`), index));
    server.apply(USER, seeded);
    const store = signedInStore();

    await runSync(store, transport);

    expect(server.pullCount).toBe(3);
    expect(flattenPurchases(store.getState()).size).toBe(1200);
    expect(store.getState().sync.position).toBe(1200);
    expect(store.getState().weeks[WEEK].purchases.map((p) => p.id)).toEqual(seeded.map((_, i) => `p${i}`));
  });

  it('drops the session on a 401 but keeps the purchases', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });

    server.setUnauthorized(true);
    await runSync(store, transport);

    const state = store.getState();
    expect(state.account).toBeNull();
    expect(state.sync.outbox).toEqual([]);
    expect(state.sync.notice).toBe(SESSION_DROPPED_NOTICE);
    expect(state.weeks[WEEK].purchases).toEqual([buy('p1')]);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chestnut.sessionKey');
  });

  it('removes a rejected entry, reports it, and still applies later entries', async () => {
    const server = createFakeServer();
    const transport = server.transportFor(USER);
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: { ...buy('bad'), name: '   ' } });
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p3') });

    await runSync(store, transport);

    expect(store.getState().sync.outbox).toEqual([]);
    expect(store.getState().sync.lastError).toBe(REJECTED_ERROR);
    expect(server.livePurchases(USER).map((p) => p.id).sort()).toEqual(['p1', 'p3']);
  });

  it('records a failure and rethrows on an unexpected error', async () => {
    const store = signedInStore();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });
    const transport: SyncTransport = {
      push: async () => {
        throw new Error('boom');
      },
      pull: createFakeServer().transportFor(USER).pull,
    };

    await expect(runSync(store, transport)).rejects.toThrow('boom');

    expect(store.getState().sync.lastError).toBe(SYNC_FAILED_ERROR);
    expect(store.getState().sync.outbox.length).toBeGreaterThan(0);
  });

  it('does nothing when signed out', async () => {
    const server = createFakeServer();
    const store = createTestStore(emptyData());

    await runSync(store, server.transportFor(USER));

    expect(server.pushCount + server.pullCount).toBe(0);
  });

  it('ignores a pull that finishes after the user signed out', async () => {
    const server = createFakeServer();
    server.apply(USER, [upsert(buy('p1'))]);
    const store = signedInStore();
    const inner = server.transportFor(USER);
    const transport: SyncTransport = {
      push: inner.push,
      async pull(since) {
        const page = await inner.pull(since);
        store.dispatch({ type: 'SIGN_OUT_CLEAR' });
        return page;
      },
    };

    await runSync(store, transport);

    expect(store.getState().account).toBeNull();
    expect(allIds(store.getState())).toEqual([]);
  });
});

describe('signInAndMerge', () => {
  it('keeps the server copy of a purchase both sides have and uploads the rest', async () => {
    const server = createFakeServer({ pageSize: 1 });
    const transport = server.transportFor(USER);
    server.apply(USER, [
      upsert(buy('p1', 10), 0),
      upsert(buy('p2', 20), 1),
      { kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 300 },
      { kind: ChangeKind.SetDefaultBudget, budget: 350 },
    ]);
    const store = createTestStore(
      emptyData({
        defaultBudget: 500,
        weeks: {
          [WEEK]: { startDate: WEEK, budget: 450, purchases: [buy('p2', 77), buy('p3', 30)] },
          [OTHER_WEEK]: { startDate: OTHER_WEEK, budget: 600, purchases: [] },
        },
      }),
    );

    await signInAndMerge({ store, transport, account: ACCOUNT });

    const state = store.getState();
    expect(state.account).toEqual(ACCOUNT);
    expect(state.sync.outbox).toEqual([]);
    expect(allIds(state).sort()).toEqual(['p1', 'p2', 'p3']);
    const device = flattenPurchases(state);
    expect(device.get('p2')?.amount).toBe(20);

    const live = server.livePurchases(USER);
    expect(live.map((p) => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(live.find((p) => p.id === 'p2')?.amount).toBe(20);
    expect(live.find((p) => p.id === 'p3')?.amount).toBe(30);
    for (const { position: _position, deleted: _deleted, ...purchase } of live) {
      expect(device.get(purchase.id)).toMatchObject(purchase);
    }

    // The server's week budget and default win; a week only the device has is uploaded.
    expect(state.weeks[WEEK].budget).toBe(300);
    expect(server.rows(USER).weekBudgets.get(WEEK)?.budget).toBe(300);
    expect(state.defaultBudget).toBe(350);
    expect(server.rows(USER).settings?.defaultBudget).toBe(350);
    expect(server.rows(USER).weekBudgets.get(OTHER_WEEK)?.budget).toBe(600);
    expect(state.weeks[OTHER_WEEK].budget).toBe(600);
  });

  it('drops a purchase deleted on the server instead of resurrecting it', async () => {
    const server = createFakeServer({ pageSize: 1 });
    server.apply(USER, [upsert(buy('p4', 40)), { kind: ChangeKind.DeletePurchase, id: 'p4' }]);
    const store = createTestStore(
      emptyData({ weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [buy('p4', 40), buy('p5')] } } }),
    );

    await signInAndMerge({ store, transport: server.transportFor(USER), account: ACCOUNT });

    expect(allIds(store.getState())).toEqual(['p5']);
    expect(server.livePurchases(USER).map((p) => p.id)).toEqual(['p5']);
    expect(server.rows(USER).purchases.get('p4')?.deleted).toBe(true);
  });

  it('uploads edits and deletes made to never-seen purchases while the first pull is in flight', async () => {
    const server = createFakeServer({ pageSize: 1 });
    server.apply(USER, [upsert(buy('s1')), upsert(buy('s2'))]);
    const store = createTestStore(
      emptyData({
        weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [buy('p1', 10), buy('p2', 20)] } },
      }),
    );
    const real = server.transportFor(USER);
    let pulls = 0;
    const transport: SyncTransport = {
      push: real.push,
      pull: async (since) => {
        if (pulls++ === 0) {
          store.dispatch({ type: 'EDIT_PURCHASE', weekStart: WEEK, purchase: { ...buy('p1', 99), name: 'edited' } });
          store.dispatch({ type: 'DELETE_PURCHASE', weekStart: WEEK, purchaseId: 'p2' });
        }
        return real.pull(since);
      },
    };

    await signInAndMerge({ store, transport, account: ACCOUNT });

    expect(pulls).toBeGreaterThan(1);
    expect(store.getState().sync.outbox).toEqual([]);
    const live = server.livePurchases(USER);
    expect(live.map((p) => p.id).sort()).toEqual(['p1', 's1', 's2']);
    expect(live.find((p) => p.id === 'p1')).toMatchObject({ amount: 99, name: 'edited' });
    expect(server.rows(USER).purchases.get('p2')?.deleted ?? true).toBe(true);
    expect(allIds(store.getState()).sort()).toEqual(['p1', 's1', 's2']);
  });

  it('uploads everything to an empty account', async () => {
    const server = createFakeServer();
    const purchases = Array.from({ length: 150 }, (_, index) => buy(`p${index}`, index + 1));
    const store = createTestStore(
      emptyData({
        defaultBudget: 400,
        weeks: {
          [WEEK]: { startDate: WEEK, budget: 450, purchases },
          [OTHER_WEEK]: { startDate: OTHER_WEEK, budget: 400, purchases: [] },
        },
        extraneous: [buy('x1', 900, '2026-10-01')],
      }),
    );
    const before = flattenPurchases(store.getState());

    await signInAndMerge({ store, transport: server.transportFor(USER), account: ACCOUNT });

    const state = store.getState();
    expect(state.sync.outbox).toEqual([]);
    expect(flattenPurchases(state)).toEqual(before);
    const live = server.livePurchases(USER);
    expect(live).toHaveLength(151);
    for (const purchase of live) expect(before.get(purchase.id)).toEqual(stripDeleted(purchase));

    // Only the explicitly changed week goes up; the default budget fills the empty settings row.
    expect(server.rows(USER).weekBudgets.get(WEEK)?.budget).toBe(450);
    expect(server.rows(USER).weekBudgets.has(OTHER_WEEK)).toBe(false);
    expect(server.rows(USER).settings?.defaultBudget).toBe(400);
  });

  it('uploads the default budget when the server has no settings', async () => {
    const server = createFakeServer();
    const store = createTestStore(emptyData({ defaultBudget: 275 }));

    await signInAndMerge({ store, transport: server.transportFor(USER), account: ACCOUNT });

    expect(server.rows(USER).settings?.defaultBudget).toBe(275);
    expect(store.getState().defaultBudget).toBe(275);
  });

  it("gives this device's unedited weeks the account's default budget", async () => {
    const server = createFakeServer();
    const first = createTestStore(
      emptyData({
        defaultBudget: 550,
        weeks: { [OTHER_WEEK]: { startDate: OTHER_WEEK, budget: 300, purchases: [] } },
      }),
    );
    await signInAndMerge({ store: first, transport: server.transportFor(USER), account: ACCOUNT });

    // A fresh install opened this week at the built-in default before signing in.
    const second = createTestStore(
      emptyData({ weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [] } } }),
      'second',
    );
    await signInAndMerge({ store: second, transport: server.transportFor(USER), account: ACCOUNT });

    const state = second.getState();
    expect(state.defaultBudget).toBe(550);
    expect(state.weeks[WEEK].budget).toBe(550);
    expect(state.weeks[OTHER_WEEK].budget).toBe(300);
    expect(server.rows(USER).settings?.defaultBudget).toBe(550);
    expect(server.rows(USER).weekBudgets.has(WEEK)).toBe(false);
  });

  it('keeps an explicitly edited local week when the account has a different default', async () => {
    const server = createFakeServer();
    const first = createTestStore(emptyData({ defaultBudget: 550 }));
    await signInAndMerge({ store: first, transport: server.transportFor(USER), account: ACCOUNT });

    const second = createTestStore(
      emptyData({ weeks: { [WEEK]: { startDate: WEEK, budget: 425, purchases: [] } } }),
      'second',
    );
    await signInAndMerge({ store: second, transport: server.transportFor(USER), account: ACCOUNT });

    expect(second.getState().weeks[WEEK].budget).toBe(425);
    expect(server.rows(USER).weekBudgets.get(WEEK)?.budget).toBe(425);
  });

  it('undoes the sign-in when the first pull fails, keeping local data', async () => {
    const server = createFakeServer();
    const store = createTestStore(
      emptyData({ weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [buy('p1')] } } }),
    );
    const transport: SyncTransport = {
      push: server.transportFor(USER).push,
      pull: async () => {
        throw new NetworkError('down');
      },
    };

    await expect(signInAndMerge({ store, transport, account: ACCOUNT })).rejects.toBeInstanceOf(NetworkError);

    const state = store.getState();
    expect(state.account).toBeNull();
    expect(state.sync.outbox).toEqual([]);
    expect(state.sync.notice).toBeNull();
    expect(state.weeks[WEEK].purchases).toEqual([buy('p1')]);
    expect(server.pushCount).toBe(0);
  });
});

describe('createSyncScheduler', () => {
  it('runs once more for any number of requests made during a run', async () => {
    let runs = 0;
    const scheduler = createSyncScheduler(async () => {
      runs++;
      await new Promise((resolve) => setTimeout(resolve, 5));
    });

    scheduler.request();
    scheduler.request();
    scheduler.request();
    scheduler.request();
    await scheduler.idle();

    expect(runs).toBe(2);
  });

  it('does not drop a request made just as the loop finishes', async () => {
    let runs = 0;
    const scheduler = createSyncScheduler(async () => {
      runs++;
      // Lands in the microtask gap after the loop's last rerun check, before it is marked finished.
      if (runs === 1) void Promise.resolve().then(() => undefined).then(() => scheduler.request());
    });

    scheduler.request();
    await scheduler.idle();

    expect(runs).toBe(2);
  });

  it('keeps running after a failed run', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let runs = 0;
    const scheduler = createSyncScheduler(async () => {
      runs++;
      if (runs === 1) throw new Error('boom');
    });

    scheduler.request();
    await scheduler.idle();
    scheduler.request();
    await scheduler.idle();

    expect(runs).toBe(2);
    warn.mockRestore();
  });
});
