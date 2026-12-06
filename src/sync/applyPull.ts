import { Bucket } from '../types';
import type { AppData, Purchase, Week } from '../types';
import { getWeekStart, parseDate } from '../utils/dates';
import { ChangeKind } from './types';
import type { PullPage, PulledPurchase } from './types';

interface PendingKeys {
  ids: Set<string>;
  weeks: Set<string>;
  defaultBudget: boolean;
}

// Folds one page of server records into local data. Records with an unpushed local change are skipped:
// the local edit wins until it has been pushed, and the server echoes the merged result back on a later pull.
export function applyPull(data: AppData, page: PullPage): AppData {
  const pending = pendingKeys(data);

  // Settings go first so a week created by a pulled purchase below uses the server's default budget.
  const defaultBudget =
    page.settings && !pending.defaultBudget ? page.settings.defaultBudget : data.defaultBudget;

  const withPurchases = page.purchases
    .filter((purchase) => !pending.ids.has(purchase.id))
    .reduce(applyPurchase, { ...data, defaultBudget });

  const weeks = { ...withPurchases.weeks };
  for (const { weekStart, budget } of page.weekBudgets) {
    if (pending.weeks.has(weekStart)) continue;
    weeks[weekStart] = { ...(weeks[weekStart] ?? emptyWeek(weekStart, budget)), budget };
  }

  return {
    ...withPurchases,
    weeks,
    sync: { ...withPurchases.sync, position: page.position },
  };
}

function pendingKeys(data: AppData): PendingKeys {
  const pending: PendingKeys = { ids: new Set(), weeks: new Set(), defaultBudget: false };
  for (const { change } of data.sync.outbox) {
    if (change.kind === ChangeKind.UpsertPurchase) pending.ids.add(change.purchase.id);
    if (change.kind === ChangeKind.DeletePurchase) pending.ids.add(change.id);
    if (change.kind === ChangeKind.SetWeekBudget) pending.weeks.add(change.weekStart);
    if (change.kind === ChangeKind.SetDefaultBudget) pending.defaultBudget = true;
  }
  return pending;
}

// Removes the purchase from every container, then (unless deleted) re-inserts it where the server places it.
function applyPurchase(data: AppData, pulled: PulledPurchase): AppData {
  const without = removeEverywhere(data, pulled.id);
  if (pulled.deleted) return without;

  const purchase: Purchase = { id: pulled.id, name: pulled.name, amount: pulled.amount, date: pulled.date };
  if (pulled.bucket === Bucket.Extraneous) {
    return { ...without, extraneous: insertAtPosition(without.extraneous, purchase, pulled.position) };
  }

  const weekStart = getWeekStart(parseDate(pulled.date));
  const week = without.weeks[weekStart] ?? emptyWeek(weekStart, without.defaultBudget);
  return {
    ...without,
    weeks: {
      ...without.weeks,
      [weekStart]: { ...week, purchases: insertAtPosition(week.purchases, purchase, pulled.position) },
    },
  };
}

function removeEverywhere(data: AppData, id: string): AppData {
  const weeks: Record<string, Week> = {};
  for (const [weekStart, week] of Object.entries(data.weeks)) {
    weeks[weekStart] = week.purchases.some((p) => p.id === id)
      ? { ...week, purchases: week.purchases.filter((p) => p.id !== id) }
      : week;
  }
  return { ...data, weeks, extraneous: data.extraneous.filter((p) => p.id !== id) };
}

// Inserts before the same-date purchase currently at `position` (its index among that date), or at the end.
// Using ">=" rather than ">" lets a pulled reorder move a purchase ahead of a sibling that already holds its slot.
function insertAtPosition(purchases: Purchase[], purchase: Purchase, position: number): Purchase[] {
  let sameDateIndex = 0;
  const insertAt = purchases.findIndex((existing) => {
    if (existing.date !== purchase.date) return false;
    return sameDateIndex++ >= position;
  });
  if (insertAt === -1) return [...purchases, purchase];
  return [...purchases.slice(0, insertAt), purchase, ...purchases.slice(insertAt)];
}

function emptyWeek(startDate: string, budget: number): Week {
  return { startDate, budget, purchases: [] };
}
