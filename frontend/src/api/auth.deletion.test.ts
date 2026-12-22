/**
 * The calls of an account's deletion (#1176): whose 401 is a wrong password,
 * which token each call sends, and what a sign-in to a waiting account answers.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { authServer, tokenOf, type Answer } from '../test/authServer';
import { cancelDeletion, deleteAccount, eraseAccount, exchangeAuthCode, getLastGoogleEmail, login, setLastGoogleEmail } from './auth';
import { ApiError, setAccessToken } from './fetchUtils';

const WAITING = { deletionToken: 'f'.repeat(64), erasedAfter: '2031-01-05T12:00:00.000Z' };
const ME = { id: 41, email: 'marta.kowalska@example.org' };

afterEach(() => {
  setAccessToken(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('a sign-in to an account that waits to be erased', () => {
  it('answers that, by a password and by a provider’s code', async () => {
    authServer({ 'POST /login': [200, WAITING], 'POST /exchange-code': [200, WAITING] });
    await expect(login({ email: ME.email, password: 'long enough' })).resolves.toEqual(WAITING);
    await expect(exchangeAuthCode('c')).resolves.toEqual(WAITING);
  });
});

describe('deleteAccount', () => {
  it('leaves a wrong password’s 401 as the answer: nothing is renewed and nothing sent twice', async () => {
    setAccessToken(tokenOf(41));
    const calls = authServer({ 'GET /me': [200, ME], 'POST /delete-account': [401, { error: 'The password is incorrect.' }] });
    const over = vi.fn();
    window.addEventListener('auth:session-expired', over);
    await expect(deleteAccount('warsaw-1998')).rejects.toMatchObject({ status: 401, sentence: 'The password is incorrect.' });
    window.removeEventListener('auth:session-expired', over);
    expect(calls.map(call => call.route)).toEqual(['GET /me', 'POST /delete-account', 'GET /me']);
    expect(over).not.toHaveBeenCalled();
  });

  it('ends the session where another tab’s request came between the question and this one', async () => {
    setAccessToken(tokenOf(41));
    let calls: ReturnType<typeof authServer> = [];
    calls = authServer({
      get 'GET /me'(): Answer {
        return calls.some(call => call.route === 'POST /delete-account') ? [401, { error: 'Invalid or expired token' }] : [200, ME];
      },
      'POST /delete-account': [401, { error: 'Invalid or expired token' }],
    });
    const over = vi.fn();
    window.addEventListener('auth:session-expired', over);
    await expect(deleteAccount(undefined)).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener('auth:session-expired', over);
    expect(calls.map(call => call.route)).toEqual(['GET /me', 'POST /delete-account', 'GET /me', 'POST /refresh']);
    expect(over).toHaveBeenCalledTimes(1);
  });

  it('ends the session where another tab’s request has ended it, and never reads that as a wrong password', async () => {
    setAccessToken(tokenOf(41));
    const calls = authServer({});
    const over = vi.fn();
    window.addEventListener('auth:session-expired', over);
    await expect(deleteAccount('warsaw-1998')).rejects.toBeInstanceOf(ApiError);
    window.removeEventListener('auth:session-expired', over);
    expect(calls.map(call => call.route)).toEqual(['GET /me', 'POST /refresh']);
    expect(over).toHaveBeenCalledTimes(1);
  });

  it('sends no password for an account that has none', async () => {
    setAccessToken(tokenOf(41));
    const calls = authServer({ 'GET /me': [200, ME], 'POST /delete-account': [200, { erasedAfter: WAITING.erasedAfter }] });
    await expect(deleteAccount(undefined)).resolves.toEqual({ erasedAfter: WAITING.erasedAfter });
    expect(calls.at(-1)?.body).toEqual({});
  });
});

describe('the one-time token', () => {
  it('travels in the body alone', async () => {
    const calls = authServer({
      'POST /cancel-deletion': [200, { accessToken: tokenOf(41), user: ME }], 'POST /erase-account': [200, { erased: true }],
    });
    await cancelDeletion(WAITING.deletionToken);
    await eraseAccount(WAITING.deletionToken);
    expect(calls.map(call => call.body)).toEqual([{ deletionToken: WAITING.deletionToken }, { deletionToken: WAITING.deletionToken }]);
    expect(calls.some(call => call.url.includes(WAITING.deletionToken))).toBe(false);
  });

  it('is asked nothing more after a refusal, and the refusal does not repeat it', async () => {
    const calls = authServer({ 'POST /cancel-deletion': [401, { error: 'This choice has expired. Sign in again.' }] });
    const refused = await cancelDeletion(WAITING.deletionToken).then(() => null, (error: unknown) => error as ApiError);
    expect(calls.map(call => call.route)).toEqual(['POST /cancel-deletion']);
    expect(JSON.stringify([refused?.message, refused?.answer])).not.toContain(WAITING.deletionToken);
  });
});

it('leaves no sign-in address on the device once the account is erased', async () => {
  setLastGoogleEmail(ME.email);
  authServer({ 'POST /erase-account': [500, { error: 'no' }] });
  await expect(eraseAccount(WAITING.deletionToken)).rejects.toThrow();
  expect(getLastGoogleEmail()).toBe(ME.email);
  authServer({ 'POST /erase-account': [200, { erased: true }] });
  await eraseAccount(WAITING.deletionToken);
  expect(getLastGoogleEmail()).toBeNull();
});
