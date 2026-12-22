/**
 * The calls of an account that waits to be erased (#1176): what a sign-in to it
 * answers, and where the one-time token travels.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { authServer, tokenOf } from '../test/authServer';
import { cancelDeletion, eraseAccount, exchangeAuthCode, getLastGoogleEmail, login, setLastGoogleEmail } from './auth';
import { type ApiError, setAccessToken } from './fetchUtils';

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
