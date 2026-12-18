import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from 'react';
import * as Crypto from 'expo-crypto';
import type { AppData, Purchase } from '../types';
import { getWeekStart, parseDate } from '../utils/dates';
import { DEFAULT_APP_DATA, loadAppData, saveAppData } from '../utils/storage';
import { USE_SEED_DATA, generateSeedData } from '../utils/seedData';
import { applyPull } from '../sync/applyPull';
import { recordChanges } from '../sync/recordChanges';
import { EMPTY_SYNC } from '../sync/types';
import type { Account, Change, OutboxEntry, PullPage } from '../sync/types';
import type { SyncStore } from '../sync/engine';
import type { SyncApi } from '../sync/syncController';
import { useSync } from '../sync/useSync';

export const SESSION_DROPPED_NOTICE = 'You were signed out. Sign in to sync again.';

export type Action =
  | { type: 'LOAD_DATA'; payload: AppData }
  | { type: 'ADD_PURCHASE'; weekStart: string; purchase: Purchase }
  | { type: 'EDIT_PURCHASE'; weekStart: string; purchase: Purchase }
  | { type: 'DELETE_PURCHASE'; weekStart: string; purchaseId: string }
  | { type: 'MOVE_PURCHASE'; weekStart: string; purchaseId: string; date: string }
  | { type: 'RESTORE_PURCHASE'; weekStart: string; purchase: Purchase; index: number }
  | { type: 'SET_BUDGET'; weekStart: string; budget: number }
  | { type: 'ENSURE_WEEK_EXISTS'; weekStart: string }
  | { type: 'SET_PURCHASES'; weekStart: string; purchases: Purchase[] }
  | { type: 'ADD_EXTRANEOUS'; purchase: Purchase }
  | { type: 'EDIT_EXTRANEOUS'; purchase: Purchase }
  | { type: 'DELETE_EXTRANEOUS'; purchaseId: string }
  | { type: 'RESTORE_EXTRANEOUS'; purchase: Purchase; index: number }
  | { type: 'MOVE_TO_EXTRANEOUS'; weekStart: string; purchaseId: string; purchase: Purchase }
  | { type: 'MOVE_TO_EVERYDAY'; purchaseId: string; purchase: Purchase }
  | { type: 'APPLY_PULL'; page: PullPage }
  | { type: 'ADOPT_DEFAULT_BUDGET'; weekStarts: string[] }
  | { type: 'REMOVE_OUTBOX'; ids: string[] }
  | { type: 'SET_SYNC_STATUS'; lastError?: string | null; lastSyncedAt?: string; notice?: string | null }
  | { type: 'SIGN_IN'; account: Account }
  | { type: 'ENQUEUE'; changes: Change[] }
  | { type: 'SIGN_OUT_CLEAR' }
  | { type: 'DROP_SESSION' };

// Actions that change the user's data on this device; only these are recorded into the sync outbox.
export const LOCAL_MUTATIONS: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'ADD_PURCHASE',
  'EDIT_PURCHASE',
  'DELETE_PURCHASE',
  'MOVE_PURCHASE',
  'RESTORE_PURCHASE',
  'SET_BUDGET',
  'SET_PURCHASES',
  'ADD_EXTRANEOUS',
  'EDIT_EXTRANEOUS',
  'DELETE_EXTRANEOUS',
  'RESTORE_EXTRANEOUS',
  'MOVE_TO_EXTRANEOUS',
  'MOVE_TO_EVERYDAY',
]);

