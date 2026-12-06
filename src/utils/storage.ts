import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AppData } from '../types';
import { EMPTY_SYNC } from '../sync/types';

const STORAGE_KEY = '@chestnut/app-data';

export const DEFAULT_APP_DATA: AppData = {
  weeks: {},
  defaultBudget: 400,
  extraneous: [],
  account: null,
  sync: EMPTY_SYNC,
};

export async function loadAppData(): Promise<AppData> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return DEFAULT_APP_DATA;
  // Older saves predate the Extraneous bucket, accounts, sync, or the sync notice, so fill whatever is missing.
  const saved = JSON.parse(raw) as Partial<AppData> & Pick<AppData, 'weeks' | 'defaultBudget'>;
  return {
    ...saved,
    extraneous: saved.extraneous ?? [],
    account: saved.account ?? null,
    sync: { ...EMPTY_SYNC, ...saved.sync, notice: saved.sync?.notice ?? null },
  };
}

export async function saveAppData(data: AppData): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}
