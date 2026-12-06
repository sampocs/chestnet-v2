jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { Bucket } from '../../types';
import type { AppData, Purchase } from '../../types';
import { appReducer, createRecordingReducer } from '../AppContext';
import { ChangeKind, EMPTY_SYNC } from '../../sync/types';
import type { Change, OutboxEntry } from '../../sync/types';

function buy(id: string, date: string, amount = 10): Purchase {
  return { id, name: id, amount, date };
}

function entry(id: string, change: Change): OutboxEntry {
  return { id, createdAt: '2026-12-01T00:00:00.000Z', change };
}

function stateWith(overrides: Partial<AppData>): AppData {
  return { weeks: {}, defaultBudget: 400, extraneous: [], account: null, sync: EMPTY_SYNC, ...overrides };
}

const ACCOUNT = { userId: 'u1', email: 'a@b.c' };
const NOW = '2026-12-05T12:00:00.000Z';
const WEEK = '2026-11-29';

function makeReducer() {
  let counter = 0;
  return createRecordingReducer(
    () => `id-${++counter}`,
    () => NOW,
  );
}

describe('createRecordingReducer', () => {
  it('appends outbox entries with the given ids and timestamps when signed in', () => {
    const reducer = makeReducer();
    const state = stateWith({
      account: ACCOUNT,
      weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [] } },
    });

    const next = reducer(state, { type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('a', '2026-12-01') });
    const afterBudget = reducer(next, { type: 'SET_BUDGET', weekStart: WEEK, budget: 250 });

    expect(afterBudget.sync.outbox).toEqual([
      {
        id: 'id-1',
        createdAt: NOW,
        change: {
          kind: ChangeKind.UpsertPurchase,
          purchase: { ...buy('a', '2026-12-01'), bucket: Bucket.Everyday, position: 0 },
        },
      },
      { id: 'id-2', createdAt: NOW, change: { kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 250 } },
      { id: 'id-3', createdAt: NOW, change: { kind: ChangeKind.SetDefaultBudget, budget: 250 } },
    ]);
  });

  it('records extraneous actions', () => {
    const reducer = makeReducer();
    const state = stateWith({ account: ACCOUNT });

    const next = reducer(state, { type: 'ADD_EXTRANEOUS', purchase: buy('e', '2026-12-01') });

    expect(next.sync.outbox.map((e) => e.change)).toEqual([
      { kind: ChangeKind.UpsertPurchase, purchase: { ...buy('e', '2026-12-01'), bucket: Bucket.Extraneous, position: 0 } },
    ]);
  });

  it('appends nothing when signed out', () => {
    const reducer = makeReducer();
    const state = stateWith({ weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: [] } } });

    const next = reducer(state, { type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('a', '2026-12-01') });

    expect(next.weeks[WEEK].purchases).toEqual([buy('a', '2026-12-01')]);
    expect(next.sync.outbox).toEqual([]);
  });

  it('appends nothing for APPLY_PULL, LOAD_DATA or ENSURE_WEEK_EXISTS', () => {
    const reducer = makeReducer();
    const state = stateWith({ account: ACCOUNT });

    const pulled = reducer(state, {
      type: 'APPLY_PULL',
      page: {
        purchases: [{ ...buy('a', '2026-12-01'), bucket: Bucket.Everyday, position: 0, deleted: false }],
        weekBudgets: [],
        settings: null,
        position: 3,
        more: false,
      },
    });
    const loaded = reducer(state, { type: 'LOAD_DATA', payload: stateWith({ account: ACCOUNT, extraneous: [buy('x', '2026-01-01')] }) });
    const ensured = reducer(state, { type: 'ENSURE_WEEK_EXISTS', weekStart: WEEK });

    expect(pulled.weeks[WEEK].purchases).toEqual([buy('a', '2026-12-01')]);
    expect(pulled.sync.outbox).toEqual([]);
    expect(loaded.sync.outbox).toEqual([]);
    expect(ensured.sync.outbox).toEqual([]);
  });

  it('ENQUEUE appends entries for the given changes', () => {
    const reducer = makeReducer();
    const existing = entry('old', { kind: ChangeKind.DeletePurchase, id: 'z' });
    const state = stateWith({ account: ACCOUNT, sync: { ...EMPTY_SYNC, outbox: [existing] } });

    const next = reducer(state, { type: 'ENQUEUE', changes: [{ kind: ChangeKind.SetDefaultBudget, budget: 300 }] });

    expect(next.sync.outbox).toEqual([
      existing,
      { id: 'id-1', createdAt: NOW, change: { kind: ChangeKind.SetDefaultBudget, budget: 300 } },
    ]);
  });
});

