import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repoFile } from '../testSupport/repoFile.js';
import { pool } from './index.js';

/**
 * An account that signs in by password exists only with its address proven
 * (#3408, ADR-0310): the CHECK that refuses any other, and migration 359, which
 * clears the ones a database held before it. Everything runs in a transaction
 * that is rolled back. The migration's part goes with its file when that is
 * folded into db/init (db/migrations/README.md § The baseline).
 */

/** The file's statements without its own transaction, so that they run inside the spec's. */
const MIGRATION = readFileSync(repoFile('db', 'migrations', '359-no-account-before-the-address-is-proven.sql'), 'utf8')
  .replace(/^(BEGIN|COMMIT);$/gm, '');

const uuidOf = (n: number): string => `00000000-0000-4000-8000-0000340800${n}`;
const PLACE = 3408001;

let client: PoolClient;

beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
});

afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});

afterAll(async () => {
  await pool.end();
});

async function account(
  n: number, email: string, { provider = 'local' as string | null, proven = false, role = 'user' } = {},
): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO users (uuid, email, display_name, auth_provider, email_verified, password_hash, role)
     VALUES ($1, $2, 'Fixture 3408', $3::auth_provider, $4, CASE WHEN $3::text = 'local' THEN 'a hash' END, $5) RETURNING id`,
    [uuidOf(n), email, provider, proven, role],
  );
  return rows[0].id;
}

describe('an account that signs in by password', () => {
  it('is refused with an address nobody proved, and cannot lose the proof', async () => {
    const proven = await account(10, 'proven-3408@example.org', { proven: true });
    await client.query('SAVEPOINT before');
    await expect(account(11, 'unproven-3408@example.org')).rejects.toMatchObject({ constraint: 'users_local_address_proven' });
    await client.query('ROLLBACK TO before');
    await expect(client.query('UPDATE users SET email_verified = false WHERE id = $1', [proven]))
      .rejects.toMatchObject({ constraint: 'users_local_address_proven' });
  });

  it('is told apart from one with no password and no provider, such as the build’s own', async () => {
    await expect(account(12, 'neither-3408@example.org', { provider: null })).resolves.toBeGreaterThan(0);
  });
});

describe('migration 359', () => {
  /** The table and the function as a database before the migration holds them, and accounts with no CHECK on them. */
  async function beforeTheMigration(): Promise<void> {
    await client.query('ALTER TABLE users DROP CONSTRAINT users_local_address_proven');
    await client.query(
      `CREATE TABLE email_verification_tokens (
         id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         token_hash VARCHAR(255) NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())`,
    );
    await client.query('CREATE FUNCTION cleanup_verification_tokens() RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$');
  }

  const link = (user: number, hash: string, hours: number) => client.query(
    'INSERT INTO email_verification_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))', [user, hash, hours],
  );
  const accounts = async (): Promise<string[]> => (await client.query<{ email: string }>(
    `SELECT email FROM users WHERE display_name = 'Fixture 3408' ORDER BY email`,
  )).rows.map(row => row.email);
  const links = async () => (await client.query(
    `SELECT token_hash, email, round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours FROM sign_up_links WHERE email LIKE '%-3408@example.org' ORDER BY token_hash`,
  )).rows;

  it('carries the live links of unconfirmed accounts over by their address, and deletes those accounts', async () => {
    await beforeTheMigration();
    const waits = await account(20, 'Waits-3408@example.org');
    const lapsed = await account(21, 'lapsed-3408@example.org');
    const proven = await account(22, 'proven-3408@example.org', { proven: true });
    const google = await account(23, 'google-3408@example.org', { provider: 'google' });
    await link(waits, 'waits-first', 3);
    await link(waits, 'waits-second', 20);
    await link(waits, 'waits-lapsed', -1);
    await link(lapsed, 'lapsed', -1);
    await link(proven, 'proven', 3);
    await link(google, 'google', 3);

    await client.query(MIGRATION);

    expect(await accounts()).toEqual(['google-3408@example.org', 'proven-3408@example.org']);
    const carried = [
      { token_hash: 'waits-first', email: 'waits-3408@example.org', hours: 3 },
      { token_hash: 'waits-second', email: 'waits-3408@example.org', hours: 20 },
    ];
    expect(await links()).toEqual(carried);
    expect((await client.query(
      `SELECT to_regclass('public.email_verification_tokens') AS old, to_regproc('public.cleanup_verification_tokens') AS cleanup`,
    )).rows).toEqual([{ old: null, cleanup: null }]);

    // A run the ledger did not record applies it again.
    await client.query(MIGRATION);
    expect(await links()).toEqual(carried);
    await expect(account(24, 'later-3408@example.org')).rejects.toMatchObject({ constraint: 'users_local_address_proven' });
  });

  it('takes what is an unconfirmed account’s own with it, and leaves an act of its with no one named', async () => {
    await beforeTheMigration();
    const waits = await account(25, 'waits-3408@example.org', { role: 'curator' });
    await client.query(
      `INSERT INTO experiences (id, name, location, created_by) VALUES ($1, 'Fixture 3408', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326), $2)`, [PLACE, waits],
    );
    await client.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [waits, PLACE]);
    await client.query(`INSERT INTO curator_assignments (user_id, scope_type) VALUES ($1, 'global')`, [waits]);

    await client.query(MIGRATION);

    expect((await client.query('SELECT created_by FROM experiences WHERE id = $1', [PLACE])).rows).toEqual([{ created_by: null }]);
    expect((await client.query('SELECT 1 FROM user_visits WHERE experience_id = $1', [PLACE])).rowCount).toBe(0);
    expect((await client.query('SELECT 1 FROM curator_assignments WHERE user_id = $1', [waits])).rowCount).toBe(0);
  });
});
