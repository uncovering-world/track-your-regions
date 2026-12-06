import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { worldHeritageReading } from './worldHeritageReading.js';

/**
 * The World Heritage List as a survey reads it (#1981), against PostgreSQL: a
 * serial property of the fixture's own (id 9981) in a country nobody else
 * uses, with its list lines as its parts' records in it (a line, a renumbered
 * one, one a part that holds a kind of its own answers for, and one the
 * source withdrew), a site of one line holding its line as its record of
 * itself, and a property the source no longer lists. Ids are the fixture's
 * own, deleted before and after.
 */

const SITE = 9981;
const PARTS = [9982, 9984, 9985, 9986];
const DELISTED = 9983;
const SINGLE = 9987;
const COUNTRY = 'XQ';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, ...PARTS, DELISTED, SINGLE]]);
}

async function place(id: number, externalId: string, name: string, missing = false): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 10), 4326))`,
    [id, name],
  );
  const membership = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, missing_since)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), CASE WHEN $3::boolean THEN NOW() END
       FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [id, externalId, missing],
  );
  // The states parties the list gives, on the site's World Heritage record (ADR-0232 decision 5).
  await pool.query('INSERT INTO record_heritage_inscriptions (record_id, states_parties) VALUES ($1, $2)', [membership.rows[0].id, [COUNTRY]]);
}

/** A line of `whole` under `ref`: a part `partId` and its record in the whole, or the whole's own line where the two are one. */
async function line(whole: number, partId: number, ref: string, name: string, withdrawn = false): Promise<void> {
  if (partId !== whole) {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 10), 4326))`,
      [partId, name],
    );
  }
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location, missing_since)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint(10, 10), 4326), CASE WHEN $5::boolean THEN NOW() END)`,
    [partId, whole, ref, withdrawn ? null : name, withdrawn],
  );
}

beforeEach(async () => {
  await clear();
  await place(SITE, '9981', 'Fixture Road System');
  await line(SITE, PARTS[0], '9981-001', 'Segment One');
  await line(SITE, PARTS[1], '9981-002', 'Segment Two', true);
  await line(SITE, PARTS[2], '9981-003', 'Fixture Bridge');
  // A line under a renumbered reference (ADR-0090).
  await line(SITE, PARTS[3], '9981bis-004', 'Segment Four');
  await place(SINGLE, '9987', 'A fixture property of one line');
  await line(SINGLE, SINGLE, '9987-001', 'The one line');
  await place(DELISTED, '9983', 'A delisted property', true);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the World Heritage List a survey reads (#1981)', () => {
  it("names a country's standing properties with the lines it lists under their own references", async () => {
    expect(await worldHeritageReading(pool, { countries: [COUNTRY.toLowerCase()] })).toEqual([
      {
        id: '9981',
        name: 'Fixture Road System',
        countries: [COUNTRY],
        // Every listed line is a component, a renumbered one too; a withdrawn one is not.
        components: [
          { ref: '9981-001', name: 'Segment One' }, { ref: '9981-003', name: 'Fixture Bridge' },
          { ref: '9981bis-004', name: 'Segment Four' },
        ],
      },
      {
        id: '9987',
        name: 'A fixture property of one line',
        countries: [COUNTRY],
        // A site of one line: its line by the name the list gives it.
        components: [{ ref: '9987-001', name: 'The one line' }],
      },
    ]);
  });

  it('reads nothing of a property the source no longer lists', async () => {
    expect(await worldHeritageReading(pool, { ids: ['9983'] })).toEqual([]);
  });
});
