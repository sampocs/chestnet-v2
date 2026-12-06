import type { Bucket } from '../types';

export enum ChangeKind {
  UpsertPurchase = 'upsert_purchase',
  DeletePurchase = 'delete_purchase',
  SetWeekBudget = 'set_week_budget',
  SetDefaultBudget = 'set_default_budget',
}

// A purchase as the server stores it: which container it lives in and its index within its date there.
export interface SyncedPurchase {
  id: string;
  bucket: Bucket;
  name: string;
  amount: number;
  date: string;
  position: number;
}

export type Change =
  | { kind: ChangeKind.UpsertPurchase; purchase: SyncedPurchase }
  | { kind: ChangeKind.DeletePurchase; id: string }
  | { kind: ChangeKind.SetWeekBudget; weekStart: string; budget: number }
  | { kind: ChangeKind.SetDefaultBudget; budget: number };

export interface OutboxEntry {
  id: string;
  createdAt: string;
  change: Change;
}

export interface Account {
  userId: string;
  email: string | null;
}

export interface SyncState {
  outbox: OutboxEntry[];
  position: number;
  lastError: string | null;
  lastSyncedAt: string | null;
  notice: string | null;
}

export const EMPTY_SYNC: SyncState = { outbox: [], position: 0, lastError: null, lastSyncedAt: null, notice: null };

export interface PulledPurchase extends SyncedPurchase {
  deleted: boolean;
}

export interface PullPage {
  purchases: PulledPurchase[];
  weekBudgets: { weekStart: string; budget: number }[];
  settings: { defaultBudget: number } | null;
  position: number;
  more: boolean;
}

export interface PushResult {
  id: string;
  status: 'applied' | 'rejected';
  reason?: string;
}

export const PUSH_BATCH = 100;
