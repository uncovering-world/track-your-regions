import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/emailService.js', () => ({
  sendPasswordResetEmail: vi.fn(async () => {}), sendNoPasswordEmail: vi.fn(async () => {}), sendNoAccountEmail: vi.fn(async () => {}),
}));

import { initializePassport } from '../../auth/passport.js';
import { pool } from '../../db/index.js';
import { whileHeld } from '../../db/lockTesting.js';
import { requestDeletion, waitingAccount } from '../../services/accountDeletion.js';
import { changePasswordFrom, deleteExpiredResetLinks, resetPasswordByLink } from '../../services/accountPassword.js';
import {
  createRefreshToken, createUser, findUserById, generateAccessToken, getPasswordHash, hashPassword, hashToken,
  rotateRefreshToken, verifyAccessToken, verifyRefreshToken,
} from '../../services/authService.js';
import { sendNoAccountEmail, sendNoPasswordEmail, sendPasswordResetEmail } from '../../services/emailService.js';
import { post } from './authFlowTesting.js';
import { authCodes } from './sessionTokens.js';

/**
 * A forgotten password (#640), through the declared routes and against
 * PostgreSQL: the letter's link changes the password once, ends what was issued
 * under the old one, and tells nobody else that there is an account.
 */

const EMAIL = 'forgot-640@example.org';
const SOMEBODY = 'somebody-640@example.org';
const NOBODY = 'nobody-640@example.org';
const OLD = 'the password forgotten 640';
const NEW = 'a password chosen again 640';
const OTHER = 'another password chosen 640';
const DEAD = { status: 400, body: { error: 'This link has expired or was already used. Ask for a new one.', code: 'PASSWORD_RESET_LINK_DEAD' }, cookies: {} };
const CHANGED = { status: 200, body: { message: 'Your password is changed. Sign in with the new one.' }, cookies: {} };

let oldHash: string;
let traveller: number;
let somebody: number;
/** Whether the list of breached passwords, which `fetch` stands for, holds the new one. */
let breached = false;

/** Asks for a letter, and answers the token of the link it carries. */
async function linkFor(email = EMAIL): Promise<string> {
  await post('/forgot-password', { email });
  return vi.mocked(sendPasswordResetEmail).mock.calls.at(-1)![1];
}
const reset = (token: string, password = NEW) => post('/reset-password', { token, password });
const signIn = (password: string) => post('/login', { email: EMAIL, password });
const links = async (userId = traveller) => (await pool.query<{ token_hash: string }>(
  'SELECT token_hash FROM password_reset_links WHERE user_id = $1 ORDER BY created_at', [userId],
)).rows.map(row => row.token_hash);
const expire = (token: string) => pool.query('UPDATE password_reset_links SET expires_at = now() WHERE token_hash = $1', [hashToken(token)]);
const accessToken = async (userId = traveller) => generateAccessToken((await findUserById(userId))!);
const cuts = async () => (await pool.query('SELECT 1 FROM access_token_cuts WHERE user_id = $1', [traveller])).rowCount;
const live = async () => (await pool.query('SELECT 1 FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL', [traveller])).rowCount;
async function clear(): Promise<void> {
  await pool.query('DELETE FROM access_token_cuts WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1))', [[EMAIL, SOMEBODY, NOBODY]]);
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [[EMAIL, SOMEBODY, NOBODY]]);
}

beforeEach(async () => {
  initializePassport();
  breached = false;
  const suffix = createHash('sha1').update(NEW).digest('hex').toUpperCase().slice(5);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(breached ? `${suffix}:41203` : '')));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await clear();
  oldHash ??= await hashPassword(OLD);
  traveller = (await createUser({ email: EMAIL, displayName: 'Fay Forgot', passwordHash: oldHash, authProvider: 'local' })).id;
  somebody = (await createUser({ email: SOMEBODY, displayName: 'Sam Somebody', passwordHash: 'a hash', authProvider: 'local' })).id;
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

