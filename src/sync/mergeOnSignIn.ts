import type { AppData } from '../types';
import { flattenPurchases } from './recordChanges';
import { ChangeKind } from './types';
import type { Change } from './types';

// What the account's first full pull returned: every purchase id (live or deleted), the weeks with a budget row,
// and whether a settings row exists.
export interface ServerHad {
  purchaseIds: Set<string>;
  weekStarts: Set<string>;
  settings: boolean;
}

// Changes that upload this device's data to a freshly signed-in account, after its first full pull.
// The server wins: only purchases it has never seen go up, and budgets only fill gaps it lacks.
// `local` is the device's data from before sign-in (what to upload); `current` is the data after the pull.
export function mergeOnSignIn(args: { local: AppData; current: AppData; serverHad: ServerHad }): Change[] {
  const { local, current, serverHad } = args;

  // Records come from the current state so positions agree with whatever the pull inserted around them.
  // A purchase missing there was deleted while the pull ran, and that delete is already queued.
  const currentPurchases = flattenPurchases(current);
  const purchaseChanges: Change[] = [...flattenPurchases(local).keys()]
    .filter((id) => !serverHad.purchaseIds.has(id))
    .flatMap((id): Change[] => {
      const purchase = currentPurchases.get(id);
      return purchase ? [{ kind: ChangeKind.UpsertPurchase, purchase }] : [];
    });

  // A week still at the default budget was never explicitly edited, so it carries nothing worth sending.
  const weekChanges: Change[] = Object.values(local.weeks)
    .filter((week) => week.budget !== local.defaultBudget && !serverHad.weekStarts.has(week.startDate))
    .map((week) => ({ kind: ChangeKind.SetWeekBudget, weekStart: week.startDate, budget: week.budget }));

  const settingsChanges: Change[] = serverHad.settings
    ? []
    : [{ kind: ChangeKind.SetDefaultBudget, budget: local.defaultBudget }];

  return [...purchaseChanges, ...weekChanges, ...settingsChanges];
}

// Weeks this device created at its own default budget that the account has no budget for. They were never
// explicitly edited, so after sign-in they take the account's default instead of keeping this device's.
export function weeksOnLocalDefault(args: { local: AppData; current: AppData; serverHad: ServerHad }): string[] {
  const { local, current, serverHad } = args;
  if (current.defaultBudget === local.defaultBudget) return [];
  return Object.values(current.weeks)
    .filter((week) => week.budget === local.defaultBudget && !serverHad.weekStarts.has(week.startDate))
    .map((week) => week.startDate);
}
