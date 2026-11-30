/**
 * Migration 272, which moves a membership's listing periods to the time
 * domain file and reaches every kind (#2649, ADR-0217 decision 4), executed
 * against PostgreSQL on a database as the World Heritage file left it.
 *
 * The table keeps its rows: Liverpool's listing, taken from UNESCO's delisted
 * intake, is 2004 -> 21 July 2021, delisted, and a UNESCO rerun would not write
 * it again for a held former site whose inscription is already written. Its
 * outer days become generated columns. A former membership of another kind,
 * which held no listing, gets one ended listing whose start is not known, so
 * the derivation every kind now answers to reads it former as it was.
 *
 * The migration is read from the repository and run as `db:migrate` runs it,
 * without its own BEGIN and COMMIT, inside a transaction the spec rolls back,
 * with the old shape of the table made for it: the shared database is left as
 * it was. Ids are the fixture's own.
 */
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { repoFile } from '../testSupport/repoFile.js';

const LIVERPOOL = 9853;
const MUSEUM = 9854;

const MIGRATION = readFileSync(repoFile('db', 'migrations', '272-every-membership-holds-its-listings.sql'), 'utf8')
  .replace(/^BEGIN;$/m, '')
  .replace(/^COMMIT;$/m, '');

afterAll(async () => {
  await pool.end();
});

async function place(client: PoolClient, id: number, sourceName: string, key: string): Promise<number> {
  await client.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, 'Fixture place', ST_SetSRID(ST_MakePoint(-2.99, 53.4), 4326) FROM experience_sources s WHERE s.name = $3`,
    [id, key, sourceName],
  );
  return (await client.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [id, key, sourceName],
  )).rows[0].id;
}

describe('migration 272 on a database that holds listings', () => {
  it('keeps Liverpool\'s listing and writes a former membership of another kind one ended listing', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // The table as 10-world-heritage.sql held it: outer days written by the writer, not generated.
      await client.query(`ALTER TABLE record_listings DROP CONSTRAINT record_listings_period,
                            DROP COLUMN from_first, DROP COLUMN until_last,
                            ADD COLUMN from_first integer, ADD COLUMN until_last integer`);
      const heritage = await place(client, LIVERPOOL, 'UNESCO World Heritage Sites', '1150');
      const museum = await place(client, MUSEUM, 'Art Museums', 'Q9854001');
      await client.query(
        `INSERT INTO record_listings (record_id, ordinal, from_year, ended, until_year, until_month, until_day, ending, source_id,
                                      from_first, until_last)
         VALUES ($1, 1, 2004, true, 2021, 7, 21, 'delisted', 1,
                 date_first(2004, NULL, NULL, NULL), date_last(2021, 7::smallint, 21::smallint, NULL))`,
        [heritage],
      );
      // A curator's former on an art museum, written on the column as the old writer did. The
      // deferred checks fire now: a table with pending trigger events cannot be altered.
      await client.query('SET CONSTRAINTS ALL IMMEDIATE');
      await client.query('ALTER TABLE source_records DISABLE TRIGGER trg_membership_listing_is_derived');
      await client.query("UPDATE source_records SET source_membership = 'former' WHERE id = $1", [museum]);
      await client.query('ALTER TABLE source_records ENABLE TRIGGER trg_membership_listing_is_derived');

      // The migration runs in a transaction of its own, whose checks wait for its commit.
      await client.query('SET CONSTRAINTS ALL DEFERRED');
      await client.query(MIGRATION);

      const listings = await client.query(
        `SELECT record_id, from_year, ended, until_year, until_month, until_day, ending,
                from_first = date_first(from_year, from_month, from_day, from_span) AS first_derived,
                until_last IS NOT DISTINCT FROM date_last(until_year, until_month, until_day, until_span) AS last_derived
           FROM record_listings WHERE record_id = ANY($1::int[]) ORDER BY record_id, ordinal`,
        [[heritage, museum]],
      );
      expect(listings.rows).toEqual([
        { record_id: heritage, from_year: 2004, ended: true, until_year: 2021, until_month: 7, until_day: 21, ending: 'delisted',
          first_derived: true, last_derived: true },
        { record_id: museum, from_year: null, ended: true, until_year: null, until_month: null, until_day: null, ending: 'dropped',
          first_derived: null, last_derived: true },
      ]);
      const generated = await client.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'record_listings' AND column_name IN ('from_first', 'until_last') AND is_generated = 'ALWAYS'
          ORDER BY column_name`,
      );
      expect(generated.rows.map((row) => row.column_name)).toEqual(['from_first', 'until_last']);
      const said = await client.query<{ id: number; source_membership: string; says: string }>(
        'SELECT id, source_membership, listing_says(id) AS says FROM source_records WHERE id = ANY($1::int[]) ORDER BY id',
        [[heritage, museum]],
      );
      expect(said.rows).toEqual([
        { id: heritage, source_membership: 'former', says: 'former' },
        { id: museum, source_membership: 'former', says: 'former' },
      ].sort((a, b) => a.id - b.id));
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
