/**
 * Migration 288, which clears the coordinate a run left at 0°, 0° (#2766),
 * executed against PostgreSQL on a database as it stood before
 * `experiences_pin_off_null_island` (08-ground.sql) was added.
 *
 * A place whose coordinate is cleared takes its kind record's reported point
 * back (`place_reference_point()`), so a reported point at 0°, 0° is cleared
 * first: else the place would stand there again, and the domain file's re-apply
 * after the migration would fail to add the constraint.
 *
 * The migration is read from the repository and run as `db:migrate` runs it,
 * without its own BEGIN and COMMIT, inside a transaction the spec rolls back:
 * the shared database is left as it was. Ids are the fixture's own.
 */
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { repoFile } from '../testSupport/repoFile.js';

const READ_FROM_NOTHING = 9766;
const NULL_ISLAND = 'ST_SetSRID(ST_MakePoint(0, 0), 4326)';

const MIGRATION = readFileSync(repoFile('db', 'migrations', '288-no-place-stands-at-null-island.sql'), 'utf8')
  .replace(/^BEGIN;$/m, '')
  .replace(/^COMMIT;$/m, '');

const CONSTRAINT = readFileSync(repoFile('db', 'init', '08-ground.sql'), 'utf8')
  .match(/^ALTER TABLE experiences ADD CONSTRAINT experiences_pin_off_null_island[^;]+;/m)?.[0];

afterAll(async () => {
  await pool.end();
});

describe('migration 288 on a database with a place at 0°, 0°', () => {
  it('clears the place and the kind record that reports it there, so the constraint can be added', async () => {
    expect(CONSTRAINT).toBeDefined();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE experiences DROP CONSTRAINT experiences_pin_off_null_island');
      await client.query(
        `INSERT INTO experiences (id, source_id, external_id, name, location)
         SELECT $1, s.id, 'Q9766001', 'A place read from nothing', ${NULL_ISLAND}
           FROM experience_sources s WHERE s.name = 'Art Museums'`,
        [READ_FROM_NOTHING],
      );
      await client.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
         SELECT $1, s.kind_id, s.id, 'Q9766001', 'auto', NOW(), ${NULL_ISLAND}
           FROM experience_sources s WHERE s.name = 'Art Museums'`,
        [READ_FROM_NOTHING],
      );

      await client.query('SET CONSTRAINTS ALL DEFERRED');
      await client.query(MIGRATION);

      const place = await client.query<{ location: string | null; pin: string | null; reported: string | null }>(
        `SELECT ST_AsText(e.location) AS location, ST_AsText(e.pin) AS pin, ST_AsText(r.reported_location) AS reported
           FROM experiences e JOIN source_records r ON r.experience_id = e.id WHERE e.id = $1`,
        [READ_FROM_NOTHING],
      );
      expect(place.rows).toEqual([{ location: null, pin: null, reported: null }]);
      await client.query('SET CONSTRAINTS ALL IMMEDIATE');
      await expect(client.query(CONSTRAINT!)).resolves.toBeDefined();
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
