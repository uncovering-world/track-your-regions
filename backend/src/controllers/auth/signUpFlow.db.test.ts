import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/emailService.js', () => ({ sendSignUpEmail: vi.fn(async () => {}), sendAccountExistsEmail: vi.fn(async () => {}) }));
// The first account of an empty database becomes its admin, whom no spec could then delete.
vi.mock('../../services/adminBootstrap.js', () => ({ maybePromoteToAdmin: vi.fn(async () => false) }));

import type { Route } from '../../api/route.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { initializePassport } from '../../auth/passport.js';
import { pool } from '../../db/index.js';
import { whileHeld } from '../../db/lockTesting.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { requestDeletion } from '../../services/accountDeletion.js';
import { maybePromoteToAdmin } from '../../services/adminBootstrap.js';
import { createUser, hashToken, verifyAccessToken, verifyRefreshToken } from '../../services/authService.js';
import { sendAccountExistsEmail, sendSignUpEmail } from '../../services/emailService.js';
import { deleteExpiredSignUpLinks, finishSignUp } from '../../services/signUpLinks.js';

/**
 * Signing up with an address (#3408, ADR-0310), through the declared routes
 * and against PostgreSQL: whoever opens the letter's link makes the account,
 * and nothing anybody typed before that opens it.
 */

const EMAIL = 'owner-3408@example.org';
const OWNERS = 'a password of the owner 3408';
const STRANGERS = 'a password of a stranger 3408';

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

/** Asks for a letter, and answers the token of the link it carries. */
async function linkFor(email = EMAIL): Promise<string> {
  await post('/register', { email });
  return vi.mocked(sendSignUpEmail).mock.calls.at(-1)![1];
}
const finish = (token: string, password = OWNERS, displayName = 'Olga Owner') => post('/finish-sign-up', { token, password, displayName });
const signIn = (password: string) => post('/login', { email: EMAIL, password });
const links = async () => (await pool.query<{ token_hash: string }>('SELECT token_hash FROM sign_up_links WHERE email = $1', [EMAIL])).rows.map(row => row.token_hash);
const accounts = async () => (await pool.query('SELECT display_name, auth_provider, email_verified FROM users WHERE email = $1', [EMAIL])).rows;
const DEAD = { status: 400, body: { error: 'This link has expired or was already used. Ask for a new one.', code: 'SIGN_UP_LINK_DEAD' }, cookies: {} };

/** Whether the list of breached passwords, which `fetch` stands for, holds the owner's. */
let breached = false;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM sign_up_links WHERE email = $1', [EMAIL]);
  await pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);
}

beforeEach(async () => {
  initializePassport();
  breached = false;
  const suffix = createHash('sha1').update(OWNERS).digest('hex').toUpperCase().slice(5);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(breached ? `${suffix}:41203` : '')));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await clear();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  await clear();
});

afterAll(async () => {
  vi.restoreAllMocks();
  await pool.end();
});

