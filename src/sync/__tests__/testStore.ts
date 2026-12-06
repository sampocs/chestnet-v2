import type { AppData } from '../../types';
import { createRecordingReducer } from '../../context/AppContext';
import type { SyncStore } from '../engine';
import { EMPTY_SYNC } from '../types';

export const TEST_NOW = '2026-12-05T12:00:00.000Z';

// A synchronous store on the same recording reducer the app uses, with deterministic outbox ids.
export function createTestStore(initial: AppData, idPrefix = 'entry'): SyncStore {
  let counter = 0;
  const reducer = createRecordingReducer(
    () => `${idPrefix}-${++counter}`,
    () => TEST_NOW,
  );
  let state = initial;
  return {
    getState: () => state,
    dispatch: (action) => {
      state = reducer(state, action);
    },
  };
}

export function emptyData(overrides: Partial<AppData> = {}): AppData {
  return { weeks: {}, defaultBudget: 400, extraneous: [], account: null, sync: EMPTY_SYNC, ...overrides };
}
