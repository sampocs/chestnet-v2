jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import { NetworkError, UnauthorizedError } from '../engine';
import { LOGOUT_TIMEOUT_MS, createHttpTransport } from '../transport';

const BASE = 'https://api.test';
const EMPTY_PAGE = { purchases: [], weekBudgets: [], settings: null, position: 0, more: false };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function makeTransport(sessionKey: string | null = 'key-123') {
  return createHttpTransport({ baseUrl: BASE, getSessionKey: async () => sessionKey });
}

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('createHttpTransport', () => {
  it('pulls with a bearer header and returns the page', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, EMPTY_PAGE));

    const page = await makeTransport().pull(42);

    expect(page).toEqual(EMPTY_PAGE);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/sync/pull?since=42`);
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer key-123');
  });

  it('pushes entries as JSON and returns the results', async () => {
    const results = [{ id: 'e1', status: 'applied' }];
    fetchMock.mockResolvedValue(jsonResponse(200, { results }));
    const entries = [{ id: 'e1', createdAt: 'now', change: { kind: 'delete_purchase', id: 'p1' } }];

    await expect(makeTransport().push(entries as never)).resolves.toEqual(results);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/sync/push`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ entries });
  });

  it('maps a rejected fetch to NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(makeTransport().pull(0)).rejects.toBeInstanceOf(NetworkError);
  });

  it('maps a 5xx to NetworkError', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, { detail: 'down' }));
    await expect(makeTransport().push([])).rejects.toBeInstanceOf(NetworkError);
  });

  it('maps a 401 to UnauthorizedError', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { detail: 'nope' }));
    await expect(makeTransport().pull(0)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('treats a missing session key as unauthorized without calling the server', async () => {
    await expect(makeTransport(null).pull(0)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps other 4xx responses to a plain error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(422, { detail: 'bad' }));
    const error = await makeTransport().pull(0).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(NetworkError);
    expect(error).not.toBeInstanceOf(UnauthorizedError);
  });

  it('signs in with Apple without a bearer header', async () => {
    const session = { sessionKey: 's', userId: 'u', email: null };
    fetchMock.mockResolvedValue(jsonResponse(200, session));

    await expect(makeTransport(null).signInWithApple({ identityToken: 'jwt', email: 'a@b.c' })).resolves.toEqual(
      session,
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/auth/apple`);
    expect(JSON.parse(init.body)).toEqual({ identityToken: 'jwt', email: 'a@b.c' });
    expect(init.headers.Authorization).toBeUndefined();
  });

  it('signs in with the dev endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { sessionKey: 's', userId: 'u', email: null }));
    await makeTransport(null).signInDev('maestro');
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE}/auth/dev`);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: 'maestro' });
  });

  it('deletes the account with the bearer header', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await makeTransport().deleteAccount();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/account`);
    expect(init.method).toBe('DELETE');
    expect(init.headers.Authorization).toBe('Bearer key-123');
  });

  it('swallows logout errors', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, {}));
    await expect(makeTransport().logout()).resolves.toBeUndefined();
  });

  it('aborts logout after the timeout', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const done = makeTransport().logout();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(LOGOUT_TIMEOUT_MS);

    await expect(done).resolves.toBeUndefined();
    expect(signal?.aborted).toBe(true);
    jest.useRealTimers();
  });
});