describe('signing up with an address', () => {
  it('gives a stranger who asked first nothing: only the password chosen by the link’s holder signs in', async () => {
    // What the sign-up form sent before the address was proven: a password is no part of the request now.
    await post('/register', { email: EMAIL, password: STRANGERS, displayName: 'Sven Stranger' });
    expect(await accounts()).toEqual([]);
    expect((await signIn(STRANGERS)).status).toBe(401);

    const token = await linkFor();
    const { status, body, cookies } = await finish(token);
    expect(status).toBe(200);
    expect(body.user).toMatchObject({ email: EMAIL, displayName: 'Olga Owner', authProvider: 'local', emailVerified: true, role: 'user' });
    expect(verifyAccessToken(body.accessToken as string)).toMatchObject({ sub: (body.user as { id: number }).id });
    expect(await verifyRefreshToken(cookies['tyr-refresh-token'])).not.toBeNull();

    expect((await signIn(STRANGERS)).status).toBe(401);
    expect((await signIn(OWNERS)).body).toHaveProperty('accessToken');
  });

  it('keeps the address in lower case and a hash of the link, and no account, until the link is used', async () => {
    const token = await linkFor('Owner-3408@Example.org');
    expect(await links()).toEqual([hashToken(token)]);
    expect(await accounts()).toEqual([]);
    const { rows: [{ hours }] } = await pool.query(`SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours FROM sign_up_links WHERE email = $1`, [EMAIL]);
    expect(hours).toBe(24);
  });

  it('says whose link it is, and uses nothing up by saying it', async () => {
    const token = await linkFor();
    for (let i = 0; i < 2; i += 1) expect(await post('/sign-up-link', { token })).toEqual({ status: 200, body: { email: EMAIL }, cookies: {} });
    expect((await finish(token)).status).toBe(200);
  });

  it('lets every letter’s link stand until one is used, which ends them all', async () => {
    const first = await linkFor();
    const second = await linkFor();
    expect(first).not.toBe(second);
    expect(await links()).toHaveLength(2);
    expect((await finish(first)).status).toBe(200);
    expect(await links()).toEqual([]);
    expect(await finish(second, STRANGERS)).toEqual(DEAD);
    expect((await signIn(STRANGERS)).status).toBe(401);
  });

  it('refuses a link used before, an unknown one and an expired one, and signs nobody in', async () => {
    const used = await linkFor();
    await finish(used);
    expect(await finish(used, STRANGERS)).toEqual(DEAD);
    expect(await post('/sign-up-link', { token: used })).toEqual(DEAD);
    expect(await finish('f'.repeat(64))).toEqual(DEAD);

    await clear();
    const expired = await linkFor();
    await pool.query(`UPDATE sign_up_links SET expires_at = now() - interval '1 second' WHERE email = $1`, [EMAIL]);
    expect(await post('/sign-up-link', { token: expired })).toEqual(DEAD);
    expect(await finish(expired)).toEqual(DEAD);
    expect(await accounts()).toEqual([]);
  });

  it('refuses a link that expired while its password was being hashed', async () => {
    const token = await linkFor();
    await pool.query(`UPDATE sign_up_links SET expires_at = now() - interval '1 second' WHERE email = $1`, [EMAIL]);
    expect(await finishSignUp({ token, displayName: 'Olga Owner', passwordHash: 'a hash' })).toEqual({ refused: 'dead link' });
    expect(await accounts()).toEqual([]);
  });

  it.each([['one link', false], ['two links', true]])('makes one account of two requests at once by %s', async (_by, two) => {
    const first = await linkFor();
    const second = two ? await linkFor() : first;
    const answers = await Promise.all([finish(first, OWNERS), finish(second, STRANGERS)]);
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 400]);
    expect(answers.find(answer => answer.status === 400)).toEqual(DEAD);
    expect(await accounts()).toHaveLength(1);
  });

  it('never fails either of two requests that meet in the database, whichever comes first', async () => {
    for (let round = 0; round < 15; round += 1) {
      const tokens = [await linkFor(), await linkFor()];
      const made = await Promise.all(tokens.map(token => finishSignUp({ token, displayName: 'Olga Owner', passwordHash: 'a hash' })));
      expect(made.map(one => ('user' in one ? 'made' : one.refused)).sort()).toEqual(['dead link', 'made']);
      await clear();
    }
  });

  it('makes a request wait for one that is using its link up, and refuses it then though another link stands', async () => {
    const mine = await linkFor();
    const other = await linkFor();
    const refused = await whileHeld(
      client => client.query('DELETE FROM sign_up_links WHERE token_hash = $1', [hashToken(mine)]),
      () => finishSignUp({ token: mine, displayName: 'Olga Owner', passwordHash: 'a hash' }),
    );
    expect(refused).toEqual({ refused: 'dead link' });
    expect(await accounts()).toEqual([]);
    expect(await links()).toEqual([hashToken(other)]);
  });

  it('refuses a breached password by its count, and leaves the link good', async () => {
    const token = await linkFor();
    breached = true;
    const { status, body } = await finish(token);
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This password has appeared in 41,203 data breaches. Please choose a different password.' });
    expect(await accounts()).toEqual([]);
    breached = false;
    expect((await finish(token)).status).toBe(200);
  });

  it('refuses an address a provider’s sign-in took meanwhile, and leaves that account as it is', async () => {
    const token = await linkFor();
    await createUser({ email: EMAIL, displayName: 'Olga by Google', authProvider: 'google', providerId: 'g-3408' });
    expect(await finish(token)).toEqual({
      status: 409, body: { error: 'There is already an account with this address. Sign in to it.' }, cookies: {},
    });
    expect(await accounts()).toEqual([{ display_name: 'Olga by Google', auth_provider: 'google', email_verified: true }]);
    expect(await links()).toEqual([hashToken(token)]);
  });

  it('gives the new account the role the first admin’s rule raised, in the session too', async () => {
    vi.mocked(maybePromoteToAdmin).mockImplementationOnce(async (id, email, verified) => {
      expect([email, verified]).toEqual([EMAIL, true]);
      await pool.query(`UPDATE users SET role = 'curator' WHERE id = $1`, [id]);
      return true;
    });
    const { body } = await finish(await linkFor());
    expect(body.user).toMatchObject({ role: 'curator' });
    expect(verifyAccessToken(body.accessToken as string)).toMatchObject({ role: 'curator' });
  });

  it('signs the person in where that rule could not be asked', async () => {
    vi.mocked(maybePromoteToAdmin).mockRejectedValueOnce(new Error('connection lost'));
    expect((await finish(await linkFor())).body).toHaveProperty('accessToken');
  });
});

