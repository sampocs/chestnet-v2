jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => 'session'),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-apple-authentication', () => ({
  signInAsync: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

import * as SecureStore from 'expo-secure-store';
import * as AppleAuthentication from 'expo-apple-authentication';
import type { Purchase } from '../../types';
import { NetworkError, UnauthorizedError } from '../engine';
import type { SyncStore } from '../engine';
import { createSyncController, DEV_USER_NAME } from '../syncController';
import type { HttpTransport, SignInResult } from '../transport';
import { createFakeServer } from './fakeServer';
import { createTestStore, emptyData } from './testStore';

const USER = 'user-1';
const WEEK = '2026-11-29';
const SIGN_IN: SignInResult = { sessionKey: 'key-1', userId: USER, email: 'a@example.com' };

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;

function buy(id: string): Purchase {
  return { id, name: id, amount: 10, date: WEEK };
}

function withPurchases(ids: string[]) {
  return emptyData({ weeks: { [WEEK]: { startDate: WEEK, budget: 400, purchases: ids.map(buy) } } });
}

// The fake server's sync endpoints, plus jest-mocked auth endpoints.
function setup(store: SyncStore) {
  const server = createFakeServer();
  const transport = {
    ...server.transportFor(USER),
    signInWithApple: jest.fn(async () => SIGN_IN),
    signInDev: jest.fn(async () => SIGN_IN),
    logout: jest.fn(async () => undefined),
    deleteAccount: jest.fn(async () => undefined),
  } satisfies HttpTransport;
  return { server, transport, controller: createSyncController({ store, transport }) };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('sign in', () => {
  it('dev sign-in stores the session key and uploads local purchases', async () => {
    const store = createTestStore(withPurchases(['p1', 'p2']));
    const { server, transport, controller } = setup(store);

    await controller.signInDev();

    expect(transport.signInDev).toHaveBeenCalledWith(DEV_USER_NAME);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('chestnut.sessionKey', 'key-1');
    expect(store.getState().account).toEqual({ userId: USER, email: 'a@example.com' });
    expect(server.livePurchases(USER).map((p) => p.id).sort()).toEqual(['p1', 'p2']);
    expect(store.getState().sync.outbox).toEqual([]);
  });

  it('Apple sign-in sends the identity token and email', async () => {
    signInAsync.mockResolvedValue({ identityToken: 'token', email: 'a@example.com' });
    const store = createTestStore(emptyData());
    const { transport, controller } = setup(store);

    await controller.signInWithApple();

    expect(transport.signInWithApple).toHaveBeenCalledWith({ identityToken: 'token', email: 'a@example.com' });
    expect(store.getState().account?.userId).toBe(USER);
  });

  it('ignores a cancelled Apple prompt', async () => {
    signInAsync.mockRejectedValue(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
    const store = createTestStore(emptyData());
    const { transport, controller } = setup(store);

    await expect(controller.signInWithApple()).resolves.toBeUndefined();

    expect(transport.signInWithApple).not.toHaveBeenCalled();
    expect(store.getState().account).toBeNull();
  });

  it('rethrows other Apple failures', async () => {
    signInAsync.mockRejectedValue(Object.assign(new Error('failed'), { code: 'ERR_REQUEST_FAILED' }));
    const store = createTestStore(emptyData());
    const { controller } = setup(store);

    await expect(controller.signInWithApple()).rejects.toThrow('failed');
  });

  it('stays signed out, keeping local data, when the first pull fails', async () => {
    const store = createTestStore(withPurchases(['p1']));
    const { transport, controller } = setup(store);
    transport.pull = jest.fn(async () => {
      throw new NetworkError('offline');
    });

    await expect(controller.signInDev()).rejects.toBeInstanceOf(NetworkError);

    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks[WEEK].purchases.map((p) => p.id)).toEqual(['p1']);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chestnut.sessionKey');
  });
});

describe('signOut', () => {
  it('uploads pending changes, then clears the device', async () => {
    const store = createTestStore(withPurchases([]));
    const { server, transport, controller } = setup(store);
    await controller.signInDev();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });

    await expect(controller.signOut(false)).resolves.toEqual({ blockedBy: 0 });

    expect(server.livePurchases(USER).map((p) => p.id)).toEqual(['p1']);
    expect(transport.logout).toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chestnut.sessionKey');
    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks).toEqual({});
  });

  it('refuses while changes cannot upload, unless forced', async () => {
    const store = createTestStore(withPurchases([]));
    const { server, transport, controller } = setup(store);
    await controller.signInDev();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p2') });
    server.failNextPush();

    await expect(controller.signOut(false)).resolves.toEqual({ blockedBy: 2 });
    expect(transport.logout).not.toHaveBeenCalled();
    expect(store.getState().account?.userId).toBe(USER);
    expect(store.getState().weeks[WEEK].purchases).toHaveLength(2);

    server.failNextPush();
    await expect(controller.signOut(true)).resolves.toEqual({ blockedBy: 0 });
    expect(transport.logout).toHaveBeenCalled();
    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks).toEqual({});
  });

  it.each([false, true])('keeps local data when the session drops during the final run (force=%s)', async (force) => {
    const store = createTestStore(withPurchases([]));
    const { server, transport, controller } = setup(store);
    await controller.signInDev();
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p1') });
    server.setUnauthorized(true);
    jest.clearAllMocks();

    await expect(controller.signOut(force)).resolves.toEqual({ blockedBy: 0 });

    expect(transport.logout).not.toHaveBeenCalled();
    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks[WEEK].purchases.map((p) => p.id)).toEqual(['p1']);
  });
});

