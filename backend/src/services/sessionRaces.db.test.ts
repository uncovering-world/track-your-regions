import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from '../db/index.js';
import { whileHeld } from '../db/lockTesting.js';
import { createRefreshToken, createUser, hashToken, rotateRefreshToken, verifyRefreshToken } from './authService.js';

/**
 * A session started or renewed at the moment every session of its account ends
 * (#640), against PostgreSQL: whichever of the two comes first, none is left
 * that the change of the password did not see.
 */

const EMAIL = 'races-640@example.org';
let traveller: number;

const live = async () => (await pool.query('SELECT 1 FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL', [traveller])).rowCount;
/** A change of the password as far as sessions go: the account's row, then the end of each. */
async function changesPassword(client: PoolClient): Promise<void> {
  await client.query(`UPDATE users SET password_hash = 'another hash' WHERE id = $1`, [traveller]);
  await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [traveller]);
}
async function change(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await changesPassword(client);
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}
const clear = () => pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await clear();
  traveller = (await createUser({ email: EMAIL, displayName: 'Rae Races', passwordHash: 'a hash', authProvider: 'local' })).id;
});
afterEach(clear);
afterAll(async () => {
  vi.restoreAllMocks();
  await pool.end();
});

describe('a sign-in whose password was checked before it was changed', () => {
  it('starts no session, whether the change is over or under way', async () => {
    expect(await whileHeld(changesPassword, () => createRefreshToken(traveller, 'a hash'))).toBeNull();
    expect(await createRefreshToken(traveller, 'a hash')).toBeNull();
    expect(await live()).toBe(0);
  });

  it('is ended by a change that comes just after it', async () => {
    await whileHeld(async (client) => {
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR SHARE', [traveller]);
      await client.query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'beside-640', now() + interval '7 days')`, [traveller]);
    }, change);
    expect(await live()).toBe(0);
  });

  it('starts one with the hash the account holds, or by a provider, which checks none', async () => {
    expect(await createRefreshToken(traveller, 'a hash')).not.toBeNull();
    expect(await createRefreshToken(traveller, null)).not.toBeNull();
  });
});

describe('a refresh', () => {
  it('beside a change of the password renews nothing', async () => {
    const token = (await createRefreshToken(traveller))!;
    expect(await whileHeld(changesPassword, () => rotateRefreshToken(token))).toBeNull();
    expect(await live()).toBe(0);
  });

  it('is ended by a change that comes while it writes the next token', async () => {
    for (let round = 0; round < 15; round += 1) {
      const token = (await createRefreshToken(traveller))!;
      await Promise.all([rotateRefreshToken(token), change()]);
      expect(await live()).toBe(0);
    }
  });

  it('renews one token once: the second use of it ends the family, the token the first was given included', async () => {
    const token = (await createRefreshToken(traveller))!;
    const next = await Promise.all([rotateRefreshToken(token), rotateRefreshToken(token)]);
    expect(next.filter(made => made !== null)).toHaveLength(1);
    // Committed, though the rotation it was part of was refused.
    expect(await live()).toBe(0);
  });

  it('keeps the family, and leaves the sessions of other devices', async () => {
    const token = (await createRefreshToken(traveller))!;
    const elsewhere = (await createRefreshToken(traveller))!;
    const { familyId } = (await verifyRefreshToken(token))!;
    const next = (await rotateRefreshToken(token))!;
    expect(await verifyRefreshToken(next)).toEqual({ userId: traveller, familyId });
    expect(await rotateRefreshToken(token)).toBeNull();
    expect(await verifyRefreshToken(next)).toBeNull();
    expect(await verifyRefreshToken(elsewhere)).toMatchObject({ userId: traveller });
  });

  it('renews nothing where the person signed out between its read of the token and its use', async () => {
    const token = (await createRefreshToken(traveller))!;
    const next = await whileHeld(
      client => client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1', [hashToken(token)]),
      () => rotateRefreshToken(token),
    );
    expect(next).toBeNull();
    expect(await live()).toBe(0);
  });
});
