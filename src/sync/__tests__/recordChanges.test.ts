jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { Bucket } from '../../types';
import type { AppData, Purchase, Week } from '../../types';
import { appReducer } from '../../context/AppContext';
import type { Action } from '../../context/AppContext';
import { recordChanges } from '../recordChanges';
import { ChangeKind, EMPTY_SYNC } from '../types';

function buy(id: string, date: string, amount = 10): Purchase {
  return { id, name: id, amount, date };
}

function week(startDate: string, purchases: Purchase[], budget = 400): Week {
  return { startDate, budget, purchases };
}

function stateWith(overrides: Partial<Pick<AppData, 'weeks' | 'extraneous' | 'defaultBudget'>>): AppData {
  return {
    weeks: {},
    defaultBudget: 400,
    extraneous: [],
    account: { userId: 'u', email: null },
    sync: EMPTY_SYNC,
    ...overrides,
  };
}

function run(prev: AppData, action: Action) {
  return recordChanges(prev, appReducer(prev, action), action);
}

// 2026-11-29 is a Sunday.
const WEEK = '2026-11-29';

describe('recordChanges', () => {
  it('ADD_PURCHASE emits one upsert with bucket everyday and its position in the day', () => {
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-02')]) } });

    const changes = run(prev, { type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('c', '2026-12-01', 7) });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'c', bucket: Bucket.Everyday, name: 'c', amount: 7, date: '2026-12-01', position: 1 },
      },
    ]);
  });

  it('EDIT_PURCHASE emits one upsert with the edited fields', () => {
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-01')]) } });

    const changes = run(prev, {
      type: 'EDIT_PURCHASE',
      weekStart: WEEK,
      purchase: { id: 'b', name: 'Coffee', amount: 5, date: '2026-12-01' },
    });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'b', bucket: Bucket.Everyday, name: 'Coffee', amount: 5, date: '2026-12-01', position: 1 },
      },
    ]);
  });

  it('DELETE_PURCHASE emits one delete and upserts siblings whose position shifted', () => {
    const prev = stateWith({
      weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-01'), buy('c', '2026-12-02')]) },
    });

    const changes = run(prev, { type: 'DELETE_PURCHASE', weekStart: WEEK, purchaseId: 'a' });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'b', bucket: Bucket.Everyday, name: 'b', amount: 10, date: '2026-12-01', position: 0 },
      },
      { kind: ChangeKind.DeletePurchase, id: 'a' },
    ]);
  });

  it('MOVE_TO_EXTRANEOUS emits exactly one upsert with bucket extraneous (no delete)', () => {
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('p1', '2026-12-02')]) } });
    const action: Action = {
      type: 'MOVE_TO_EXTRANEOUS',
      weekStart: WEEK,
      purchaseId: 'p1',
      purchase: buy('p1', '2026-12-02', 900),
    };

    const changes = run(prev, action);

    expect(changes.filter((c) => c.kind === ChangeKind.DeletePurchase)).toEqual([]);
    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'p1', bucket: Bucket.Extraneous, name: 'p1', amount: 900, date: '2026-12-02', position: 0 },
      },
    ]);
  });

  it('MOVE_TO_EVERYDAY emits exactly one upsert with bucket everyday', () => {
    const prev = stateWith({ extraneous: [buy('e1', '2026-12-02', 900)] });

    const changes = run(prev, { type: 'MOVE_TO_EVERYDAY', purchaseId: 'e1', purchase: buy('e1', '2026-12-02', 900) });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'e1', bucket: Bucket.Everyday, name: 'e1', amount: 900, date: '2026-12-02', position: 0 },
      },
    ]);
  });

  it('SET_PURCHASES reorder within a day upserts only purchases whose position changed', () => {
    const a = buy('a', '2026-12-01');
    const b = buy('b', '2026-12-01');
    const c = buy('c', '2026-12-01');
    const other = buy('x', '2026-12-02');
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [a, b, c, other]) } });

    const changes = run(prev, { type: 'SET_PURCHASES', weekStart: WEEK, purchases: [b, a, c, other] });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'b', bucket: Bucket.Everyday, name: 'b', amount: 10, date: '2026-12-01', position: 0 },
      },
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'a', bucket: Bucket.Everyday, name: 'a', amount: 10, date: '2026-12-01', position: 1 },
      },
    ]);
  });

  it('MOVE_PURCHASE to another day upserts the moved purchase with its new date and position', () => {
    const prev = stateWith({
      weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-02'), buy('c', '2026-12-02')]) },
    });

    const changes = run(prev, { type: 'MOVE_PURCHASE', weekStart: WEEK, purchaseId: 'a', date: '2026-12-02' });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'a', bucket: Bucket.Everyday, name: 'a', amount: 10, date: '2026-12-02', position: 2 },
      },
    ]);
  });

  it('RESTORE_PURCHASE re-emits the full record as an upsert', () => {
    const restored = buy('a', '2026-12-01', 42);
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('b', '2026-12-02')]) } });

    const changes = run(prev, { type: 'RESTORE_PURCHASE', weekStart: WEEK, purchase: restored, index: 0 });

    expect(changes).toEqual([
      {
        kind: ChangeKind.UpsertPurchase,
        purchase: { id: 'a', bucket: Bucket.Everyday, name: 'a', amount: 42, date: '2026-12-01', position: 0 },
      },
    ]);
  });

  it('SET_BUDGET emits set_week_budget and set_default_budget', () => {
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, []) } });

    const changes = run(prev, { type: 'SET_BUDGET', weekStart: WEEK, budget: 250 });

    expect(changes).toEqual([
      { kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 250 },
      { kind: ChangeKind.SetDefaultBudget, budget: 250 },
    ]);
  });

  it('SET_BUDGET on a missing week emits nothing because the reducer changed nothing', () => {
    const prev = stateWith({});

    expect(run(prev, { type: 'SET_BUDGET', weekStart: WEEK, budget: 250 })).toEqual([]);
  });

  it('ENSURE_WEEK_EXISTS emits nothing', () => {
    const prev = stateWith({});

    expect(run(prev, { type: 'ENSURE_WEEK_EXISTS', weekStart: WEEK })).toEqual([]);
  });

  it('an unchanged state emits nothing', () => {
    const prev = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) } });

    expect(recordChanges(prev, prev, { type: 'SET_PURCHASES', weekStart: WEEK, purchases: prev.weeks[WEEK].purchases })).toEqual([]);
  });
});