export function appReducer(state: AppData, action: Action): AppData {
  switch (action.type) {
    case 'LOAD_DATA':
      return action.payload;

    case 'ENSURE_WEEK_EXISTS': {
      if (state.weeks[action.weekStart]) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            startDate: action.weekStart,
            budget: state.defaultBudget,
            purchases: [],
          },
        },
      };
    }

    case 'ADD_PURCHASE': {
      const week = state.weeks[action.weekStart];
      if (!week) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: [...week.purchases, action.purchase],
          },
        },
      };
    }

    case 'EDIT_PURCHASE': {
      const week = state.weeks[action.weekStart];
      if (!week) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: week.purchases.map((p) =>
              p.id === action.purchase.id ? action.purchase : p,
            ),
          },
        },
      };
    }

    case 'DELETE_PURCHASE': {
      const week = state.weeks[action.weekStart];
      if (!week) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: week.purchases.filter(
              (p) => p.id !== action.purchaseId,
            ),
          },
        },
      };
    }

    // Moving to another day appends the purchase so it lands last in that day.
    case 'MOVE_PURCHASE': {
      const week = state.weeks[action.weekStart];
      const moving = week?.purchases.find((p) => p.id === action.purchaseId);
      if (!week || !moving) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: [
              ...week.purchases.filter((p) => p.id !== action.purchaseId),
              { ...moving, date: action.date },
            ],
          },
        },
      };
    }

    // Undo of a delete: put the same object back at its original array index.
    case 'RESTORE_PURCHASE': {
      const week = state.weeks[action.weekStart];
      if (!week || week.purchases.some((p) => p.id === action.purchase.id)) return state;
      const index = Math.min(Math.max(action.index, 0), week.purchases.length);
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: [
              ...week.purchases.slice(0, index),
              action.purchase,
              ...week.purchases.slice(index),
            ],
          },
        },
      };
    }

    case 'SET_PURCHASES': {
      const week = state.weeks[action.weekStart];
      if (!week) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: action.purchases,
          },
        },
      };
    }

    case 'SET_BUDGET': {
      const week = state.weeks[action.weekStart];
      if (!week) return state;
      return {
        ...state,
        defaultBudget: action.budget,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            budget: action.budget,
          },
        },
      };
    }

    case 'ADD_EXTRANEOUS':
      return { ...state, extraneous: [...state.extraneous, action.purchase] };

    case 'EDIT_EXTRANEOUS':
      return {
        ...state,
        extraneous: state.extraneous.map((p) => (p.id === action.purchase.id ? action.purchase : p)),
      };

    case 'DELETE_EXTRANEOUS':
      return { ...state, extraneous: state.extraneous.filter((p) => p.id !== action.purchaseId) };

    // Undo of a delete: put the same object back at its original array index.
    case 'RESTORE_EXTRANEOUS': {
      if (state.extraneous.some((p) => p.id === action.purchase.id)) return state;
      const index = Math.min(Math.max(action.index, 0), state.extraneous.length);
      return {
        ...state,
        extraneous: [
          ...state.extraneous.slice(0, index),
          action.purchase,
          ...state.extraneous.slice(index),
        ],
      };
    }

    // `purchase` is the edited version (same id) and is appended to Extraneous.
    case 'MOVE_TO_EXTRANEOUS': {
      const week = state.weeks[action.weekStart];
      if (!week || !week.purchases.some((p) => p.id === action.purchaseId)) return state;
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [action.weekStart]: {
            ...week,
            purchases: week.purchases.filter((p) => p.id !== action.purchaseId),
          },
        },
        extraneous: [...state.extraneous, action.purchase],
      };
    }

    // The target week is the one containing purchase.date; it is created if missing.
    case 'MOVE_TO_EVERYDAY': {
      if (!state.extraneous.some((p) => p.id === action.purchaseId)) return state;
      const weekStart = getWeekStart(parseDate(action.purchase.date));
      const week = state.weeks[weekStart] ?? {
        startDate: weekStart,
        budget: state.defaultBudget,
        purchases: [],
      };
      return {
        ...state,
        weeks: {
          ...state.weeks,
          [weekStart]: { ...week, purchases: [...week.purchases, action.purchase] },
        },
        extraneous: state.extraneous.filter((p) => p.id !== action.purchaseId),
      };
    }

    case 'APPLY_PULL':
      return applyPull(state, action.page);

    // Not a local mutation: these weeks take the account's default, which the server already holds.
    case 'ADOPT_DEFAULT_BUDGET': {
      if (action.weekStarts.length === 0) return state;
      const weeks = { ...state.weeks };
      for (const weekStart of action.weekStarts) {
        const week = weeks[weekStart];
        if (week) weeks[weekStart] = { ...week, budget: state.defaultBudget };
      }
      return { ...state, weeks };
    }

    case 'REMOVE_OUTBOX': {
      const removed = new Set(action.ids);
      return { ...state, sync: { ...state.sync, outbox: state.sync.outbox.filter((e) => !removed.has(e.id)) } };
    }

    case 'SET_SYNC_STATUS':
      return {
        ...state,
        sync: {
          ...state.sync,
          lastError: action.lastError !== undefined ? action.lastError : state.sync.lastError,
          lastSyncedAt: action.lastSyncedAt ?? state.sync.lastSyncedAt,
          notice: action.notice !== undefined ? action.notice : state.sync.notice,
        },
      };

    case 'SIGN_IN':
      return { ...state, account: action.account, sync: EMPTY_SYNC };

    // Entries need generated ids and timestamps, so createRecordingReducer appends them.
    case 'ENQUEUE':
      return state;

    case 'SIGN_OUT_CLEAR':
      return DEFAULT_APP_DATA;

    // The server rejected the session: keep local data but stop syncing, and drop changes that can no longer be pushed.
    case 'DROP_SESSION':
      return { ...state, account: null, sync: { ...state.sync, outbox: [], notice: SESSION_DROPPED_NOTICE } };

    default:
      return state;
  }
}