describe('choosing another password by a letter’s link', () => {
  it('lets the new password in and the old one out, ends every session of the account, and starts none', async () => {
    const [laptop, phone] = [await createRefreshToken(traveller), await createRefreshToken(traveller)];
    const others = await createRefreshToken(somebody);

    expect(await reset(await linkFor('Forgot-640@Example.org'))).toEqual(CHANGED);

    expect((await signIn(OLD)).status).toBe(401);
    for (const token of [laptop, phone]) expect(await verifyRefreshToken(token!)).toBeNull();
    expect(await verifyRefreshToken(others!)).toMatchObject({ userId: somebody });
    expect(await live()).toBe(0);
    expect((await signIn(NEW)).body).toHaveProperty('accessToken');
  });

  it('refuses at once every access token the account was given, and lets the next sign-in’s through', async () => {
    const [before, others] = [await accessToken(), await accessToken(somebody)];
    expect(verifyAccessToken(before)).not.toBeNull();
    await reset(await linkFor());
    expect(verifyAccessToken(before)).toBeNull();
    // For the next start of the server too, written with the password.
    expect(await cuts()).toBe(1);
    expect(verifyAccessToken(others)).not.toBeNull();
    expect(verifyAccessToken((await signIn(NEW)).body.accessToken as string)).toMatchObject({ sub: traveller });
  });

  it('leaves the access tokens where nothing was changed', async () => {
    const before = await accessToken();
    expect(await resetPasswordByLink('f'.repeat(64), 'a hash')).toBe(false);
    expect(verifyAccessToken(before)).not.toBeNull();
    expect(await cuts()).toBe(0);
  });

  it('answers a sign-in by the old password under way beside it as a wrong password, and starts nothing', async () => {
    const answer = await whileHeld(
      client => client.query(`UPDATE users SET password_hash = 'chosen' WHERE id = $1`, [traveller]),
      () => signIn(OLD),
    );
    expect(answer).toEqual({ status: 401, body: { error: 'Invalid email or password' }, cookies: {} });
    expect(await live()).toBe(0);
  });

  it('leaves no session that a refresh beside it renewed', async () => {
    for (let round = 0; round < 15; round += 1) {
      const [token, session] = [await linkFor(), (await createRefreshToken(traveller))!];
      await Promise.all([rotateRefreshToken(session), resetPasswordByLink(token, `hash ${round}`)]);
      expect(await live()).toBe(0);
    }
  });

  it('keeps a hash of the link, for an hour', async () => {
    const token = await linkFor();
    expect(await links()).toEqual([hashToken(token)]);
    const { rows: [{ minutes }] } = await pool.query('SELECT round(extract(epoch FROM expires_at - now()) / 60)::int AS minutes FROM password_reset_links WHERE user_id = $1', [traveller]);
    expect(minutes).toBe(60);
  });

  it('says whose link it is, and uses nothing up by saying it', async () => {
    const token = await linkFor();
    for (let i = 0; i < 2; i += 1) expect(await post('/password-reset-link', { token })).toEqual({ status: 200, body: { email: EMAIL }, cookies: {} });
    expect(await reset(token)).toEqual(CHANGED);
  });

  it('lets every letter’s link stand until one is used, which ends those of its account alone', async () => {
    const first = await linkFor();
    const second = await linkFor();
    const others = await linkFor(SOMEBODY);
    expect(await links()).toHaveLength(2);
    expect(await reset(first)).toEqual(CHANGED);
    expect(await links()).toEqual([]);
    expect(await reset(second, OTHER)).toEqual(DEAD);
    expect((await signIn(NEW)).status).toBe(200);
    expect(await links(somebody)).toEqual([hashToken(others)]);
  });

  it('refuses a link used before, an unknown one and an expired one, and leaves the password', async () => {
    const used = await linkFor();
    await reset(used);
    const expired = await linkFor();
    await expire(expired);
    const held = await getPasswordHash(traveller);
    for (const token of [used, 'f'.repeat(64), expired]) {
      expect(await post('/password-reset-link', { token })).toEqual(DEAD);
      expect(await reset(token, OTHER)).toEqual(DEAD);
      // As where it ended while the password was being hashed.
      expect(await resetPasswordByLink(token, 'a hash')).toBe(false);
    }
    expect(await getPasswordHash(traveller)).toBe(held);
  });

  it.each([['one link', false], ['two links', true]])('changes it once for two requests at once by %s', async (_by, two) => {
    const first = await linkFor();
    const second = two ? await linkFor() : first;
    const answers = await Promise.all([reset(first, NEW), reset(second, OTHER)]);
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 400]);
    expect(answers.find(answer => answer.status === 400)).toEqual(DEAD);
    const [kept, refused] = answers[0].status === 200 ? [NEW, OTHER] : [OTHER, NEW];
    expect((await signIn(kept)).status).toBe(200);
    expect((await signIn(refused)).status).toBe(401);
  });

  it('never fails either of two requests that meet in the database, whichever comes first', async () => {
    for (let round = 0; round < 15; round += 1) {
      const tokens = [await linkFor(), await linkFor()];
      const changed = await Promise.all(tokens.map(token => resetPasswordByLink(token, `hash ${round}`)));
      expect(changed.sort()).toEqual([false, true]);
    }
  });

  it('makes a link wait for a change of the password under way, and refuses it then', async () => {
    const token = await linkFor();
    const changed = await whileHeld(async (client) => {
      await client.query(`UPDATE users SET password_hash = 'chosen first' WHERE id = $1`, [traveller]);
      await client.query('DELETE FROM password_reset_links WHERE user_id = $1', [traveller]);
    }, () => resetPasswordByLink(token, 'chosen second'));
    expect(changed).toBe(false);
    expect(await getPasswordHash(traveller)).toBe('chosen first');
  });

  it('refuses a breached password by its count, and leaves the link good', async () => {
    const token = await linkFor();
    breached = true;
    expect(await reset(token)).toMatchObject({
      status: 400, body: { error: 'This password has appeared in 41,203 data breaches. Please choose a different password.' },
    });
    expect(await getPasswordHash(traveller)).toBe(oldHash);
    breached = false;
    expect(await reset(token)).toEqual(CHANGED);
  });

  it('changes the password of an account that waits to be erased, and leaves the deletion standing', async () => {
    const before = await linkFor();
    const asked = (await requestDeletion(traveller))!;
    // A link sent before the request works on, and one can still be asked for.
    expect(await links()).toEqual([hashToken(before)]);
    const token = await linkFor();
    expect(token).not.toBe(before);
    expect(await reset(before)).toEqual(CHANGED);
    expect(await reset(token)).toEqual(DEAD);

    const { body, cookies } = await signIn(NEW);
    expect(body).toEqual({ erasedAfter: asked.erasedAfter.toISOString(), deletionToken: expect.any(String) });
    expect(cookies).toEqual({});
  });
});

