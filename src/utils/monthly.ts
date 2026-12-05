import { Bucket } from '../types';
import type { AppData, MonthGroup, MonthTotal, MonthlyAverage, Purchase } from '../types';
import { formatMonthLong, getMonthKey } from './dates';

// `today` is a YYYY-MM-DD string throughout, matching getTodayString().

function sumAmounts(purchases: Purchase[]): number {
  return purchases.reduce((sum, purchase) => sum + purchase.amount, 0);
}

function shiftMonthKey(monthKey: string, months: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const shifted = new Date(year, month - 1 + months, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

// Oldest first, ending with the month of `today`. Everyday purchases count in the month of
// their own date (not their week's start); purchases dated after `today` are left out.
export function monthlyTotals(data: AppData, monthCount: number, today: string): MonthTotal[] {
  const currentMonth = getMonthKey(today);
  const totals: MonthTotal[] = Array.from({ length: monthCount }, (_, index) => ({
    month: shiftMonthKey(currentMonth, index - (monthCount - 1)),
    everyday: 0,
    extraneous: 0,
    total: 0,
  }));
  const byMonth = new Map(totals.map((total) => [total.month, total]));

  const addPurchases = (purchases: Purchase[], bucket: Bucket) => {
    purchases.forEach((purchase) => {
      if (purchase.date > today) return;
      const total = byMonth.get(getMonthKey(purchase.date));
      if (!total) return;
      total[bucket] += purchase.amount;
      total.total += purchase.amount;
    });
  };
  addPurchases(Object.values(data.weeks).flatMap((week) => week.purchases), Bucket.Everyday);
  addPurchases(data.extraneous, Bucket.Extraneous);

  return totals;
}

// Averages completed months only: skips `currentMonth` and the leading months with no
// purchases in either bucket. Zeros if no month qualifies.
export function monthlyAverage(totals: MonthTotal[], currentMonth: string): MonthlyAverage {
  const completed = totals.filter((total) => total.month !== currentMonth);
  const firstActive = completed.findIndex((total) => total.everyday > 0 || total.extraneous > 0);
  if (firstActive === -1) return { everyday: 0, extraneous: 0, total: 0 };

  const counted = completed.slice(firstActive);
  const average = (pick: (total: MonthTotal) => number) =>
    counted.reduce((sum, total) => sum + pick(total), 0) / counted.length;
  return {
    everyday: average((total) => total.everyday),
    extraneous: average((total) => total.extraneous),
    total: average((total) => total.total),
  };
}

// Sum of purchases dated Jan 1 of today's year through today.
export function yearToDateTotal(purchases: Purchase[], today: string): number {
  const yearStart = `${today.slice(0, 4)}-01-01`;
  return sumAmounts(purchases.filter((purchase) => purchase.date >= yearStart && purchase.date <= today));
}

// Newest month first; purchases within a month newest first. Titles omit the year in `today`'s year.
export function groupByMonth(purchases: Purchase[], today: string): MonthGroup[] {
  const byMonth = new Map<string, Purchase[]>();
  purchases.forEach((purchase) => {
    const month = getMonthKey(purchase.date);
    byMonth.set(month, [...(byMonth.get(month) ?? []), purchase]);
  });

  return [...byMonth.entries()]
    .sort(([monthA], [monthB]) => monthB.localeCompare(monthA))
    .map(([month, monthPurchases]) => ({
      month,
      title: formatMonthLong(month, today),
      total: sumAmounts(monthPurchases),
      purchases: [...monthPurchases].sort((a, b) => b.date.localeCompare(a.date)),
    }));
}

// Every month from `today`'s back to the first with a purchase in either bucket, newest first.
// Empty when nothing has been logged (future-dated purchases don't count).
export function monthlyHistory(data: AppData, today: string): MonthTotal[] {
  const dates = [...Object.values(data.weeks).flatMap((week) => week.purchases), ...data.extraneous]
    .map((purchase) => purchase.date)
    .filter((date) => date <= today);
  if (dates.length === 0) return [];

  const [firstYear, firstMonth] = getMonthKey(dates.reduce((a, b) => (a < b ? a : b))).split('-').map(Number);
  const [currentYear, currentMonth] = getMonthKey(today).split('-').map(Number);
  const monthCount = (currentYear - firstYear) * 12 + (currentMonth - firstMonth) + 1;

  return monthlyTotals(data, monthCount, today).reverse();
}
