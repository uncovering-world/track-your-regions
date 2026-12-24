import passport from 'passport';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/emailService.js', () => ({ sendSignUpEmail: vi.fn(async () => {}), sendAccountExistsEmail: vi.fn(async () => {}), sendDeletionEmail: vi.fn(async () => {}) }));

import type { Route } from '../../api/route.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { configureGoogleStrategy } from '../../auth/strategies/google.js';
import { pool } from '../../db/index.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { cancelDeletion, eraseAccount, requestDeletion } from '../../services/accountDeletion.js';
import {
  findUserByEmail, findUserById, hashPassword, hashToken, verifyAccessToken, verifyRefreshToken,
} from '../../services/authService.js';
import { sendAccountExistsEmail, sendSignUpEmail } from '../../services/emailService.js';
import { initializePassport } from '../../auth/passport.js';
import { authCodes } from './sessionTokens.js';

/**
 * Every way into an account that waits to be erased (#1176, ADR-0282), through
 * the declared routes and against PostgreSQL: the password, a provider's code,
 * a sign-up link, a sign-up with the same address and a provider that
 * was never linked. None starts a session, and the two that prove who asks
 * answer with the choice to keep the account or erase it.
 */

const UUID = '00000000-0000-4000-8000-000000117611';
const EMAIL = 'waits-117611@example.org';
const PASSWORD = 'a long enough password 1176';

let traveller: number;

interface Answer { status: number; body: Record<string, unknown>; cookies: Record<string, string> }

async function post(path: string, body: unknown): Promise<Answer> {
  const given: Answer = { status: 200, body: {}, cookies: {} };
  const res = {
    status(code: number) { given.status = code; return res; },
    json(value: Record<string, unknown>) { given.body = value; return res; },
    cookie(name: string, value: string) { given.cookies[name] = value; return res; },
    clearCookie() { return res; },
  };
  const route: Route = routeAt(authRoutes, path, 'post');
  // The login reads the body from the request, as passport's strategy does.
  const direct = path === '/login' ? { ...route, handler: (input: never) => route.handler(input, { req: { body } as never, res: res as never }) } : route;
  await answerRoute(direct as Route, { body }, res);
  return given;
}

const signIn = (password = PASSWORD) => post('/login', { email: EMAIL, password });
const code = (userId = traveller) => authCodes.issue({ userId, signedInAt: Date.now() / 1000 });
const sessions = async () => (await pool.query('SELECT 1 FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL', [traveller])).rowCount;

