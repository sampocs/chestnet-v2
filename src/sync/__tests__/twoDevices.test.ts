jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => 'session'),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import type { AppData, Purchase } from '../../types';
import { getWeekStart, parseDate, toDateString } from '../../utils/dates';
import { runSync } from '../engine';
import type { SyncStore, SyncTransport } from '../engine';
import { flattenPurchases } from '../recordChanges';
import { createFakeServer } from './fakeServer';
import type { FakeServer } from './fakeServer';
import { createTestStore, emptyData } from './testStore';

const USER = 'shared-user';
const ACCOUNT = { userId: USER, email: null };
const STEPS = 300;
const INTERLEAVE_CHANCE = 0.15;
const SEEDS = Array.from({ length: 20 }, (_, index) => index + 1);
// Three weeks of dates, Sunday 2026-11-15 through Saturday 2026-12-05.
const DATES = Array.from({ length: 21 }, (_, index) => toDateString(new Date(2026, 10, 15 + index)));

type Random = () => number;

// mulberry32: a tiny seeded PRNG so every failing seed is reproducible.
function mulberry32(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Device {
  name: string;
  store: SyncStore;
  transport: SyncTransport;
  nextId: number;
}

interface Located {
  purchase: Purchase;
  weekStart: string | null; // null for extraneous
}

function pick<T>(random: Random, items: T[]): T {
  return items[Math.floor(random() * items.length)];
}

function locateAll(data: AppData): Located[] {
  return [
    ...Object.values(data.weeks).flatMap((week) =>
      week.purchases.map((purchase) => ({ purchase, weekStart: week.startDate })),
    ),
    ...data.extraneous.map((purchase) => ({ purchase, weekStart: null })),
  ];
}

function allIds(data: AppData): string[] {
  return locateAll(data).map(({ purchase }) => purchase.id);
}

// Wraps a transport so that, sometimes, a local edit lands while a push or pull is in flight.
function withInterleavedEdits(
  random: Random,
  inner: SyncTransport,
  edit: () => Promise<void>,
  enabled: () => boolean,
): SyncTransport {
  const maybeEdit = async (): Promise<void> => {
    if (enabled() && random() < INTERLEAVE_CHANCE) await edit();
  };
  return {
    async push(entries) {
      const results = await inner.push(entries);
      await maybeEdit();
      return results;
    },
    async pull(since) {
      const page = await inner.pull(since);
      await maybeEdit();
      return page;
    },
  };
}

async function step(random: Random, device: Device, server: FakeServer, syncAllowed = true): Promise<void> {
  const { store } = device;
  const existing = locateAll(store.getState());
  const target = existing.length > 0 ? pick(random, existing) : null;
  const roll = random();

  // Add a purchase to Everyday or Extraneous.
  if (roll < 0.25 || !target) {
    const date = pick(random, DATES);
    const purchase = { id: `${device.name}-${device.nextId++}`, name: `n${Math.floor(random() * 50)}`, amount: Math.floor(random() * 100), date };
    if (random() < 0.3) {
      store.dispatch({ type: 'ADD_EXTRANEOUS', purchase });
      return;
    }
    const weekStart = getWeekStart(parseDate(date));
    store.dispatch({ type: 'ENSURE_WEEK_EXISTS', weekStart });
    store.dispatch({ type: 'ADD_PURCHASE', weekStart, purchase });
    return;
  }

  const { purchase, weekStart } = target;
  if (roll < 0.35) {
    const edited = { ...purchase, amount: Math.floor(random() * 100) };
    store.dispatch(weekStart ? { type: 'EDIT_PURCHASE', weekStart, purchase: edited } : { type: 'EDIT_EXTRANEOUS', purchase: edited });
    return;
  }
  if (roll < 0.43) {
    store.dispatch(
      weekStart
        ? { type: 'DELETE_PURCHASE', weekStart, purchaseId: purchase.id }
        : { type: 'DELETE_EXTRANEOUS', purchaseId: purchase.id },
    );
    return;
  }
  if (roll < 0.51) {
    store.dispatch(
      weekStart
        ? { type: 'MOVE_TO_EXTRANEOUS', weekStart, purchaseId: purchase.id, purchase }
        : { type: 'MOVE_TO_EVERYDAY', purchaseId: purchase.id, purchase },
    );
    return;
  }
  if (roll < 0.59 && weekStart) {
    const sameWeek = DATES.filter((date) => getWeekStart(parseDate(date)) === weekStart);
    store.dispatch({ type: 'MOVE_PURCHASE', weekStart, purchaseId: purchase.id, date: pick(random, sameWeek) });
    return;
  }
  if (roll < 0.67 && weekStart) {
    swapSameDay(random, store, weekStart, purchase);
    return;
  }
  if (roll < 0.75 || !syncAllowed) {
    const budgetWeek = getWeekStart(parseDate(pick(random, DATES)));
    store.dispatch({ type: 'ENSURE_WEEK_EXISTS', weekStart: budgetWeek });
    store.dispatch({ type: 'SET_BUDGET', weekStart: budgetWeek, budget: 100 + Math.floor(random() * 500) });
    return;
  }

  // Sync, sometimes losing the request or the response.
  if (random() < 0.2 && store.getState().sync.outbox.length > 0) {
    if (random() < 0.5) server.failNextPush();
    else server.failAfterApply();
  }
  await runSync(store, device.transport);
}

// Reorders by swapping the target with another purchase on the same date, like a drag in the day list.
function swapSameDay(random: Random, store: SyncStore, weekStart: string, purchase: Purchase): void {
  const purchases = store.getState().weeks[weekStart].purchases;
  const sameDay = purchases.filter((other) => other.date === purchase.date && other.id !== purchase.id);
  if (sameDay.length === 0) return;
  const other = pick(random, sameDay);
  const swapped = purchases.map((p) => (p.id === purchase.id ? other : p.id === other.id ? purchase : p));
  store.dispatch({ type: 'SET_PURCHASES', weekStart, purchases: swapped });
}

function expectConverged(device: Device, server: FakeServer): void {
  const data = device.store.getState();
  const live = server.livePurchases(USER);
  const local = flattenPurchases(data);

  expect(data.sync.outbox).toEqual([]);
  expect(local.size).toBe(live.length);
  for (const row of live) {
    const mine = local.get(row.id);
    expect(mine && { bucket: mine.bucket, name: mine.name, amount: mine.amount, date: mine.date }).toEqual({
      bucket: row.bucket,
      name: row.name,
      amount: row.amount,
      date: row.date,
    });
  }

  // No id appears twice, whether within one array or across containers.
  const ids = allIds(data);
  expect(new Set(ids).size).toBe(ids.length);

  // Every Everyday purchase sits in the week that contains its date.
  for (const week of Object.values(data.weeks)) {
    for (const purchase of week.purchases) expect(getWeekStart(parseDate(purchase.date))).toBe(week.startDate);
  }

  for (const row of server.rows(USER).weekBudgets.values()) {
    expect(data.weeks[row.weekStart]?.budget).toBe(row.budget);
  }
  const settings = server.rows(USER).settings;
  if (settings) expect(data.defaultBudget).toBe(settings.defaultBudget);
}

describe('two devices on one account', () => {
  it.each(SEEDS)('converge after random edits and syncs (seed %i)', async (seed) => {
    const random = mulberry32(seed);
    const server = createFakeServer({ pageSize: 7 });
    const devices: Device[] = ['a', 'b'].map((name) => ({
      name,
      store: createTestStore(emptyData({ account: ACCOUNT }), `${name}-entry`),
      transport: server.transportFor(USER),
      nextId: 0,
    }));
    // Interleaving stops for the final settle rounds, otherwise a late edit would leave work unsynced.
    let interleaving = true;
    for (const device of devices) {
      device.transport = withInterleavedEdits(
        random,
        device.transport,
        () => step(random, device, server, false),
        () => interleaving,
      );
    }

    for (let index = 0; index < STEPS; index++) {
      await step(random, pick(random, devices), server);
    }

    interleaving = false;
    for (let round = 0; round < 2; round++) {
      for (const device of devices) await runSync(device.store, device.transport);
    }

    for (const device of devices) expectConverged(device, server);
  });

  it('keeps a newer edit when the other device replays an entry whose response was lost', async () => {
    const server = createFakeServer();
    const weekStart = getWeekStart(parseDate(DATES[0]));
    const [deviceA, deviceB] = ['a', 'b'].map((name) => ({
      store: createTestStore(emptyData({ account: ACCOUNT }), `${name}-entry`),
      transport: server.transportFor(USER),
    }));
    const amountOn = (device: { store: SyncStore }): number | undefined =>
      flattenPurchases(device.store.getState()).get('p1')?.amount;
    const purchase = { id: 'p1', name: 'Coffee', amount: 10, date: DATES[0] };

    // A creates the purchase and syncs; B pulls it.
    deviceA.store.dispatch({ type: 'ENSURE_WEEK_EXISTS', weekStart });
    deviceA.store.dispatch({ type: 'ADD_PURCHASE', weekStart, purchase });
    await runSync(deviceA.store, deviceA.transport);
    await runSync(deviceB.store, deviceB.transport);

    // A edits to 20 but loses the response, so the entry stays in A's outbox.
    deviceA.store.dispatch({ type: 'EDIT_PURCHASE', weekStart, purchase: { ...purchase, amount: 20 } });
    server.failAfterApply();
    await runSync(deviceA.store, deviceA.transport);
    expect(deviceA.store.getState().sync.outbox).toHaveLength(1);

    // B edits to 30 and syncs, then A replays its entry.
    deviceB.store.dispatch({ type: 'EDIT_PURCHASE', weekStart, purchase: { ...purchase, amount: 30 } });
    await runSync(deviceB.store, deviceB.transport);
    await runSync(deviceA.store, deviceA.transport);
    await runSync(deviceB.store, deviceB.transport);

    expect(server.livePurchases(USER).map((row) => row.amount)).toEqual([30]);
    expect(amountOn(deviceA)).toBe(30);
    expect(amountOn(deviceB)).toBe(30);
  });
});
