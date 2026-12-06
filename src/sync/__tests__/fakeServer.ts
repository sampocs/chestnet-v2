import { Bucket } from '../../types';
import { NetworkError, UnauthorizedError } from '../engine';
import type { SyncTransport } from '../engine';
import { ChangeKind, PUSH_BATCH } from '../types';
import type { Change, OutboxEntry, PullPage, PulledPurchase, PushResult } from '../types';

// An in-memory stand-in for the sync server with the wire semantics from the global constraints:
// a per-user, increasing change_seq; push idempotent per entry id; upserts keyed by id / weekStart; pull merged across tables by seq.

export const SERVER_PAGE_SIZE = 500;

interface Seq {
  seq: number;
}

export interface ServerRows {
  lastSeq: number;
  // Entry ids already handled; a replayed entry is a no-op, as on the real server.
  appliedEntries: Set<string>;
  purchases: Map<string, PulledPurchase & Seq>;
  weekBudgets: Map<string, { weekStart: string; budget: number } & Seq>;
  settings: ({ defaultBudget: number } & Seq) | null;
}

export interface FakeServer {
  transportFor(userId: string): SyncTransport;
  rows(userId: string): ServerRows;
  livePurchases(userId: string): PulledPurchase[];
  // Applies changes directly, bypassing the transport (for seeding).
  apply(userId: string, changes: Change[]): void;
  // The next push throws NetworkError before applying anything.
  failNextPush(): void;
  // The next push applies its entries, then throws NetworkError, as if the response was lost.
  failAfterApply(): void;
  // While set, every call throws UnauthorizedError.
  setUnauthorized(value: boolean): void;
  pullCount: number;
  pushCount: number;
}

export function createFakeServer(options: { pageSize?: number } = {}): FakeServer {
  const pageSize = options.pageSize ?? SERVER_PAGE_SIZE;
  const users = new Map<string, ServerRows>();
  let failBefore = false;
  let failAfter = false;
  let unauthorized = false;

  const rowsFor = (userId: string): ServerRows => {
    const existing = users.get(userId);
    if (existing) return existing;
    const created: ServerRows = { lastSeq: 0, appliedEntries: new Set(), purchases: new Map(), weekBudgets: new Map(), settings: null };
    users.set(userId, created);
    return created;
  };

  const server: FakeServer = {
    pullCount: 0,
    pushCount: 0,

    transportFor(userId) {
      return {
        async push(entries: OutboxEntry[]): Promise<PushResult[]> {
          server.pushCount++;
          if (unauthorized) throw new UnauthorizedError('unauthorized');
          if (entries.length > PUSH_BATCH) throw new Error(`push of ${entries.length} entries exceeds ${PUSH_BATCH}`);
          if (failBefore) {
            failBefore = false;
            throw new NetworkError('injected failure before apply');
          }
          const results = entries.map((entry) => pushEntry(rowsFor(userId), entry));
          if (failAfter) {
            failAfter = false;
            throw new NetworkError('injected failure after apply');
          }
          return results;
        },

        async pull(since: number): Promise<PullPage> {
          server.pullCount++;
          if (unauthorized) throw new UnauthorizedError('unauthorized');
          return pullPage(rowsFor(userId), since, pageSize);
        },
      };
    },

    rows: rowsFor,

    livePurchases(userId) {
      return [...rowsFor(userId).purchases.values()].filter((row) => !row.deleted).map(stripSeq);
    },

    apply(userId, changes) {
      for (const change of changes) {
        const error = validate(change);
        if (error) throw new Error(`invalid seed change: ${error}`);
        applyChange(rowsFor(userId), change);
      }
    },

    failNextPush() {
      failBefore = true;
    },

    failAfterApply() {
      failAfter = true;
    },

    setUnauthorized(value) {
      unauthorized = value;
    },
  };
  return server;
}

