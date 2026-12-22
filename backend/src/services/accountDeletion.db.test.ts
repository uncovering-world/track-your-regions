import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../db/index.js';
import { whileHeld } from '../db/lockTesting.js';
import {
  cancelDeletion, eraseAccount, eraseDueAccounts, LastAdminError, requestDeletion, waitingAccount,
} from './accountDeletion.js';
import {
  createRefreshToken, createVerificationToken, findUserById, generateAccessToken, rotateRefreshToken, verifyAccessToken, verifyRefreshToken,
} from './authService.js';

/**
 * An account asked to be deleted (#1176, ADR-0282), against PostgreSQL: what
 * the request ends, what a session starting beside it finds, who the last
 * admin is, and what the erasure takes when an account is cancelled, fails or
 * is erased twice at the same moment.
 */

const uuidOf = (n: number): string => `00000000-0000-4000-8000-000000${n}`;
const TRAVELLER = uuidOf(117601);
const OTHER = uuidOf(117602);
const ADMIN = uuidOf(117603);
const SECOND_ADMIN = uuidOf(117604);
const EVERYONE = [TRAVELLER, OTHER, ADMIN, SECOND_ADMIN];

/** The accounts of the database that administer it before the spec: set aside, since who is last is what it asks. */
let otherAdmins: number[] = [];

