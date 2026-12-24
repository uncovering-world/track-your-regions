import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { whileHeld } from '../../db/lockTesting.js';
import { cancelDeletion, requestDeletion } from '../../services/accountDeletion.js';
import { getCurationActivity, getCuratorActivity } from './curationActivityController.js';
import { createCuratorAssignment, listCurators } from './curatorController.js';
import { getSyncLogDetails, getSyncLogs } from './syncController.js';
import { searchUsers } from './userSearchController.js';

/**
 * An account that waits to be erased, to everybody else (#1176, ADR-0282),
 * against PostgreSQL: gone from every list a person is found in, its acts and
 * runs a deleted account's, and all of it back once its owner cancels.
 */

const CURATOR = '00000000-0000-4000-8000-000000117621';
const PLACE = 911762;
const PAGE = { limit: 50, offset: 0 };

let curator: number;
let run: number;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [run ?? 0]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, email, email_verified, role, password_hash)
     VALUES ($1, 'Curator 1176', 'curator-117621@example.org', true, 'curator', 'a hash') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(`INSERT INTO curator_assignments (user_id, scope_type) VALUES ($1, 'global')`, [curator]);
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Place 1176', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326))`, [PLACE],
  );
  await pool.query(
    `INSERT INTO experience_curation_log (experience_id, curator_id, action, actor) VALUES ($1, $2, 'edited', 'curator')`, [PLACE, curator],
  );
  run = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, triggered_by)
     SELECT min(id), 'success', $1 FROM experience_sources RETURNING id`, [curator],
  )).rows[0].id;
});

afterEach(clear);
afterAll(async () => { await pool.end(); });

async function seen() {
  const feed = await getCurationActivity({ query: { ...PAGE, q: 'Place 1176' } as never });
  const own = await getCuratorActivity({ params: { userId: curator }, query: PAGE as never });
  const runs = await getSyncLogs({ query: PAGE as never });
  const listed = runs.logs.find((log) => log.id === run);
  const detail = await getSyncLogDetails({ params: { logId: run } } as never);
  return {
    directory: (await listCurators()).some((person) => person.user_id === curator),
    found: (await searchUsers({ query: { q: 'Curator 1176' } })).length + (await searchUsers({ query: { q: 'curator-117621' } })).length,
    actor: feed.curators.some((person) => person.id === curator),
    act: feed.activity.map((entry) => [entry.curator_id, entry.curator_name]),
    own: own.activity.length,
    run: [listed?.triggered_by, listed?.triggered_by_name],
    detail: [detail.triggered_by, detail.triggered_by_name],
  };
}

describe('an account waiting to be erased, to everybody else', () => {
  it('is in no list a person is found in, and what it did names a deleted account, until it is kept', async () => {
    const shown = {
      directory: true, found: 2, actor: true, act: [[curator, 'Curator 1176']], own: 1,
      run: [curator, 'Curator 1176'], detail: [curator, 'Curator 1176'],
    };
    expect(await seen()).toEqual(shown);

    const asked = await requestDeletion(curator);
    expect(await seen()).toEqual({
      directory: false, found: 0, actor: false, act: [[null, 'a deleted account']], own: 0,
      run: [null, 'a deleted account'], detail: [null, 'a deleted account'],
    });

    await cancelDeletion(curator, asked!.requestedAt, null);
    expect(await seen()).toEqual(shown);
  });

  describe('is given no curator scope', () => {
    const grant = () => createCuratorAssignment({ body: { userId: curator, scopeType: 'global' } as never, caller: { id: curator } as Express.User });
    const scopes = async () => (await pool.query('SELECT 1 FROM curator_assignments WHERE user_id = $1', [curator])).rowCount;

    beforeEach(() => pool.query('DELETE FROM curator_assignments WHERE user_id = $1', [curator]));

    it('once it was asked to be deleted', async () => {
      await requestDeletion(curator);
      await expect(grant()).rejects.toMatchObject({ statusCode: 404 });
      expect(await scopes()).toBe(0);
    });

    it('where the request commits after the grant found the account', async () => {
      const granted = whileHeld((client) => client.query('UPDATE users SET deletion_requested_at = now() WHERE id = $1', [curator]), grant);
      await expect(granted).rejects.toMatchObject({ statusCode: 404, message: 'User not found' });
      expect(await scopes()).toBe(0);
    });
  });
});
