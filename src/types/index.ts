import type { Account, SyncState } from '../sync/types';

export interface Purchase {
  id: string;
  name: string;
  amount: number;
  date: string; // YYYY-MM-DD
}

export interface Week {
  startDate: string; // Sunday YYYY-MM-DD
  budget: number;
  purchases: Purchase[];
}

export interface AppData {
  weeks: Record<string, Week>;
  defaultBudget: number;
  extraneous: Purchase[]; // large/irregular purchases, outside the weekly budget
  account: Account | null; // null when signed out; the app works fully offline without one
  sync: SyncState;
}

export enum Bucket {
  Everyday = 'everyday',
  Extraneous = 'extraneous',
}

export interface MonthTotal {
  month: string; // YYYY-MM
  everyday: number;
  extraneous: number;
  total: number;
}

export interface MonthlyAverage {
  everyday: number;
  extraneous: number;
  total: number;
}

export interface MonthGroup {
  month: string; // YYYY-MM
  title: string; // e.g. "November", or "November 2025" outside the current year
  total: number;
  purchases: Purchase[]; // newest first
}

export interface WeekSummary {
  startDate: string;
  endDate: string;
  totalSpent: number;
  budget: number;
  isOverBudget: boolean;
}
