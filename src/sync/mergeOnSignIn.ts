import type { AppData } from '../types';
import { flattenPurchases } from './recordChanges';
import { ChangeKind } from './types';
import type { Change } from './types';

// Changes that upload this device's data to a freshly signed-in account. Purchases always go up (ids are
// unique, so they merge with whatever the server has); budgets only fill gaps so they never clobber the server.
export function mergeOnSignIn(data: AppData, serverHad: { weekStarts: Set<string>; settings: boolean }): Change[] {
  const purchaseChanges: Change[] = [...flattenPurchases(data).values()].map((purchase) => ({
    kind: ChangeKind.UpsertPurchase,
    purchase,
  }));

  // A week still at the default budget was never explicitly edited, so it carries nothing worth sending.
  const weekChanges: Change[] = Object.values(data.weeks)
    .filter((week) => week.budget !== data.defaultBudget && !serverHad.weekStarts.has(week.startDate))
    .map((week) => ({ kind: ChangeKind.SetWeekBudget, weekStart: week.startDate, budget: week.budget }));

  const settingsChanges: Change[] = serverHad.settings
    ? []
    : [{ kind: ChangeKind.SetDefaultBudget, budget: data.defaultBudget }];

  return [...purchaseChanges, ...weekChanges, ...settingsChanges];
}