async function account(uuid: string, name: string, role = 'user', passwordHash: string | null = 'a hash'): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, email, email_verified, role, password_hash)
     VALUES ($1, $2, $3, true, $4, $5) RETURNING id`,
    [uuid, name, `${uuid}@example.org`, role, passwordHash],
  );
  return rows[0].id;
}

async function clear(): Promise<void> {
  // With no way to sign in none of them administers, so the last of them goes too.
  await pool.query('DELETE FROM access_token_cuts WHERE user_id IN (SELECT id FROM users WHERE uuid = ANY($1))', [EVERYONE]);
  await pool.query('DELETE FROM user_auth_providers WHERE user_id IN (SELECT id FROM users WHERE uuid = ANY($1))', [EVERYONE]);
  await pool.query('UPDATE users SET password_hash = NULL WHERE uuid = ANY($1)', [EVERYONE]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1)', [EVERYONE]);
}

const backdate = (id: number, days: number, hours = 0) =>
  pool.query('UPDATE users SET deletion_requested_at = now() - make_interval(hours => $2) WHERE id = $1', [id, days * 24 + hours]);

const liveTokens = async (id: number): Promise<number> => (await pool.query(
  'SELECT 1 FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()', [id],
)).rowCount ?? 0;

let traveller: number;
let other: number;

beforeAll(async () => {
  await clear();
});

beforeEach(async () => {
  traveller = await account(TRAVELLER, 'Traveller 1176');
  other = await account(OTHER, 'Other 1176');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await clear();
});

afterAll(async () => {
  await pool.end();
});

describe('asking for an account to be deleted', () => {
  it('ends every session and verification link, and names the moment 14 days later', async () => {
    const refresh = await createRefreshToken(traveller);
    const otherRefresh = await createRefreshToken(other);
    await createVerificationToken(traveller);
    const access = generateAccessToken((await findUserById(traveller))!);
    const otherAccess = generateAccessToken((await findUserById(other))!);
    const before = Date.now();

    const asked = await requestDeletion(traveller);

    expect(asked).toMatchObject({ email: `${TRAVELLER}@example.org` });
    expect(Math.abs(asked!.erasedAfter.getTime() - before - 14 * 86_400_000)).toBeLessThan(60_000);
    expect(await verifyRefreshToken(refresh!)).toBeNull();
    expect(verifyAccessToken(access)).toBeNull();
    expect((await pool.query('SELECT 1 FROM email_verification_tokens WHERE user_id = $1', [traveller])).rowCount).toBe(0);
    expect(await verifyRefreshToken(otherRefresh!)).not.toBeNull();
    expect(verifyAccessToken(otherAccess)).not.toBeNull();
    expect(await waitingAccount(traveller)).toMatchObject({ requestedAt: asked!.requestedAt });
  });

  it('starts no session from then on, by a sign-in or a refresh', async () => {
    await requestDeletion(traveller);
    expect(await createRefreshToken(traveller)).toBeNull();
    expect(await liveTokens(traveller)).toBe(0);
  });

  it('asks once: a second request keeps the first one’s date', async () => {
    const first = await requestDeletion(traveller);
    expect(await requestDeletion(traveller)).toBeNull();
    expect((await waitingAccount(traveller))!.requestedAt).toBe(first!.requestedAt);
  });

  it('ends nothing where another request asked first: a session it finds is one a cancellation started', async () => {
    await requestDeletion(traveller);
    await pool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'after-1176', now() + interval '7 days')`, [traveller],
    );
    await createVerificationToken(traveller);
    expect(await requestDeletion(traveller)).toBeNull();
    expect(await liveTokens(traveller)).toBe(1);
    expect((await pool.query('SELECT 1 FROM email_verification_tokens WHERE user_id = $1', [traveller])).rowCount).toBe(1);
  });

  it('lets a refresh under way beside the request start nothing', async () => {
    const refresh = (await createRefreshToken(traveller))!;
    const rotated = await whileHeld(
      (client) => client.query('UPDATE users SET deletion_requested_at = now() WHERE id = $1', [traveller]),
      () => rotateRefreshToken(refresh),
    );
    expect(rotated).toBeNull();
    expect(await liveTokens(traveller)).toBe(0);
  });

  it('revokes the session a sign-in started just before it', async () => {
    await whileHeld(async (client) => {
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR SHARE', [traveller]);
      await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'beside-1176', now() + interval '7 days')`, [traveller],
      );
    }, () => requestDeletion(traveller));
    expect(await liveTokens(traveller)).toBe(0);
  });
});

describe('the last admin', () => {
  let admin: number;

  beforeEach(async () => {
    admin = await account(ADMIN, 'Admin 1176', 'admin');
    otherAdmins = (await pool.query<{ id: number }>(
      `UPDATE users SET role = 'user' WHERE role = 'admin' AND uuid <> ALL($1) RETURNING id`, [EVERYONE],
    )).rows.map((row) => row.id);
  });

  afterEach(async () => {
    await pool.query(`UPDATE users SET role = 'admin' WHERE id = ANY($1)`, [otherAdmins]);
  });

  it('is refused, and keeps the session they asked in', async () => {
    const refresh = await createRefreshToken(admin);
    await expect(requestDeletion(admin)).rejects.toBeInstanceOf(LastAdminError);
    expect(await waitingAccount(admin)).toBeNull();
    expect(await verifyRefreshToken(refresh!)).not.toBeNull();
  });

  it('is neither demoted nor deleted by hand', async () => {
    await expect(pool.query(`UPDATE users SET role = 'curator' WHERE id = $1`, [admin])).rejects.toMatchObject({ constraint: 'keep_one_admin' });
    await expect(pool.query('DELETE FROM users WHERE id = $1', [admin])).rejects.toMatchObject({ constraint: 'keep_one_admin' });
  });

  it('is last beside an admin nobody can sign in as, by an unverified address included, and beside one waiting to be erased', async () => {
    const second = await account(SECOND_ADMIN, 'Second admin 1176', 'admin', null);
    await expect(requestDeletion(admin)).rejects.toBeInstanceOf(LastAdminError);

    await pool.query('UPDATE users SET password_hash = $2, email_verified = false WHERE id = $1', [second, 'a hash']);
    await expect(requestDeletion(admin)).rejects.toBeInstanceOf(LastAdminError);

    await pool.query('UPDATE users SET email_verified = true WHERE id = $1', [second]);
    expect(await requestDeletion(second)).not.toBeNull();
    await expect(requestDeletion(admin)).rejects.toBeInstanceOf(LastAdminError);
  });

  it('counts an admin who signs in through a linked provider', async () => {
    const second = await account(SECOND_ADMIN, 'Second admin 1176', 'admin', null);
    await pool.query(`INSERT INTO user_auth_providers (user_id, provider, provider_id) VALUES ($1, 'google', 'g-1176')`, [second]);
    expect(await requestDeletion(admin)).not.toBeNull();
  });

  it('is found out among two who ask at the same moment', async () => {
    const second = await account(SECOND_ADMIN, 'Second admin 1176', 'admin');
    const asked = whileHeld(
      (client) => client.query('UPDATE users SET deletion_requested_at = now() WHERE id = $1', [admin]),
      () => requestDeletion(second),
    );
    await expect(asked).rejects.toBeInstanceOf(LastAdminError);
    expect(await waitingAccount(second)).toBeNull();
  });

  it('may be erased once another took over, though they were an admin', async () => {
    await account(SECOND_ADMIN, 'Second admin 1176', 'admin');
    const asked = await requestDeletion(admin);
    expect(await eraseAccount(admin, asked!.requestedAt)).toBe(true);
  });
});

describe('cancelling and erasing at once', () => {
  it('answer the request they were given for, and no other', async () => {
    const first = (await requestDeletion(traveller))!;
    expect(await cancelDeletion(traveller, first.requestedAt)).toBe(true);
    expect(await createRefreshToken(traveller)).not.toBeNull();
    expect(await eraseAccount(traveller, first.requestedAt)).toBe(false);

    const second = (await requestDeletion(traveller))!;
    expect(await cancelDeletion(traveller, first.requestedAt)).toBe(false);
    expect(await eraseAccount(traveller, first.requestedAt)).toBe(false);
    expect(await eraseAccount(traveller, second.requestedAt)).toBe(true);
    expect(await findUserById(traveller)).toBeNull();
  });
});

describe('the access tokens from before a request, once the server has restarted', () => {
  /** The server's modules loaded anew, with a memory and a pool of their own. */
  async function restarted<T>(look: (server: {
    auth: typeof import('./authService.js'); deletion: typeof import('./accountDeletion.js');
  }) => Promise<T>): Promise<T> {
    vi.resetModules();
    const { pool: ownPool } = await import('../db/index.js');
    try {
      return await look({ auth: await import('./authService.js'), deletion: await import('./accountDeletion.js') });
    } finally {
      await ownPool.end();
    }
  }

  it('stay refused where the account is erased by then', async () => {
    const access = generateAccessToken((await findUserById(traveller))!);
    const asked = await requestDeletion(traveller);
    await eraseAccount(traveller, asked!.requestedAt);
    await restarted(async ({ auth, deletion }) => {
      expect(auth.verifyAccessToken(access)).not.toBeNull();
      await deletion.restoreTokenCuts();
      expect(auth.verifyAccessToken(access)).toBeNull();
    });
    await pool.query('DELETE FROM access_token_cuts WHERE user_id = $1', [traveller]);
  });

  it('stay refused where the owner cancelled, and those of the session since do not', async () => {
    const access = generateAccessToken((await findUserById(traveller))!);
    const asked = await requestDeletion(traveller);
    await cancelDeletion(traveller, asked!.requestedAt);
    // A token of the request's own millisecond is refused with those from before it, so this one waits for a later one.
    const cancelledAt = Date.now();
    await vi.waitUntil(() => Date.now() > cancelledAt, { interval: 1 });
    const since = generateAccessToken((await findUserById(traveller))!);
    await restarted(async ({ auth, deletion }) => {
      await deletion.restoreTokenCuts();
      expect(auth.verifyAccessToken(access)).toBeNull();
      expect(auth.verifyAccessToken(since)).not.toBeNull();
    });
  });

  it('are kept a refusal for as long as one lives, and no longer', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const kept = async () => (await pool.query('SELECT 1 FROM access_token_cuts WHERE user_id = $1', [traveller])).rowCount;
    await requestDeletion(traveller);
    await pool.query(`UPDATE access_token_cuts SET cut_at = now() - interval '14 minutes' WHERE user_id = $1`, [traveller]);
    await eraseDueAccounts();
    expect(await kept()).toBe(1);
    await pool.query(`UPDATE access_token_cuts SET cut_at = now() - interval '16 minutes' WHERE user_id = $1`, [traveller]);
    await eraseDueAccounts();
    expect(await kept()).toBe(0);
  });
});

describe('the erasure of the accounts whose days have passed', () => {
  it('takes those, and leaves one still waiting and one that never asked', async () => {
    const second = await account(SECOND_ADMIN, 'Waits 1176');
    await backdate(traveller, 14);
    await backdate(second, 13, 23);
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await eraseDueAccounts();

    expect(await findUserById(traveller)).toBeNull();
    expect(await findUserById(second)).not.toBeNull();
    expect(await findUserById(other)).not.toBeNull();
  });

  it('leaves an account its owner cancelled while it was being erased', async () => {
    await backdate(traveller, 20);
    await whileHeld(
      (client) => client.query('UPDATE users SET deletion_requested_at = NULL WHERE id = $1', [traveller]),
      () => eraseDueAccounts(),
    );
    expect(await findUserById(traveller)).not.toBeNull();
  });

  it('erases the others where one fails, and logs no more of that one than its id', async () => {
    await backdate(traveller, 21);
    await backdate(other, 20);
    await pool.query('CREATE TABLE holds_1176 (user_id integer REFERENCES users(id))');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await pool.query('INSERT INTO holds_1176 VALUES ($1)', [traveller]);
      await eraseDueAccounts();
    } finally {
      await pool.query('DROP TABLE holds_1176');
    }
    expect(await findUserById(traveller)).not.toBeNull();
    expect(await findUserById(other)).toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).toContain(`user id=${traveller}`);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('example.org');
  });

  it('runs in two processes at once with nothing failing', async () => {
    await backdate(traveller, 14);
    await backdate(other, 14);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await Promise.all([eraseDueAccounts(), eraseDueAccounts()]);
    expect(await findUserById(traveller)).toBeNull();
    expect(await findUserById(other)).toBeNull();
    expect(logged).not.toHaveBeenCalled();
  });
});
