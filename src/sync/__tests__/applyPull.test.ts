import { Bucket } from '../../types';
import type { AppData, Purchase, Week } from '../../types';
import { applyPull } from '../applyPull';
import { flattenPurchases } from '../recordChanges';
import { ChangeKind, EMPTY_SYNC } from '../types';
import type { Change, OutboxEntry, PullPage, PulledPurchase } from '../types';

function buy(id: string, date: string, amount = 10): Purchase {
  return { id, name: id, amount, date };
}

function week(startDate: string, purchases: Purchase[], budget = 400): Week {
  return { startDate, budget, purchases };
}

function stateWith(overrides: Partial<Pick<AppData, 'weeks' | 'extraneous' | 'defaultBudget'>>, outbox: Change[] = []): AppData {
  const entries: OutboxEntry[] = outbox.map((change, index) => ({ id: `o${index}`, createdAt: '2026-12-05T00:00:00Z', change }));
  return {
    weeks: {},
    defaultBudget: 400,
    extraneous: [],
    account: { userId: 'u', email: null },
    sync: { ...EMPTY_SYNC, outbox: entries },
    ...overrides,
  };
}

function pulled(id: string, date: string, overrides: Partial<PulledPurchase> = {}): PulledPurchase {
  return { id, bucket: Bucket.Everyday, name: id, amount: 10, date, position: 0, deleted: false, ...overrides };
}

function page(overrides: Partial<PullPage>): PullPage {
  return { purchases: [], weekBudgets: [], settings: null, position: 7, more: false, ...overrides };
}

// 2026-11-29 and 2026-12-06 are Sundays.
const WEEK = '2026-11-29';
const NEXT_WEEK = '2026-12-06';