describe('sync actions', () => {
  it('REMOVE_OUTBOX removes only the listed ids', () => {
    const keep = entry('keep', { kind: ChangeKind.DeletePurchase, id: 'a' });
    const state = stateWith({
      sync: {
        ...EMPTY_SYNC,
        outbox: [entry('drop1', { kind: ChangeKind.DeletePurchase, id: 'b' }), keep, entry('drop2', { kind: ChangeKind.DeletePurchase, id: 'c' })],
      },
    });

    const next = appReducer(state, { type: 'REMOVE_OUTBOX', ids: ['drop1', 'drop2', 'unknown'] });

    expect(next.sync.outbox).toEqual([keep]);
  });

  it('SET_SYNC_STATUS updates only the given fields', () => {
    const state = stateWith({ sync: { ...EMPTY_SYNC, lastError: 'offline', lastSyncedAt: 'earlier' } });

    const next = appReducer(state, { type: 'SET_SYNC_STATUS', lastSyncedAt: NOW });
    const cleared = appReducer(next, { type: 'SET_SYNC_STATUS', lastError: null, notice: null });

    expect(next.sync).toEqual({ ...EMPTY_SYNC, lastError: 'offline', lastSyncedAt: NOW });
    expect(cleared.sync).toEqual({ ...EMPTY_SYNC, lastError: null, lastSyncedAt: NOW });
  });

  it('SIGN_IN sets the account and resets sync', () => {
    const state = stateWith({
      extraneous: [buy('e', '2026-12-01')],
      sync: { ...EMPTY_SYNC, position: 9, notice: 'You were signed out. Sign in to sync again.' },
    });

    const next = appReducer(state, { type: 'SIGN_IN', account: ACCOUNT });

    expect(next.account).toEqual(ACCOUNT);
    expect(next.sync).toEqual(EMPTY_SYNC);
    expect(next.extraneous).toEqual([buy('e', '2026-12-01')]);
  });

  it('SIGN_OUT_CLEAR wipes everything back to defaults', () => {
    const state = stateWith({
      account: ACCOUNT,
      defaultBudget: 250,
      weeks: { [WEEK]: { startDate: WEEK, budget: 250, purchases: [buy('a', '2026-12-01')] } },
      extraneous: [buy('e', '2026-12-01')],
      sync: { ...EMPTY_SYNC, position: 9 },
    });

    const next = appReducer(state, { type: 'SIGN_OUT_CLEAR' });

    expect(next).toEqual({ weeks: {}, defaultBudget: 400, extraneous: [], account: null, sync: EMPTY_SYNC });
  });

  it('DROP_SESSION keeps local data, signs out, empties the outbox and sets a notice', () => {
    const weeks = { [WEEK]: { startDate: WEEK, budget: 250, purchases: [buy('a', '2026-12-01')] } };
    const extraneous = [buy('e', '2026-12-01')];
    const state = stateWith({
      account: ACCOUNT,
      weeks,
      extraneous,
      sync: { ...EMPTY_SYNC, outbox: [entry('x', { kind: ChangeKind.DeletePurchase, id: 'z' })] },
    });

    const next = appReducer(state, { type: 'DROP_SESSION' });

    expect(next.weeks).toEqual(weeks);
    expect(next.extraneous).toEqual(extraneous);
    expect(next.account).toBeNull();
    expect(next.sync.outbox).toEqual([]);
    expect(next.sync.notice).toBe('You were signed out. Sign in to sync again.');
  });
});