beforeEach(async () => {
  initializePassport();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, email, display_name, auth_provider, email_verified, password_hash)
     VALUES ($1, $2, 'Waits 1176', 'local', true, $3) RETURNING id`,
    [UUID, EMAIL, await hashPassword(PASSWORD)],
  );
  traveller = rows[0].id;
});

afterEach(async () => {
  vi.clearAllMocks();
  await pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await pool.end();
});

describe('signing in while the account waits to be erased', () => {
  it('starts no session by the right password, and answers the date and the choice', async () => {
    const asked = (await requestDeletion(traveller))!;
    const { status, body, cookies } = await signIn();
    expect(status).toBe(200);
    expect(body).toEqual({ erasedAfter: asked.erasedAfter.toISOString(), deletionToken: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(cookies).toEqual({});
    expect(await sessions()).toBe(0);
  });

  it('says nothing of the deletion to a wrong password', async () => {
    await requestDeletion(traveller);
    expect(await signIn('a wrong password')).toEqual({ status: 401, body: { error: 'Invalid email or password' }, cookies: {} });
  });

  it('keeps the account with that token, once, and the session it starts works', async () => {
    await requestDeletion(traveller);
    const { body: { deletionToken } } = await signIn();

    const kept = await post('/cancel-deletion', { deletionToken });
    expect(kept.body).toMatchObject({ user: { id: traveller } });
    expect(verifyAccessToken(kept.body.accessToken as string)).toMatchObject({ sub: traveller });
    expect(await verifyRefreshToken(kept.cookies['tyr-refresh-token'])).toMatchObject({ userId: traveller });

    expect((await post('/cancel-deletion', { deletionToken })).status).toBe(401);
    expect((await signIn()).body).toHaveProperty('accessToken');
  });

  it('erases the account with that token at once, and the address registers again', async () => {
    await requestDeletion(traveller);
    const { body: { deletionToken } } = await signIn();

    expect((await post('/erase-account', { deletionToken })).body).toEqual({ erased: true });
    expect(await findUserById(traveller)).toBeNull();
    expect((await post('/erase-account', { deletionToken })).status).toBe(401);
    expect((await signIn()).status).toBe(401);
  });

  it('gives a token that is no access token, and that an earlier request’s cannot stand in for', async () => {
    const first = (await requestDeletion(traveller))!;
    const { body: { deletionToken } } = await signIn();
    expect(verifyAccessToken(deletionToken as string)).toBeNull();

    await cancelDeletion(traveller, first.requestedAt);
    await requestDeletion(traveller);
    expect((await post('/erase-account', { deletionToken })).status).toBe(401);
    expect(await findUserById(traveller)).not.toBeNull();
  });

  it('answers a provider’s code the same way, one already under way when the request was made included', async () => {
    const underWay = code();
    await requestDeletion(traveller);
    for (const provided of [underWay, code()]) {
      const { body, cookies } = await post('/exchange-code', { code: provided });
      expect(Object.keys(body).sort()).toEqual(['deletionToken', 'erasedAfter']);
      expect(cookies).toEqual({});
    }
    expect(await sessions()).toBe(0);
  });

  it('refuses the code of an account erased since', async () => {
    const underWay = code();
    const asked = (await requestDeletion(traveller))!;
    await eraseAccount(traveller, asked.requestedAt);
    expect((await post('/exchange-code', { code: underWay })).status).toBe(401);
  });
});

describe('the other ways in while the account waits', () => {
  it('a sign-up link from before the account was made signs nobody in, and changes nothing', async () => {
    const token = 'e'.repeat(64);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('')));
    await pool.query(`INSERT INTO sign_up_links (token_hash, email, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [hashToken(token), EMAIL]);
    try {
      const asked = (await requestDeletion(traveller))!;
      const { status, cookies } = await post('/finish-sign-up', { token, password: 'another password 1176', displayName: 'Somebody' });
      expect(status).toBe(409);
      expect(cookies).toEqual({});
      expect((await signIn()).body).toMatchObject({ erasedAfter: asked.erasedAfter.toISOString() });
    } finally {
      vi.unstubAllGlobals();
      await pool.query('DELETE FROM sign_up_links WHERE email = $1', [EMAIL]);
    }
  });

  it('a sign-up with the same address answers as for any taken one, and changes nothing', async () => {
    const asked = (await requestDeletion(traveller))!;
    const { body } = await post('/register', { email: EMAIL });
    expect(body).toEqual({ message: 'Check your email' });
    expect(sendSignUpEmail).not.toHaveBeenCalled();
    expect(sendAccountExistsEmail).toHaveBeenCalledWith(EMAIL);
    expect((await findUserByEmail(EMAIL))!.displayName).toBe('Waits 1176');
    expect((await signIn()).body).toMatchObject({ erasedAfter: asked.erasedAfter.toISOString() });
  });

  it('a provider that proves the same address signs in to that account, links nothing and makes no second one', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'fixture');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'fixture');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    configureGoogleStrategy();
    vi.unstubAllEnvs();
    await requestDeletion(traveller);
    const strategy = (passport as unknown as { _strategy(name: string): { _verify(...args: unknown[]): void } })._strategy('google');
    const found = await new Promise<{ id: number }>((resolve, reject) => {
      strategy._verify('', '', { id: 'g-117611', emails: [{ value: EMAIL, verified: true }] }, (err: unknown, user: { id: number }) => (err ? reject(err) : resolve(user)));
    });
    expect(found.id).toBe(traveller);
    expect((await pool.query('SELECT 1 FROM user_auth_providers WHERE user_id = $1', [traveller])).rowCount).toBe(0);
    expect(Object.keys((await post('/exchange-code', { code: code(found.id) })).body)).toContain('deletionToken');
  });
});
