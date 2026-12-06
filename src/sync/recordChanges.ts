import { Bucket } from '../types';
import type { AppData, Purchase } from '../types';
import type { Action } from '../context/AppContext';
import { ChangeKind } from './types';
import type { Change, SyncedPurchase } from './types';

// Every purchase keyed by id, tagged with its container and its index among same-date purchases there.
export function flattenPurchases(data: AppData): Map<string, SyncedPurchase> {
  const flat = new Map<string, SyncedPurchase>();
  const addContainer = (purchases: Purchase[], bucket: Bucket) => {
    const seenPerDate = new Map<string, number>();
    for (const purchase of purchases) {
      const position = seenPerDate.get(purchase.date) ?? 0;
      seenPerDate.set(purchase.date, position + 1);
      flat.set(purchase.id, {
        id: purchase.id,
        bucket,
        name: purchase.name,
        amount: purchase.amount,
        date: purchase.date,
        position,
      });
    }
  };
  for (const week of Object.values(data.weeks)) addContainer(week.purchases, Bucket.Everyday);
  addContainer(data.extraneous, Bucket.Extraneous);
  return flat;
}

// Diffs the purchases before and after a reducer step into whole-record changes for the outbox.
export function recordChanges(prev: AppData, next: AppData, action: Action): Change[] {
  // The reducer returns the same object when an action is a no-op (e.g. SET_BUDGET on a missing week).
  if (prev === next) return [];

  const before = flattenPurchases(prev);
  const after = flattenPurchases(next);
  const purchaseChanges: Change[] = [];
  for (const [id, record] of after) {
    const old = before.get(id);
    if (old && sameRecord(old, record)) continue;
    purchaseChanges.push({ kind: ChangeKind.UpsertPurchase, purchase: record });
  }
  for (const id of before.keys()) {
    if (!after.has(id)) purchaseChanges.push({ kind: ChangeKind.DeletePurchase, id });
  }

  // Budgets sync only on an explicit edit: a week created locally with the default must not overwrite another device's budget.
  if (action.type !== 'SET_BUDGET') return purchaseChanges;
  return [
    ...purchaseChanges,
    { kind: ChangeKind.SetWeekBudget, weekStart: action.weekStart, budget: action.budget },
    { kind: ChangeKind.SetDefaultBudget, budget: action.budget },
  ];
}

function sameRecord(a: SyncedPurchase, b: SyncedPurchase): boolean {
  return (
    a.bucket === b.bucket &&
    a.name === b.name &&
    a.amount === b.amount &&
    a.date === b.date &&
    a.position === b.position
  );
}
