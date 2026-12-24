/**
 * Two tabs of one browser renew the session in turn: they share the refresh
 * cookie, a token renews once, and a used one ends the session in both.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Tab = typeof import('./fetchUtils');

/** A tab of its own: the module holds what a tab holds, so it is loaded anew. */
async function openTab(): Promise<Tab> {
  vi.resetModules();
  return import('./fetchUtils');
}

/** The browser's lock, one for all its tabs. */
function browserLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, { signal }: { signal: AbortSignal }, work: () => Promise<unknown>) => {
      let gaveUp = false;
      const mine = last.then(() => (gaveUp ? undefined : work()));
      last = mine.catch(() => undefined);
      const waitOver = new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { gaveUp = true; reject(signal.reason as Error); });
      });
      return Promise.race([mine, waitOver]);
    },
  };
}

/** The server's rule and the browser's cookie: a used token ends the session. */
let cookie: number;
beforeEach(() => {
  cookie = 1;
  let current: number | null = 1;
  vi.stubGlobal('fetch', vi.fn(async () => {
    const sent = cookie;
    await new Promise(resolve => { setTimeout(resolve, 5); });
    if (sent !== current) {
      current = null;
      return new Response('{}', { status: 401 });
    }
    current = sent + 1;
    const next = current;
    await new Promise(resolve => { setTimeout(resolve, 5); });
    cookie = next;
    return new Response(JSON.stringify({ accessToken: `token ${next}`, user: {} }), { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

it('keeps both of two tabs signed in that renew at the same moment', async () => {
  vi.stubGlobal('navigator', { locks: browserLocks() });
  const [one, two] = [await openTab(), await openTab()];
  const answers = await Promise.all([one.refreshSession(), two.refreshSession()]);
  expect(answers.map(answer => ('failed' in answer ? answer.failed : answer.accessToken))).toEqual(['token 2', 'token 3']);
});

it('stops waiting for a tab whose renewal gets no answer, and does not read that as signed out', async () => {
  const waited = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(waited.signal);
  vi.stubGlobal('navigator', { locks: browserLocks() });
  const [stalled, waiting] = [await openTab(), await openTab()];
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  void stalled.refreshSession();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const answer = waiting.refreshSession();
  waited.abort(new DOMException('The wait is over', 'TimeoutError'));
  expect(await answer).toEqual({ failed: 'unreachable' });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(timeout).toHaveBeenCalledWith(10_000);
  timeout.mockRestore();
});

it('renews on a page that is given no lock', async () => {
  vi.stubGlobal('navigator', {});
  const tab = await openTab();
  expect(tab.renewed(await tab.refreshSession())).toBe(true);
});