// Wraps appReducer so that, while signed in, every local mutation also queues its diff for pushing.
export function createRecordingReducer(
  makeId: () => string,
  now: () => string,
): (state: AppData, action: Action) => AppData {
  const enqueue = (state: AppData, changes: Change[]): AppData => {
    if (changes.length === 0) return state;
    const entries: OutboxEntry[] = changes.map((change) => ({ id: makeId(), createdAt: now(), change }));
    return { ...state, sync: { ...state.sync, outbox: [...state.sync.outbox, ...entries] } };
  };

  return (state, action) => {
    if (action.type === 'ENQUEUE') return enqueue(state, action.changes);

    const next = appReducer(state, action);
    if (!state.account || !LOCAL_MUTATIONS.has(action.type)) return next;
    return enqueue(next, recordChanges(state, next, action));
  };
}

const recordingReducer = createRecordingReducer(Crypto.randomUUID, () => new Date().toISOString());

interface AppContextValue {
  data: AppData;
  isLoading: boolean;
  dispatch: React.Dispatch<Action>;
  sync: SyncApi;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  // The sync engine reads state right after each of its dispatches, before React re-renders. So the ref, not React
  // state, is the source of truth: dispatch reduces into it synchronously and React state mirrors it for rendering.
  // (useReducer runs reducers lazily at render time, so a ref set inside one would lag behind consecutive dispatches.)
  const stateRef = useRef<AppData>(DEFAULT_APP_DATA);
  const [data, setData] = useState<AppData>(DEFAULT_APP_DATA);
  const dispatch = useCallback((action: Action) => {
    stateRef.current = recordingReducer(stateRef.current, action);
    setData(stateRef.current);
  }, []);
  const store = useMemo<SyncStore>(() => ({ getState: () => stateRef.current, dispatch }), [dispatch]);

  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    if (USE_SEED_DATA) {
      dispatch({ type: 'LOAD_DATA', payload: generateSeedData() });
      setHasLoaded(true);
      setIsLoading(false);
    } else {
      loadAppData().then((loaded) => {
        dispatch({ type: 'LOAD_DATA', payload: loaded });
        setHasLoaded(true);
        setIsLoading(false);
      });
    }
  }, [dispatch]);

  useEffect(() => {
    if (hasLoaded && !USE_SEED_DATA) {
      saveAppData(data);
    }
  }, [data, hasLoaded]);

  const sync = useSync({ store, isLoaded: hasLoaded, outboxLength: data.sync.outbox.length });

  return (
    <AppContext.Provider value={{ data, isLoading, dispatch, sync }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used within AppProvider');
  return ctx;
}
