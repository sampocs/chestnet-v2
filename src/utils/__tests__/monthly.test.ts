import type { AppData, MonthTotal, Purchase } from '../../types';
import { groupByMonth, monthlyAverage, monthlyHistory, monthlyTotals, yearToDateTotal } from '../monthly';
import { formatDateMedium, formatMonthLong, formatMonthShort, getMonthKey } from '../dates';
import { EMPTY_SYNC } from '../../sync/types';

const TODAY = '2026-12-05';

function buy(id: string, date: string, amount: number): Purchase {
  return { id, name: id, amount, date };
}

function month(monthKey: string, everyday: number, extraneous: number): MonthTotal {
  return { month: monthKey, everyday, extraneous, total: everyday + extraneous };
}

const EMPTY: AppData = { weeks: {}, defaultBudget: 400, extraneous: [], account: null, sync: EMPTY_SYNC };

describe('monthlyTotals', () => {
  it('splits a Nov 30 - Dec 6 week across both months by purchase date', () => {
    const data: AppData = {
      ...EMPTY,
      weeks: {
        '2026-11-29': {
          startDate: '2026-11-29',
          budget: 400,
          purchases: [buy('a', '2026-11-30', 10), buy('b', '2026-12-01', 20), buy('c', '2026-12-05', 40)],
        },
      },
    };

    const totals = monthlyTotals(data, 2, '2026-12-05');

    expect(totals).toEqual([
      { month: '2026-11', everyday: 10, extraneous: 0, total: 10 },
      { month: '2026-12', everyday: 60, extraneous: 0, total: 60 },
    ]);
  });

  it('is oldest first, crosses the year boundary, and sums both buckets', () => {
    const data: AppData = {
      ...EMPTY,
      weeks: { w: { startDate: '2026-01-04', budget: 1, purchases: [buy('a', '2026-01-05', 7)] } },
      extraneous: [buy('x', '2025-12-20', 300), buy('y', '2026-01-10', 5)],
    };

    const totals = monthlyTotals(data, 3, '2026-01-15');

    expect(totals).toEqual([
      { month: '2025-11', everyday: 0, extraneous: 0, total: 0 },
      { month: '2025-12', everyday: 0, extraneous: 300, total: 300 },
      { month: '2026-01', everyday: 7, extraneous: 5, total: 12 },
    ]);
  });

  it('leaves out future-dated purchases and purchases older than the window', () => {
    const data: AppData = {
      ...EMPTY,
      weeks: { w: { startDate: '2026-12-06', budget: 1, purchases: [buy('f', '2026-12-06', 99)] } },
      extraneous: [buy('future', '2026-12-31', 500), buy('old', '2026-01-01', 50), buy('now', '2026-12-05', 3)],
    };

    const totals = monthlyTotals(data, 2, '2026-12-05');

    expect(totals).toEqual([
      { month: '2026-11', everyday: 0, extraneous: 0, total: 0 },
      { month: '2026-12', everyday: 0, extraneous: 3, total: 3 },
    ]);
  });
});

describe('monthlyAverage', () => {
  it('skips the current month and leading empty months but keeps interior zero months', () => {
    const totals = [
      month('2026-08', 0, 0),
      month('2026-09', 100, 0),
      month('2026-10', 0, 0),
      month('2026-11', 300, 60),
      month('2026-12', 9999, 9999),
    ];

    const average = monthlyAverage(totals, '2026-12');

    expect(average).toEqual({ everyday: 400 / 3, extraneous: 20, total: 460 / 3 });
  });

  it('returns zeros when no completed month has purchases', () => {
    const totals = [month('2026-11', 0, 0), month('2026-12', 50, 50)];

    expect(monthlyAverage(totals, '2026-12')).toEqual({ everyday: 0, extraneous: 0, total: 0 });
  });
});

describe('yearToDateTotal', () => {
  it('counts Jan 1 through today only', () => {
    const purchases = [
      buy('lastYear', '2025-12-31', 1000),
      buy('jan1', '2026-01-01', 10),
      buy('today', '2026-12-05', 20),
      buy('tomorrow', '2026-12-06', 400),
    ];

    expect(yearToDateTotal(purchases, '2026-12-05')).toBe(30);
  });
});

describe('groupByMonth', () => {
  it('orders months and purchases newest first with month totals', () => {
    const purchases = [
      buy('nov-early', '2026-11-02', 100),
      buy('dec', '2026-12-01', 5),
      buy('nov-late', '2026-11-18', 40),
      buy('oct', '2026-10-30', 7),
    ];

    const groups = groupByMonth(purchases, TODAY);

    expect(groups.map((group) => group.month)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(groups[1]).toEqual({
      month: '2026-11',
      title: 'November',
      total: 140,
      purchases: [buy('nov-late', '2026-11-18', 40), buy('nov-early', '2026-11-02', 100)],
    });
  });

  it('adds the year to titles outside the current year', () => {
    const groups = groupByMonth([buy('old', '2025-11-02', 10), buy('new', '2026-11-02', 20)], TODAY);

    expect(groups.map((group) => group.title)).toEqual(['November', 'November 2025']);
  });

  it('returns no groups for no purchases', () => {
    expect(groupByMonth([], TODAY)).toEqual([]);
  });
});

describe('date formatters', () => {
  it('formats month keys and dates', () => {
    expect(getMonthKey('2026-12-05')).toBe('2026-12');
    expect(formatMonthShort('2026-07')).toBe('Jul');
    expect(formatMonthLong('2026-11', '2026-12-05')).toBe('November');
    expect(formatMonthLong('2025-11', '2026-12-05')).toBe('November 2025');
    expect(formatDateMedium('2026-12-05')).toBe('Sat, Dec 5');
  });
});

describe('monthlyHistory', () => {
  const weekWith = (startDate: string, purchases: Purchase[]) => ({ startDate, budget: 400, purchases });

  it('is empty when nothing has been logged', () => {
    expect(monthlyHistory(EMPTY, '2026-12-05')).toEqual([]);
  });

  it('runs newest first from this month back to the first purchase in either bucket, keeping gaps', () => {
    const data: AppData = {
      ...EMPTY,
      weeks: { '2026-12-06': weekWith('2026-12-06', [buy('a', '2026-12-02', 40)]) },
      extraneous: [buy('b', '2026-09-15', 300)],
    };

    expect(monthlyHistory(data, '2026-12-05')).toEqual([
      month('2026-12', 40, 0),
      month('2026-11', 0, 0),
      month('2026-10', 0, 0),
      month('2026-09', 0, 300),
    ]);
  });

  it('spans more than a year and ignores future-dated purchases', () => {
    const data: AppData = {
      ...EMPTY,
      extraneous: [buy('old', '2025-11-03', 50), buy('future', '2027-03-01', 999)],
    };

    const history = monthlyHistory(data, '2026-12-05');

    expect(history).toHaveLength(14);
    expect(history[0]).toEqual(month('2026-12', 0, 0));
    expect(history[13]).toEqual(month('2025-11', 0, 50));
  });
});