describe('deleteAccount', () => {
  it('throws and keeps everything when the server is unreachable', async () => {
    const store = createTestStore(withPurchases(['p1']));
    const { transport, controller } = setup(store);
    await controller.signInDev();
    transport.deleteAccount.mockRejectedValueOnce(new NetworkError('offline'));

    await expect(controller.deleteAccount()).rejects.toBeInstanceOf(NetworkError);

    expect(store.getState().account?.userId).toBe(USER);
    expect(store.getState().weeks[WEEK].purchases).toHaveLength(1);
  });

  it('drops the session but keeps local data when the server answers 401', async () => {
    const store = createTestStore(withPurchases(['p1']));
    const { transport, controller } = setup(store);
    await controller.signInDev();
    transport.deleteAccount.mockRejectedValueOnce(new UnauthorizedError('401'));

    await expect(controller.deleteAccount()).resolves.toBeUndefined();

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chestnut.sessionKey');
    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks[WEEK].purchases).toHaveLength(1);
    expect(store.getState().sync.notice).not.toBeNull();
  });

  it('clears the session and the device once the server deleted the account', async () => {
    const store = createTestStore(withPurchases(['p1']));
    const { transport, controller } = setup(store);
    await controller.signInDev();

    await controller.deleteAccount();

    expect(transport.deleteAccount).toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chestnut.sessionKey');
    expect(store.getState().account).toBeNull();
    expect(store.getState().weeks).toEqual({});
  });
});

describe('request', () => {
  it('stands aside while a sign-in merges, then runs once it finishes', async () => {
    const store = createTestStore(withPurchases(['p1']));
    const { server, transport, controller } = setup(store);
    const pull = transport.pull;
    let requestedDuringMerge = false;
    transport.pull = jest.fn(async (since: number) => {
      if (!requestedDuringMerge) {
        requestedDuringMerge = true;
        controller.request();
      }
      return pull(since);
    });

    await controller.signInDev();
    const pushesAfterSignIn = server.pushCount;
    store.dispatch({ type: 'ADD_PURCHASE', weekStart: WEEK, purchase: buy('p2') });
    controller.request();
    await controller.signOut(false);

    // One push from the merge; the mid-merge request pushed nothing alongside it.
    expect(pushesAfterSignIn).toBe(1);
    expect(server.livePurchases(USER).map((p) => p.id).sort()).toEqual(['p1', 'p2']);
  });
});