describe('the choice a sign-in gave while the account waits to be erased', () => {
  const choice = async (password: string) => (await signIn(password)).body.deletionToken as string;

  it.each(['/cancel-deletion', '/erase-account'])('does nothing by %s once the password it was given to is replaced', async (route) => {
    await requestDeletion(traveller);
    const strangers = await choice(OLD);
    await reset(await linkFor());
    expect(await post(route, { deletionToken: strangers })).toEqual({ status: 401, body: { error: 'This choice has expired. Sign in again.' }, cookies: {} });
    expect(await waitingAccount(traveller)).not.toBeNull();
    expect(await live()).toBe(0);
  });

  it('works by the new password', async () => {
    await requestDeletion(traveller);
    await reset(await linkFor());
    const kept = await post('/cancel-deletion', { deletionToken: await choice(NEW) });
    expect(verifyAccessToken(kept.body.accessToken as string)).toMatchObject({ sub: traveller });
    await requestDeletion(traveller);
    expect((await post('/erase-account', { deletionToken: await choice(NEW) })).body).toEqual({ erased: true });
  });

  it('works on where a provider made the sign-in, which no password is part of', async () => {
    await requestDeletion(traveller);
    const { body: { deletionToken } } = await post('/exchange-code', { code: authCodes.issue({ userId: traveller, signedInAt: Date.now() / 1000 }) });
    await reset(await linkFor());
    expect((await post('/cancel-deletion', { deletionToken })).status).toBe(200);
  });
});

