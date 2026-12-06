import * as SecureStore from 'expo-secure-store';

const SESSION_KEY = 'chestnut.sessionKey';

export async function getSessionKey(): Promise<string | null> {
  return SecureStore.getItemAsync(SESSION_KEY);
}

export async function setSessionKey(key: string): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, key);
}

export async function clearSessionKey(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
