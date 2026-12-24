/**
 * The access tokens of an account asked to be deleted (#1176, ADR-0282): each
 * issued before the request is refused, one issued after it is not, and a
 * sign-in is told from a refresh by the claim only a sign-in's token carries.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { query, connect } = vi.hoisted(() => ({ query: vi.fn(), connect: vi.fn() }));
vi.mock('../db/index.js', () => ({ pool: { query, connect }, rollbackQuietly: vi.fn() }));

import { restoreTokenCuts } from './accessTokenCuts.js';
import { requestDeletion } from './accountDeletion.js';
import {
  ACCESS_TOKEN_MINUTES, generateAccessToken, generateTokenPair, refuseTokensIssuedBefore, signedInWithin, verifyAccessToken,
} from './authService.js';
import type { User } from '../types/auth.js';

const user = (id: number) => ({ id, uuid: `u-${id}`, role: 'user' }) as User;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-22T12:00:00.250Z') });
  query.mockReset();
});

afterEach(() => { vi.useRealTimers(); });

describe('a cut', () => {
  it('refuses the account’s tokens issued up to it, and no one else’s', () => {
    const before = generateAccessToken(user(71));
    const other = generateAccessToken(user(72));
    refuseTokensIssuedBefore(71, Date.now());
    expect(verifyAccessToken(before)).toBeNull();
    expect(verifyAccessToken(other)).not.toBeNull();
  });

  it('lets one issued later in the same second through, as after a deletion cancelled at once', () => {
    refuseTokensIssuedBefore(73, Date.now());
    vi.advanceTimersByTime(1);
    expect(verifyAccessToken(generateAccessToken(user(73)))).toMatchObject({ sub: 73 });
  });

  it('is read at boot as it was made, where a token from before it may still live', async () => {
    const before = generateAccessToken(user(74));
    const cut = new Date();
    vi.advanceTimersByTime(50);
    const since = generateAccessToken(user(74));
    query.mockResolvedValue({ rows: [{ user_id: 74, cut_at: cut }] });
    await restoreTokenCuts();
    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM access_token_cuts'), [new Date(Date.now() - ACCESS_TOKEN_MINUTES * 60_000)]);
    expect(verifyAccessToken(before)).toBeNull();
    expect(verifyAccessToken(since)).not.toBeNull();
  });

  describe('made by a request', () => {
    /** A client whose request finds the account, and whose COMMIT takes 50 ms and ends as `commit` says. */
    const requestCommits = (commit: () => void) => connect.mockResolvedValue({
      release: vi.fn(),
      query: vi.fn(async (sql: string) => {
        if (sql === 'COMMIT') { vi.advanceTimersByTime(50); commit(); }
        return { rows: sql.startsWith('UPDATE users') ? [{ requested_at: 'then', erased_after: new Date(), email: null }] : [] };
      }),
    });

    it('is of the moment the row was held, not of the commit', async () => {
      const before = generateAccessToken(user(77));
      let beside = '';
      requestCommits(() => { beside = generateAccessToken(user(77)); });
      await requestDeletion(77);
      expect(verifyAccessToken(before)).toBeNull();
      expect(verifyAccessToken(beside)).not.toBeNull();
    });

    it('is not made where the request is rolled back: the person stays signed in', async () => {
      const before = generateAccessToken(user(78));
      requestCommits(() => { throw new Error('the connection was lost'); });
      await expect(requestDeletion(78)).rejects.toThrow('the connection was lost');
      expect(verifyAccessToken(before)).not.toBeNull();
    });
  });
});

describe('a sign-in', () => {
  it('is fresh for as long as asked, and a token that names none never is', () => {
    const now = Date.now() / 1000;
    const signedIn = verifyAccessToken(generateAccessToken(user(75), now - 9 * 60))!;
    expect(signedInWithin(signedIn, 10)).toBe(true);
    expect(signedInWithin(signedIn, 8)).toBe(false);
    expect(signedInWithin(verifyAccessToken(generateAccessToken(user(75)))!, 10)).toBe(false);
    expect(signedInWithin(undefined, 10)).toBe(false);
  });
});

describe('a session’s two tokens', () => {
  it('are none where the account starts no session', async () => {
    query.mockResolvedValue({ rowCount: 0, rows: [] });
    expect(await generateTokenPair(user(76), null)).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