describe('applyPull', () => {
  it('puts a new everyday purchase in its week, creating a missing week with defaultBudget', () => {
    const data = stateWith({ defaultBudget: 321 });

    const result = applyPull(data, page({ purchases: [pulled('a', '2026-12-02', { amount: 55 })] }));

    expect(result.weeks[WEEK]).toEqual(week(WEEK, [buy('a', '2026-12-02', 55)], 321));
  });

  it('puts a new extraneous purchase in extraneous', () => {
    const data = stateWith({});

    const result = applyPull(data, page({ purchases: [pulled('e', '2026-12-02', { bucket: Bucket.Extraneous })] }));

    expect(result.extraneous).toEqual([buy('e', '2026-12-02')]);
    expect(result.weeks).toEqual({});
  });

  it('moves an existing id that changed bucket and leaves no copy behind', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-02')]) } });

    const result = applyPull(data, page({ purchases: [pulled('a', '2026-12-01', { bucket: Bucket.Extraneous })] }));

    expect(flattenPurchases(result).size).toBe(2);
    expect(result.weeks[WEEK].purchases).toEqual([buy('b', '2026-12-02')]);
    expect(result.extraneous).toEqual([buy('a', '2026-12-01')]);
  });

  it('moves an existing id that changed date into the right week', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) } });

    const result = applyPull(data, page({ purchases: [pulled('a', '2026-12-08')] }));

    expect(flattenPurchases(result).size).toBe(1);
    expect(result.weeks[WEEK].purchases).toEqual([]);
    expect(result.weeks[NEXT_WEEK].purchases).toEqual([buy('a', '2026-12-08')]);
  });

  it('removes a deleted purchase wherever it is', () => {
    const data = stateWith({
      weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) },
      extraneous: [buy('e', '2026-10-01')],
    });

    const result = applyPull(
      data,
      page({
        purchases: [
          pulled('a', '2026-12-01', { deleted: true }),
          pulled('e', '2026-10-01', { bucket: Bucket.Extraneous, deleted: true }),
        ],
      }),
    );

    expect(flattenPurchases(result).size).toBe(0);
  });

  it('treats an unknown deleted id as a no-op', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) } });

    const result = applyPull(data, page({ purchases: [pulled('zzz', '2026-12-01', { deleted: true })] }));

    expect(result.weeks).toEqual(data.weeks);
    expect(result.extraneous).toEqual([]);
  });

  it('orders purchases sharing a date by position', () => {
    const data = stateWith({});

    const result = applyPull(
      data,
      page({
        purchases: [
          pulled('c', '2026-12-01', { position: 2 }),
          pulled('a', '2026-12-01', { position: 0 }),
          pulled('b', '2026-12-01', { position: 1 }),
        ],
      }),
    );

    expect(result.weeks[WEEK].purchases.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('applies a reorder of existing purchases', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-01')]) } });

    const result = applyPull(
      data,
      page({ purchases: [pulled('a', '2026-12-01', { position: 1 }), pulled('b', '2026-12-01', { position: 0 })] }),
    );

    expect(result.weeks[WEEK].purchases.map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('skips a purchase whose id has a pending upsert or delete', () => {
    const local = buy('a', '2026-12-01', 1);
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [local]) } }, [
      { kind: ChangeKind.UpsertPurchase, purchase: { ...local, bucket: Bucket.Everyday, position: 0 } },
      { kind: ChangeKind.DeletePurchase, id: 'gone' },
    ]);

    const result = applyPull(
      data,
      page({ purchases: [pulled('a', '2026-12-01', { amount: 999 }), pulled('gone', '2026-12-02')] }),
    );

    expect(result.weeks[WEEK].purchases).toEqual([local]);
  });

  it('sets week budgets, creating an empty week when needed', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) } });

    const result = applyPull(
      data,
      page({ weekBudgets: [{ weekStart: WEEK, budget: 111 }, { weekStart: NEXT_WEEK, budget: 222 }] }),
    );

    expect(result.weeks[WEEK]).toEqual(week(WEEK, [buy('a', '2026-12-01')], 111));
    expect(result.weeks[NEXT_WEEK]).toEqual(week(NEXT_WEEK, [], 222));
  });

  it('skips a week budget with a pending set_week_budget for that week', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [], 300) } }, [
      { kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 300 },
    ]);

    const result = applyPull(data, page({ weekBudgets: [{ weekStart: WEEK, budget: 111 }] }));

    expect(result.weeks[WEEK].budget).toBe(300);
  });

  it('sets defaultBudget from settings', () => {
    const result = applyPull(stateWith({}), page({ settings: { defaultBudget: 555 } }));

    expect(result.defaultBudget).toBe(555);
  });

  it('skips settings with a pending set_default_budget', () => {
    const data = stateWith({ defaultBudget: 300 }, [{ kind: ChangeKind.SetDefaultBudget, budget: 300 }]);

    const result = applyPull(data, page({ settings: { defaultBudget: 555 } }));

    expect(result.defaultBudget).toBe(300);
  });

  it('creates a week for a pulled purchase using the page settings default budget', () => {
    const result = applyPull(
      stateWith({ defaultBudget: 300 }),
      page({ settings: { defaultBudget: 555 }, purchases: [pulled('a', '2026-12-02')] }),
    );

    expect(result.weeks[WEEK].budget).toBe(555);
  });

  it('creates a week using the local default budget when set_default_budget is pending', () => {
    const data = stateWith({ defaultBudget: 300 }, [{ kind: ChangeKind.SetDefaultBudget, budget: 300 }]);

    const result = applyPull(data, page({ settings: { defaultBudget: 555 }, purchases: [pulled('a', '2026-12-02')] }));

    expect(result.weeks[WEEK].budget).toBe(300);
  });

  it('sets sync.position to the page position and does not mutate the input', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01')]) } });
    const snapshot = JSON.parse(JSON.stringify(data));

    const result = applyPull(data, page({ position: 42, purchases: [pulled('a', '2026-12-08')] }));

    expect(result.sync.position).toBe(42);
    expect(data).toEqual(snapshot);
  });
});
