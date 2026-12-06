import { useEffect, useMemo, useRef } from 'react';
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
    () => createSyncController({ store, transport: createHttpTransport({ baseUrl: getApiUrl(), getSessionKey }) }),
    [store],
  );

  // Launch: catch up with other devices as soon as saved data is in.
  useEffect(() => {
    if (isLoaded && store.getState().account) controller.request();
  }, [isLoaded, store, controller]);

  // Foreground and reconnect. runSync is a no-op while signed out, so these need no account check.
  useEffect(() => {
    if (!isLoaded) return;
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
  }, [isLoaded, controller]);

  // Debounced upload after the outbox grows. Only growth restarts the timer; a run shrinking the outbox doesn't cancel it.
  const previousOutboxLength = useRef(outboxLength);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const grew = outboxLength > previousOutboxLength.current;
    previousOutboxLength.current = outboxLength;
    if (!isLoaded || !grew) return;

    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      debounceTimer.current = null;
      controller.request();
    }, OUTBOX_DEBOUNCE_MS);
  }, [outboxLength, isLoaded, controller]);

  useEffect(
    () => () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    },
    [],
  );

  return controller;
}
