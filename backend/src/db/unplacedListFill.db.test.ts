import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { repoFile } from '../testSupport/repoFile.js';
import { pool } from './index.js';

/**
 * Migration 357 on a run log whose rows still name places nobody placed: a run
 * a restart stopped left them for the next one (#1152), which no longer looks
 * for them. They are in their regions when the column is gone. Goes with the
 * migration's file when it is folded into db/init (db/migrations/README.md
 * § The baseline).
 *
 * All on one transaction, rolled back, since it puts the dropped column back;
 * the file's own transactions are left out for that. Ids are the fixture's
 * own.
 */

const MIGRATION = readFileSync(repoFile('db', 'migrations', '357-a-run-keeps-no-list-of-the-unplaced.sql'), 'utf8')
  .replace(/^(BEGIN|COMMIT);$/gm, '');
const VIEW = 98731;
const REGION = 98732;
const SITE = 98733;
const PART = 98734;

afterAll(async () => { await pool.end(); });

describe('migration 357, on rows that name places never placed', () => {
  it('places them and their parts, then drops the list and the phase', async () => {
    const client = await pool.connect();
    const regionRows = async () => (await client.query<{ experience_id: number }>(
      'SELECT experience_id FROM experience_regions WHERE region_id = $1 ORDER BY 1', [REGION],
    )).rows.map(row => row.experience_id);
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'List fixture', false)`, [VIEW]);
      await client.query(
        `INSERT INTO regions (id, world_view_id, name, is_leaf, geom)
         VALUES ($1, $2, 'Here', true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326)))`, [REGION, VIEW]);
      await client.query(
        `INSERT INTO experiences (id, name, location) VALUES
           ($1, 'A site (list fixture)', ST_SetSRID(ST_MakePoint(10, 50), 4326)),
           ($2, 'Its part (list fixture)', ST_SetSRID(ST_MakePoint(10.1, 50), 4326))`, [SITE, PART]);
      await client.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'component')`, [SITE, PART]);
      await client.query('SELECT settle_place_ground()');
      // As the restart left them: moved, and in no region.
      await client.query('DELETE FROM experience_shape_regions WHERE region_id = $1', [REGION]);
      await client.query('DELETE FROM experience_regions WHERE region_id = $1', [REGION]);
      await client.query('ALTER TABLE experience_sync_logs ADD COLUMN unplaced_experience_ids INTEGER[]');
      await client.query(
        `INSERT INTO experience_sync_logs (source_id, status, mode, phase, unplaced_experience_ids)
         SELECT min(id), 'failed', 'live', 'processing', ARRAY[$1::int, 2147483000] FROM experience_sources`, [SITE]);
      expect(await regionRows()).toEqual([]);

      await client.query(MIGRATION);
      // A runner stopped before its ledger row applies the file again, the column gone.
      await client.query(MIGRATION);

      expect(await regionRows()).toEqual([SITE, PART]);
      const column = await client.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'experience_sync_logs' AND column_name = 'unplaced_experience_ids'`);
      expect(column.rowCount).toBe(0);
      await expect(client.query("UPDATE experience_sync_logs SET phase = 'assigning'"))
        .rejects.toThrow(/experience_sync_logs_phase_check/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
