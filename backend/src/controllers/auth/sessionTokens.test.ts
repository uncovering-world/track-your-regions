/** The one-time tokens of a sign-in (#1176, ADR-0282): each taken once, within its time, from its own store alone. */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../services/authService.js', () => ({ REFRESH_TOKEN_EXPIRY_DAYS: 7 }));

import { authCodes, deletionTokens } from './sessionTokens.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const signIn = { userId: 7, signedInAt: 1 };

it.each([
  ['a provider’s code', () => authCodes.issue(signIn), (token: string) => authCodes.take(token), 60_000],
  ['a deletion token', () => deletionTokens.issue({ ...signIn, requestedAt: 'then', verifiedHash: 'a hash' }), (token: string) => deletionTokens.take(token), 600_000],
])('%s is taken once, and within its time', (_, issue, take, ttlMs) => {
  const token = issue();
  vi.advanceTimersByTime(ttlMs);
  expect(take(token)).toMatchObject(signIn);
  expect(take(token)).toBeNull();

  const late = issue();
  vi.advanceTimersByTime(ttlMs + 1);
  expect(take(late)).toBeNull();
});

it('neither opens the other’s door', () => {
  expect(deletionTokens.take(authCodes.issue(signIn))).toBeNull();
  expect(authCodes.take(deletionTokens.issue({ ...signIn, requestedAt: 'then', verifiedHash: 'a hash' }))).toBeNull();
});
