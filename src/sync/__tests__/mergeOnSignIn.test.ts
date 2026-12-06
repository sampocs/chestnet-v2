import { Bucket } from '../../types';
import type { AppData, Purchase, Week } from '../../types';
import { mergeOnSignIn } from '../mergeOnSignIn';
import type { ServerHad } from '../mergeOnSignIn';
import { ChangeKind, EMPTY_SYNC } from '../types';

function buy(id: string, date: string, amount = 10): Purchase {
  return { id, name: id, amount, date };
}

function week(startDate: string, purchases: Purchase[], budget = 400): Week {
  return { startDate, budget, purchases };
}

function stateWith(overrides: Partial<Pick<AppData, 'weeks' | 'extraneous' | 'defaultBudget'>>): AppData {
  return { weeks: {}, defaultBudget: 400, extraneous: [], account: { userId: 'u', email: null }, sync: EMPTY_SYNC, ...overrides };
}

function serverHad(overrides: Partial<ServerHad>): ServerHad {
  return { purchaseIds: new Set(), weekStarts: new Set(), settings: false, ...overrides };
}

const WEEK = '2026-11-29';
const NEXT_WEEK = '2026-12-06';
const LAST_WEEK = '2026-11-22';

describe('mergeOnSignIn', () => {
  it('upserts every local purchase when the server has none, with its position', () => {
    const data = stateWith({
      weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-01')]) },
      extraneous: [buy('e', '2026-10-01')],
    });

    const changes = mergeOnSignIn({ local: data, current: data, serverHad: serverHad({ settings: true }) });

    expect(changes).toEqual([
      { kind: ChangeKind.UpsertPurchase, purchase: { ...buy('a', '2026-12-01'), bucket: Bucket.Everyday, position: 0 } },
      { kind: ChangeKind.UpsertPurchase, purchase: { ...buy('b', '2026-12-01'), bucket: Bucket.Everyday, position: 1 } },
      { kind: ChangeKind.UpsertPurchase, purchase: { ...buy('e', '2026-10-01'), bucket: Bucket.Extraneous, position: 0 } },
    ]);
  });

  it('skips purchases the server has seen, live or deleted', () => {
    const data = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('b', '2026-12-01')]) } });

    const changes = mergeOnSignIn({
      local: data,
      current: data,
      serverHad: serverHad({ purchaseIds: new Set(['a']), settings: true }),
    });

    expect(changes.map((change) => change.kind === ChangeKind.UpsertPurchase && change.purchase.id)).toEqual(['b']);
  });

  it('takes each uploaded purchase from the current state, and skips one no longer there', () => {
    const local = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('a', '2026-12-01'), buy('gone', '2026-12-01')]) } });
    const current = stateWith({ weeks: { [WEEK]: week(WEEK, [buy('s', '2026-12-01'), buy('a', '2026-12-01')]) } });

    const changes = mergeOnSignIn({
      local,
      current,
      serverHad: serverHad({ purchaseIds: new Set(['s']), settings: true }),
    });

    expect(changes).toEqual([
      { kind: ChangeKind.UpsertPurchase, purchase: { ...buy('a', '2026-12-01'), bucket: Bucket.Everyday, position: 1 } },
    ]);
  });

  it('sends week budgets that differ from the default and that the server does not have', () => {
    const data = stateWith({
      defaultBudget: 400,
      weeks: {
        [LAST_WEEK]: week(LAST_WEEK, [], 400),
        [WEEK]: week(WEEK, [], 250),
        [NEXT_WEEK]: week(NEXT_WEEK, [], 300),
      },
    });

    const changes = mergeOnSignIn({
      local: data,
      current: data,
      serverHad: serverHad({ weekStarts: new Set([NEXT_WEEK]), settings: true }),
    });

    expect(changes).toEqual([{ kind: ChangeKind.SetWeekBudget, weekStart: WEEK, budget: 250 }]);
  });

  it('sends the default budget only when the server has no settings', () => {
    const data = stateWith({ defaultBudget: 375 });

    expect(mergeOnSignIn({ local: data, current: data, serverHad: serverHad({ settings: false }) })).toEqual([
      { kind: ChangeKind.SetDefaultBudget, budget: 375 },
    ]);
    expect(mergeOnSignIn({ local: data, current: data, serverHad: serverHad({ settings: true }) })).toEqual([]);
  });
});
