import { NetworkError, UnauthorizedError } from './engine';
import type { SyncTransport } from './engine';
import type { OutboxEntry, PullPage, PushResult } from './types';

export const LOGOUT_TIMEOUT_MS = 3000;

export interface SignInResult {
  sessionKey: string;
  userId: string;
  email: string | null;
}

export type HttpTransport = SyncTransport & {
  signInWithApple(args: { identityToken: string; email: string | null }): Promise<SignInResult>;
  signInDev(name: string): Promise<SignInResult>;
  logout(): Promise<void>; // 3s timeout, best effort
  deleteAccount(): Promise<void>;
};

enum Method {
  Get = 'GET',
  Post = 'POST',
  Delete = 'DELETE',
}

interface RequestArgs {
  method: Method;
  path: string;
  body?: unknown;
  authenticated: boolean;
  signal?: AbortSignal;
}

// Talks to the Chestnut API. Unreachable or 5xx becomes NetworkError, 401 becomes UnauthorizedError.
export function createHttpTransport(args: {
  baseUrl: string;
  getSessionKey: () => Promise<string | null>;
}): HttpTransport {
  const { baseUrl, getSessionKey } = args;

  const request = async <T>({ method, path, body, authenticated, signal }: RequestArgs): Promise<T> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (authenticated) {
      const sessionKey = await getSessionKey();
      if (!sessionKey) throw new UnauthorizedError('No session key');
      headers.Authorization = `Bearer ${sessionKey}`;
    }

    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      throw new NetworkError(`${method} ${path} failed: ${String(error)}`);
    }

    if (response.status === 401) throw new UnauthorizedError(`${method} ${path} returned 401`);
    if (response.status >= 500) throw new NetworkError(`${method} ${path} returned ${response.status}`);
    if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}`);
    // Some endpoints (logout, delete) may answer with an empty body.
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  };

  return {
    async push(entries: OutboxEntry[]): Promise<PushResult[]> {
      const { results } = await request<{ results: PushResult[] }>({
        method: Method.Post,
        path: '/sync/push',
        body: { entries },
        authenticated: true,
      });
      return results;
    },

    pull(since: number): Promise<PullPage> {
      return request<PullPage>({ method: Method.Get, path: `/sync/pull?since=${since}`, authenticated: true });
    },

    signInWithApple({ identityToken, email }) {
      return request<SignInResult>({
        method: Method.Post,
        path: '/auth/apple',
        body: { identityToken, email },
        authenticated: false,
      });
    },

    signInDev(name: string) {
      return request<SignInResult>({ method: Method.Post, path: '/auth/dev', body: { name }, authenticated: false });
    },

    // Best effort: signing out locally must not wait on (or fail because of) the server.
    async logout(): Promise<void> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS);
      try {
        await request<unknown>({
          method: Method.Post,
          path: '/auth/logout',
          authenticated: true,
          signal: controller.signal,
        });
      } catch {
        // Ignored: the local session is cleared either way.
      } finally {
        clearTimeout(timer);
      }
    },

    async deleteAccount(): Promise<void> {
      await request<unknown>({ method: Method.Delete, path: '/account', authenticated: true });
    },
  };
}
