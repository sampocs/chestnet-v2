import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { getApiUrl } from './apiUrl';
import type { SyncStore } from './engine';
import { getSessionKey } from './session';
import { createSyncController } from './syncController';
import type { SyncApi } from './syncController';
import { createHttpTransport } from './transport';

// Local edits come in bursts (add, then fix the amount); wait for a pause before uploading.
const OUTBOX_DEBOUNCE_MS = 1000;

// Called once by AppProvider. Runs sync at launch, on returning to the foreground, on reconnecting,
// and shortly after local edits queue changes. Every trigger waits until saved data has loaded.
export function useSync(args: { store: SyncStore; isLoaded: boolean; outboxLength: number }): SyncApi {
  const { store, isLoaded, outboxLength } = args;
  const controller = useMemo(
    () =>
      createSyncController({
        store,
        transport: createHttpTransport({ baseUrl: getApiUrl(), getSessionKey }),
      }),
    [store],
  );

  // Launch: catch up with other devices as soon as saved data is in.
  useEffect(() => {
    requestOnLaunch({
      controller,
      isLoaded,
      isSignedIn: store.getState().account !== null,
    });
  }, [isLoaded, store, controller]);

  // Foreground and reconnect. runSync is a no-op while signed out, so these need no account check.
  useEffect(() => {
    if (!isLoaded) return;
    return attachSyncTriggers(controller);
  }, [isLoaded, controller]);

  // Debounced upload after the outbox grows.
  const debouncer = useMemo(() => createOutboxDebouncer(() => controller.request()), [controller]);
  useEffect(() => {
    if (isLoaded) debouncer.update(outboxLength);
  }, [outboxLength, isLoaded, debouncer]);
  useEffect(() => debouncer.cancel, [debouncer]);

  return controller;
}

// Requests a run when the app returns to the foreground or the network comes back. Returns the detach function.
export function attachSyncTriggers(controller: Pick<SyncApi, 'request'>): () => void {
  const appState = AppState.addEventListener('change', (status) => {
    if (status === 'active') controller.request();
  });
  const network = Network.addNetworkStateListener((event) => {
    if (event.isConnected) controller.request();
  });
  return () => {
    appState.remove();
    network.remove();
  };
}

// Only growth restarts the timer; a run shrinking the outbox doesn't cancel a pending upload.
export function createOutboxDebouncer(onFire: () => void): {
  update(length: number): void;
  cancel(): void;
} {
  let previousLength: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    update(length) {
      const grew = previousLength !== null && length > previousLength;
      previousLength = length;
      if (!grew) return;
      cancel();
      timer = setTimeout(() => {
        timer = null;
        onFire();
      }, OUTBOX_DEBOUNCE_MS);
    },
    cancel,
  };
}

// Launch catch-up: only once saved data is in, and only when there is an account to sync.
export function requestOnLaunch(args: {
  controller: Pick<SyncApi, 'request'>;
  isLoaded: boolean;
  isSignedIn: boolean;
}): void {
  if (args.isLoaded && args.isSignedIn) args.controller.request();
}
