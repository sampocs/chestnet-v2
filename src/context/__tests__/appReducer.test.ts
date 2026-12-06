jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import type { AppData, Purchase } from '../../types';
import { appReducer } from '../AppContext';
import { EMPTY_SYNC } from '../../sync/types';

function buy(id: string, date: string, amount = 10): Purchase {
  return { id, name: id, amount, date };
}

function stateWith(overrides: Partial<AppData>): AppData {
  return { weeks: {}, defaultBudget: 400, extraneous: [], account: null, sync: EMPTY_SYNC, ...overrides };
}

// 2026-12-05 is a Saturday; its week starts Sunday 2026-11-29.
describe('MOVE_TO_EXTRANEOUS', () => {
  it('removes the purchase from its week and appends the edited version to extraneous', () => {
    const original = buy('p1', '2026-12-02', 10);
    const edited = { ...original, amount: 99, date: '2026-12-04' };
    const state = stateWith({
      weeks: { '2026-11-29': { startDate: '2026-11-29', budget: 250, purchases: [buy('p0', '2026-11-30'), original] } },
      extraneous: [buy('e0', '2026-10-01')],
    });

    const next = appReducer(state, {
      type: 'MOVE_TO_EXTRANEOUS',
      weekStart: '2026-11-29',
      purchaseId: 'p1',
      purchase: edited,
    });

    expect(next.weeks['2026-11-29'].purchases.map((p) => p.id)).toEqual(['p0']);
    expect(next.weeks['2026-11-29'].budget).toBe(250);
    expect(next.extraneous).toEqual([buy('e0', '2026-10-01'), edited]);
  });

  it('does nothing when the purchase is not in that week', () => {
    const state = stateWith({
      weeks: { '2026-11-29': { startDate: '2026-11-29', budget: 250, purchases: [buy('p0', '2026-11-30')] } },
    });

    const next = appReducer(state, {
      type: 'MOVE_TO_EXTRANEOUS',
      weekStart: '2026-11-29',
      purchaseId: 'missing',
      purchase: buy('missing', '2026-11-30'),
    });

    expect(next).toBe(state);
  });
});

describe('MOVE_TO_EVERYDAY', () => {
  it('creates a missing week with defaultBudget and puts the purchase in it', () => {
    const moved = buy('e1', '2026-12-02', 480);
    const state = stateWith({ defaultBudget: 321, extraneous: [buy('e0', '2026-10-01'), buy('e1', '2026-11-01', 480)] });

    const next = appReducer(state, { type: 'MOVE_TO_EVERYDAY', purchaseId: 'e1', purchase: moved });

    expect(next.weeks['2026-11-29']).toEqual({ startDate: '2026-11-29', budget: 321, purchases: [moved] });
    expect(next.extraneous.map((p) => p.id)).toEqual(['e0']);
  });

  it('appends to an existing week without changing its budget', () => {
    const moved = buy('e1', '2026-12-05');
    const state = stateWith({
      defaultBudget: 400,
      weeks: { '2026-11-29': { startDate: '2026-11-29', budget: 123, purchases: [buy('p0', '2026-11-30')] } },
      extraneous: [buy('e1', '2026-09-01')],
    });

    const next = appReducer(state, { type: 'MOVE_TO_EVERYDAY', purchaseId: 'e1', purchase: moved });

    expect(next.weeks['2026-11-29'].budget).toBe(123);
    expect(next.weeks['2026-11-29'].purchases).toEqual([buy('p0', '2026-11-30'), moved]);
    expect(next.extraneous).toEqual([]);
  });

  it('does nothing when the purchase is not in extraneous', () => {
    const state = stateWith({});

    const next = appReducer(state, { type: 'MOVE_TO_EVERYDAY', purchaseId: 'nope', purchase: buy('nope', '2026-12-05') });

    expect(next).toBe(state);
  });
});

describe('extraneous CRUD', () => {
  it('adds, edits and deletes', () => {
    const first = buy('a', '2026-12-01', 5);
    const second = buy('b', '2026-12-02', 6);

    let state = appReducer(stateWith({}), { type: 'ADD_EXTRANEOUS', purchase: first });
    state = appReducer(state, { type: 'ADD_EXTRANEOUS', purchase: second });
    expect(state.extraneous).toEqual([first, second]);

    state = appReducer(state, { type: 'EDIT_EXTRANEOUS', purchase: { ...first, amount: 77 } });
    expect(state.extraneous).toEqual([{ ...first, amount: 77 }, second]);

    state = appReducer(state, { type: 'DELETE_EXTRANEOUS', purchaseId: 'a' });
    expect(state.extraneous).toEqual([second]);
  });
});

describe('RESTORE_EXTRANEOUS', () => {
  const items = [buy('a', '2026-12-01'), buy('b', '2026-12-02')];

  it('reinserts at the given index', () => {
    const next = appReducer(stateWith({ extraneous: items }), {
      type: 'RESTORE_EXTRANEOUS',
      purchase: buy('c', '2026-12-03'),
      index: 1,
    });

    expect(next.extraneous.map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });

  it('clamps an index past the end and below zero', () => {
    const high = appReducer(stateWith({ extraneous: items }), {
      type: 'RESTORE_EXTRANEOUS',
      purchase: buy('c', '2026-12-03'),
      index: 50,
    });
    const low = appReducer(stateWith({ extraneous: items }), {
      type: 'RESTORE_EXTRANEOUS',
      purchase: buy('c', '2026-12-03'),
      index: -4,
    });

    expect(high.extraneous.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(low.extraneous.map((p) => p.id)).toEqual(['c', 'a', 'b']);
  });

  it('ignores a purchase that is already present', () => {
    const state = stateWith({ extraneous: items });

    expect(appReducer(state, { type: 'RESTORE_EXTRANEOUS', purchase: items[0], index: 0 })).toBe(state);
  });
});