function pushEntry(rows: ServerRows, entry: OutboxEntry): PushResult {
  const error = validate(entry.change);
  const result: PushResult = error
    ? { id: entry.id, status: 'rejected', reason: error }
    : { id: entry.id, status: 'applied' };
  if (rows.appliedEntries.has(entry.id)) return result;
  rows.appliedEntries.add(entry.id);
  if (!error) applyChange(rows, entry.change);
  return result;
}

function applyChange(rows: ServerRows, change: Change): void {
  switch (change.kind) {
    case ChangeKind.UpsertPurchase:
      rows.purchases.set(change.purchase.id, { ...change.purchase, deleted: false, seq: ++rows.lastSeq });
      return;
    case ChangeKind.DeletePurchase: {
      const existing = rows.purchases.get(change.id);
      if (!existing) return;
      rows.purchases.set(change.id, { ...existing, deleted: true, seq: ++rows.lastSeq });
      return;
    }
    case ChangeKind.SetWeekBudget:
      rows.weekBudgets.set(change.weekStart, {
        weekStart: change.weekStart,
        budget: change.budget,
        seq: ++rows.lastSeq,
      });
      return;
    case ChangeKind.SetDefaultBudget:
      rows.settings = { defaultBudget: change.budget, seq: ++rows.lastSeq };
      return;
  }
}

// Rows with seq > since, merged across the three tables in seq order, at most pageSize of them.
function pullPage(rows: ServerRows, since: number, pageSize: number): PullPage {
  type Row =
    | { seq: number; purchase: PulledPurchase }
    | { seq: number; weekBudget: { weekStart: string; budget: number } }
    | { seq: number; settings: { defaultBudget: number } };
  const all: Row[] = [
    ...[...rows.purchases.values()].map((row) => ({ seq: row.seq, purchase: stripSeq(row) })),
    ...[...rows.weekBudgets.values()].map((row) => ({
      seq: row.seq,
      weekBudget: { weekStart: row.weekStart, budget: row.budget },
    })),
    ...(rows.settings ? [{ seq: rows.settings.seq, settings: { defaultBudget: rows.settings.defaultBudget } }] : []),
  ];
  const newer = all.filter((row) => row.seq > since).sort((a, b) => a.seq - b.seq);
  const page = newer.slice(0, pageSize);

  const settingsRow = page.find((row) => 'settings' in row);
  return {
    purchases: page.flatMap((row) => ('purchase' in row ? [row.purchase] : [])),
    weekBudgets: page.flatMap((row) => ('weekBudget' in row ? [row.weekBudget] : [])),
    settings: settingsRow && 'settings' in settingsRow ? settingsRow.settings : null,
    position: page.length > 0 ? page[page.length - 1].seq : since,
    more: newer.length > pageSize,
  };
}

function stripSeq(row: PulledPurchase & Seq): PulledPurchase {
  const { seq: _seq, ...purchase } = row;
  return { ...purchase };
}

function validate(change: Change): string | null {
  switch (change.kind) {
    case ChangeKind.UpsertPurchase: {
      const { bucket, name, amount, date, position } = change.purchase;
      if (bucket !== Bucket.Everyday && bucket !== Bucket.Extraneous) return 'bad bucket';
      if (!isNonNegativeInt(amount)) return 'bad amount';
      if (!isNonNegativeInt(position)) return 'bad position';
      if (!isRealDate(date)) return 'bad date';
      const trimmed = name.trim();
      if (trimmed.length < 1 || trimmed.length > 200) return 'bad name';
      return null;
    }
    case ChangeKind.DeletePurchase:
      return null;
    case ChangeKind.SetWeekBudget:
      if (!isRealDate(change.weekStart) || utcDate(change.weekStart).getUTCDay() !== 0) return 'bad weekStart';
      return isNonNegativeInt(change.budget) ? null : 'bad budget';
    case ChangeKind.SetDefaultBudget:
      return isNonNegativeInt(change.budget) ? null : 'bad budget';
  }
}

function isNonNegativeInt(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = utcDate(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function utcDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}