describe('what asking to sign up answers', () => {
  const SAME = { status: 200, body: { message: 'Check your email' }, cookies: {} };
  const letters = () => [vi.mocked(sendSignUpEmail).mock.calls.length, vi.mocked(sendAccountExistsEmail).mock.calls.length];

  it('is the same for a free address and for one an account of any kind holds, with one letter each', async () => {
    expect(await post('/register', { email: EMAIL })).toEqual(SAME);
    expect(letters()).toEqual([1, 0]);
    await clear();
    vi.clearAllMocks();

    const { id } = await createUser({ email: EMAIL, displayName: 'Olga', passwordHash: 'a hash', authProvider: 'local' });
    expect(await post('/register', { email: 'OWNER-3408@example.org' })).toEqual(SAME);
    expect(letters()).toEqual([0, 1]);
    await pool.query(`UPDATE users SET auth_provider = 'google', provider_id = 'g-3408', password_hash = NULL WHERE id = $1`, [id]);
    expect(await post('/register', { email: EMAIL })).toEqual(SAME);
    expect(letters()).toEqual([0, 2]);
    await requestDeletion(id);
    expect(await post('/register', { email: EMAIL })).toEqual(SAME);
    expect(letters()).toEqual([0, 3]);
    expect(await links()).toEqual([]);
  });

  it('is the same where the letter cannot be sent, to either', async () => {
    vi.mocked(sendSignUpEmail).mockRejectedValueOnce(new Error('550'));
    expect(await post('/register', { email: EMAIL })).toEqual(SAME);
    await createUser({ email: EMAIL, displayName: 'Olga', passwordHash: 'a hash', authProvider: 'local' });
    vi.mocked(sendAccountExistsEmail).mockRejectedValueOnce(new Error('550'));
    expect(await post('/register', { email: EMAIL })).toEqual(SAME);
  });
});

it('forgets the address of a sign-up nobody finished once its links have expired', async () => {
  const live = await linkFor();
  const old = await linkFor();
  await pool.query('UPDATE sign_up_links SET expires_at = now() WHERE token_hash = $1', [hashToken(old)]);
  await deleteExpiredSignUpLinks();
  expect(await links()).toEqual([hashToken(live)]);
});
