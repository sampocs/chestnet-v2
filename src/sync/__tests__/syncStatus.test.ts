import { formatRelativeTime, pendingBadgeCount, syncStatusText, SYNCING_TEXT } from '../syncStatus';
import { ChangeKind, EMPTY_SYNC } from '../types';
import type { OutboxEntry, SyncState } from '../types';

const NOW = new Date('2026-12-05T12:00:00.000Z');

function ago(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString();
}

function entries(count: number): OutboxEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `e-${index}`,
    createdAt: NOW.toISOString(),
    change: { kind: ChangeKind.DeletePurchase, id: `p-${index}` },
  }));
}

function sync(overrides: Partial<SyncState>): SyncState {
  return { ...EMPTY_SYNC, ...overrides };
}

describe('formatRelativeTime', () => {
  it('reads "just now" under a minute', () => {
    expect(formatRelativeTime(ago(0), NOW)).toBe('just now');
    expect(formatRelativeTime(ago(59_000), NOW)).toBe('just now');
  });

  it('reads minutes under an hour', () => {
    expect(formatRelativeTime(ago(60_000), NOW)).toBe('1 min ago');
    expect(formatRelativeTime(ago(59 * 60_000 + 59_000), NOW)).toBe('59 min ago');
  });

  it('reads hours under a day', () => {
    expect(formatRelativeTime(ago(60 * 60_000), NOW)).toBe('1 h ago');
    expect(formatRelativeTime(ago(23 * 60 * 60_000), NOW)).toBe('23 h ago');
  });

  it('reads the date after a day', () => {
    const iso = ago(3 * 24 * 60 * 60_000);
    const expected = new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    expect(formatRelativeTime(iso, NOW)).toBe(expected);
  });

  it('treats a timestamp in the future as just now', () => {
    expect(formatRelativeTime(ago(-5 * 60_000), NOW)).toBe('just now');
  });
});

describe('syncStatusText', () => {
  it('is up to date with the relative time when nothing is pending', () => {
    expect(syncStatusText(sync({ lastSyncedAt: ago(5 * 60_000) }), NOW)).toBe('✓ Up to date · 5 min ago');
  });

  it('is syncing while changes are pending without an error', () => {
    expect(syncStatusText(sync({ outbox: entries(2), lastSyncedAt: ago(0) }), NOW)).toBe(SYNCING_TEXT);
  });

  it('is syncing before the first sync finished', () => {
    expect(syncStatusText(sync({}), NOW)).toBe(SYNCING_TEXT);
  });

  it('counts waiting changes once a run failed', () => {
    expect(syncStatusText(sync({ outbox: entries(3), lastError: 'offline' }), NOW)).toBe('3 changes waiting · offline');
  });

  it('says sync failed for a non-offline error', () => {
    expect(syncStatusText(sync({ outbox: entries(2), lastError: 'HTTP 500' }), NOW)).toBe('2 changes waiting · sync failed');
  });

  it('uses the singular for one waiting change', () => {
    expect(syncStatusText(sync({ outbox: entries(1), lastError: 'offline' }), NOW)).toBe('1 change waiting · offline');
  });

  it('is up to date when an error left nothing pending', () => {
    expect(syncStatusText(sync({ lastError: 'offline', lastSyncedAt: ago(0) }), NOW)).toBe('✓ Up to date · just now');
  });
});

describe('pendingBadgeCount', () => {
  it('is hidden with no error', () => {
    expect(pendingBadgeCount(sync({ outbox: entries(2) }))).toBeNull();
  });

  it('is hidden with an error but an empty outbox', () => {
    expect(pendingBadgeCount(sync({ lastError: 'offline' }))).toBeNull();
  });

  it('shows the outbox size with an error and pending changes', () => {
    expect(pendingBadgeCount(sync({ lastError: 'offline', outbox: entries(4) }))).toBe(4);
  });
});