describe('what asking for a new password answers', () => {
  const SAME = { status: 200, body: { message: 'Check your email' }, cookies: {} };
  const LETTERS = [sendPasswordResetEmail, sendNoPasswordEmail, sendNoAccountEmail];
  const signsInWithGoogle = () => pool.query(`UPDATE users SET auth_provider = 'google', provider_id = 'g-640', password_hash = NULL WHERE id = $1`, [traveller]);
  const CASES: [string, string, () => Promise<unknown>, (typeof LETTERS)[number], unknown[]][] = [
    ['an account with a password', EMAIL, async () => {}, sendPasswordResetEmail, [EMAIL, expect.stringMatching(/^[0-9a-f]{64}$/)]],
    ['an account that waits to be erased', EMAIL, () => requestDeletion(traveller), sendPasswordResetEmail, [EMAIL, expect.stringMatching(/^[0-9a-f]{64}$/)]],
    ['an account that signs in with Google', EMAIL, signsInWithGoogle, sendNoPasswordEmail, [EMAIL, 'google']],
    ['no account', NOBODY, async () => {}, sendNoAccountEmail, [NOBODY]],
  ];

  it.each(CASES)('is the same for %s, with one letter that says which it is', async (_who, email, given, letter, says) => {
    await given();
    expect(await post('/forgot-password', { email })).toEqual(SAME);
    expect(LETTERS.map(send => vi.mocked(send).mock.calls)).toEqual(LETTERS.map(send => (send === letter ? [says] : [])));
    expect(await links()).toHaveLength(letter === sendPasswordResetEmail ? 1 : 0);
  });

  it.each(CASES)('is the same for %s where the letter cannot be sent', async (_who, email, given, letter) => {
    await given();
    vi.mocked(letter).mockRejectedValueOnce(new Error('550'));
    expect(await post('/forgot-password', { email })).toEqual(SAME);
  });
});

describe('a password changed in the account area', () => {
  const change = (currentPassword: string) => post('/change-password', { currentPassword, newPassword: NEW }, { id: traveller });

  it('ends the links in the mailbox and every other session, and leaves this one signed in', async () => {
    const elsewhere = await createRefreshToken(traveller);
    const access = await accessToken();
    const token = await linkFor();
    const { status, cookies } = await change(OLD);
    expect(status).toBe(200);
    expect(await reset(token, OTHER)).toEqual(DEAD);
    expect(await verifyRefreshToken(elsewhere!)).toBeNull();
    expect(await verifyRefreshToken(cookies['tyr-refresh-token'])).toMatchObject({ userId: traveller });
    expect((await signIn(NEW)).status).toBe(200);
    // A device's access token works until it expires: only a letter's link cuts it.
    expect(verifyAccessToken(access)).not.toBeNull();
  });

  it('changes nothing for a wrong current password', async () => {
    const token = await linkFor();
    expect(await change('not the password')).toEqual({ status: 401, body: { error: 'Current password is incorrect' }, cookies: {} });
    expect(await links()).toEqual([hashToken(token)]);
  });

  it('does not undo a reset made while it was under way, by whoever knew the old password', async () => {
    await reset(await linkFor());
    const chosen = await getPasswordHash(traveller);
    const signedIn = await createRefreshToken(traveller);
    expect(await changePasswordFrom(traveller, oldHash, 'a stranger’s hash')).toBe(false);
    expect(await getPasswordHash(traveller)).toBe(chosen);
    expect(await verifyRefreshToken(signedIn!)).toMatchObject({ userId: traveller });
  });
});

it('forgets the links nobody used once they have expired', async () => {
  const live = await linkFor();
  await expire(await linkFor());
  await deleteExpiredResetLinks();
  expect(await links()).toEqual([hashToken(live)]);
});
