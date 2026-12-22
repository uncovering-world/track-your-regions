/**
 * A sign-in to an account its owner asked to delete starts no session (#1176):
 * the web says so with the day, whichever way the person signed in, and never
 * reads the answer as a session.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDayMonth } from '../utils/dateFormat';
import { exchangeAuthCode, login } from './auth';

const answers = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), {
  status: 200, headers: { 'Content-Type': 'application/json' },
})));

afterEach(() => vi.unstubAllGlobals());

const WAITING = { deletionToken: 'f'.repeat(64), erasedAfter: '2031-01-05T12:00:00.000Z' };

describe('a sign-in to an account that waits to be erased', () => {
  it.each([
    ['a password', () => login({ email: 'traveller@example.org', password: 'long enough' })],
    ['a provider’s code', () => exchangeAuthCode('c')],
  ])('by %s says so, with the day', async (_, signIn) => {
    answers(WAITING);
    const refused = await signIn().then(() => null, (error: unknown) => error as Error);
    expect(refused?.message).toContain('asked to be deleted');
    expect(refused?.message).toContain(formatDayMonth(WAITING.erasedAfter));
    expect(refused?.message).not.toContain(WAITING.deletionToken);
  });

  it('is a session where the account does not wait', async () => {
    answers({ accessToken: 't' });
    await expect(exchangeAuthCode('c')).resolves.toEqual({ accessToken: 't' });
  });
});
