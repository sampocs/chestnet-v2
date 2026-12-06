import * as AppleAuthentication from 'expo-apple-authentication';
import { createSyncScheduler, isSameAccount, UnauthorizedError, runSync, signInAndMerge } from './engine';
import type { SyncStore } from './engine';
import { clearSessionKey, setSessionKey } from './session';
import type { HttpTransport, SignInResult } from './transport';

export const DEV_USER_NAME = 'Dev user';

// expo-apple-authentication rejects with this code when the user dismisses the Apple prompt.
const APPLE_CANCELED_CODE = 'ERR_REQUEST_CANCELED';

export interface SignOutResult {
  blockedBy: number; // unsynced changes that stopped the sign-out; 0 once signed out
}

export interface SyncApi {
  request(): void;
  signInWithApple(): Promise<void>;
  signInDev(): Promise<void>;
  signOut(force: boolean): Promise<SignOutResult>;
  deleteAccount(): Promise<void>;
}

// Everything the app does with the server: scheduled runs plus the account actions. No React here.
export function createSyncController(args: { store: SyncStore; transport: HttpTransport }): SyncApi {
  const { store, transport } = args;

  // Scheduled runs stand aside while a sign-in merges, so they never push or pull alongside it.
  // The merge ends with its own run, and one more request afterwards catches anything asked for meanwhile.
  let isSigningIn = false;
  const scheduler = createSyncScheduler(async () => {
    if (isSigningIn) return;
    await runSync(store, transport);
  });

  const completeSignIn = async (result: SignInResult): Promise<void> => {
    await setSessionKey(result.sessionKey);
    isSigningIn = true;
    try {
      await signInAndMerge({ store, transport, account: { userId: result.userId, email: result.email } });
    } finally {
      isSigningIn = false;
    }
    scheduler.request();
  };

  const clearLocalAccount = async (): Promise<void> => {
    await clearSessionKey();
    store.dispatch({ type: 'SIGN_OUT_CLEAR' });
  };

  return {
    request: () => scheduler.request(),

    async signInWithApple() {
      const credential = await promptApple();
      if (!credential) return;
      if (!credential.identityToken) throw new Error('Apple returned no identity token');

      const result = await transport.signInWithApple({
        identityToken: credential.identityToken,
        email: credential.email,
      });
      await completeSignIn(result);
    },

    async signInDev() {
      await completeSignIn(await transport.signInDev(DEV_USER_NAME));
    },

    // Gives pending changes one last chance to upload; unless forced, refuses to throw away what didn't make it.
    // If the session dropped meanwhile (a 401 on that last run), the device is already signed out and its local
    // data is the only copy of the unsynced edits, so leave it untouched rather than wiping it.
    async signOut(force: boolean) {
      const account = store.getState().account;
      scheduler.request();
      await scheduler.idle();

      const current = store.getState().account;
      if (!account || !current || !isSameAccount(current, account)) return { blockedBy: 0 };

      const pending = store.getState().sync.outbox.length;
      if (pending > 0 && !force) return { blockedBy: pending };

      await transport.logout();
      await clearLocalAccount();
      return { blockedBy: 0 };
    },

    // Throws (leaving the device signed in) when the server can't be reached. A 401 means the session is already
    // gone, so drop it like a failed sync run does (local data stays, with a notice) instead of looking offline.
    async deleteAccount() {
      try {
        await transport.deleteAccount();
      } catch (error) {
        if (!(error instanceof UnauthorizedError)) throw error;
        await clearSessionKey();
        store.dispatch({ type: 'DROP_SESSION' });
        return;
      }
      await clearLocalAccount();
    },
  };
}

// Null when the user cancels the Apple sheet; that is not an error worth showing.
async function promptApple(): Promise<AppleAuthentication.AppleAuthenticationCredential | null> {
  try {
    return await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === APPLE_CANCELED_CODE) return null;
    throw error;
  }
}
