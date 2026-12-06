import { OFFLINE_ERROR } from './engine';
import type { SyncState } from './types';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const SYNCING_TEXT = 'Syncing…';

// "just now", "5 min ago", "3 h ago", then the date ("Dec 5").
export function formatRelativeTime(iso: string, now: Date): string {
  const then = new Date(iso);
  const elapsed = Math.max(now.getTime() - then.getTime(), 0);
  if (elapsed < MINUTE_MS) return 'just now';
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)} h ago`;
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// The account sheet's Sync row. Pending changes read as "Syncing…" until a run fails, then as waiting offline.
export function syncStatusText(sync: SyncState, now: Date): string {
  const pending = sync.outbox.length;
  if (pending > 0 && sync.lastError) {
    const noun = pending === 1 ? 'change' : 'changes';
    const reason = sync.lastError === OFFLINE_ERROR ? 'offline' : 'sync failed';
    return `${pending} ${noun} waiting · ${reason}`;
  }
  if (pending > 0 || !sync.lastSyncedAt) return SYNCING_TEXT;
  return `✓ Up to date · ${formatRelativeTime(sync.lastSyncedAt, now)}`;
}

// The header badge shows the outbox size only once syncing has failed and changes are still waiting.
export function pendingBadgeCount(sync: SyncState): number | null {
  const pending = sync.outbox.length;
  return sync.lastError && pending > 0 ? pending : null;
}
