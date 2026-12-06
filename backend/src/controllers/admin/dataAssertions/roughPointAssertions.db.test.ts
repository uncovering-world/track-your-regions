import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { COMPONENT_SOURCE_ID } from '../../../db/membership.js';
import { roughPointAssertions } from './roughPointAssertions.js';

/**
 * The rough components' checks, by their records, against PostgreSQL. The
 * fixture is Echmiatsin's components as the World Heritage run leaves them:
 * each a part standing at its line's coordinate, its record in the site
 * marking how roughly the list placed it. Ids are the fixture's own, deleted
 * before and after.
 */

const SITE = 9857;
const UNESCO = 1;
const SHARED = { lon: 44.2951388889, lat: 40.1593055556 };

async function clear(): Promise<void> {
  // The parts go before the site, while the relation still names them.
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** A component of the site, standing at its line's coordinate, read, and placed by the list as `rough` says. */
async function component(
  reference: string, name: string, at: { lon: number; lat: number }, rough: 'shared' | 'whole-minute',
): Promise<void> {
  const part = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
    [name, at.lon, at.lat],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 reported_location_rough, curation_state, published_at)
     VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326), $8, 'auto', NOW())`,
    [part, SITE, COMPONENT_SOURCE_ID, reference, name, at.lon, at.lat, rough],
  );
}

async function rowsOf(id: string): Promise<string[]> {
  const rule = roughPointAssertions.find(assertion => assertion.id === id)!;
  const rows = (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => Number(row.site_id) === SITE);
  return rows.map(row => rule.describe(row));
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Echmiatsin check fixture', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [SITE, SHARED.lon, SHARED.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9857', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [SITE, UNESCO],
  );
  await component('1011-001', 'Mother Cathedral of Echmiatsin', SHARED, 'shared');
  await component('1011-003', 'Cemetery of Congregation', SHARED, 'shared');
  await component('1011-007', 'A component to the whole minute', { lon: 44.3, lat: 40.15 }, 'whole-minute');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('rough-points-with-no-hint', () => {
  it('lists the components the list placed roughly, by their records, and not one another source places precisely', async () => {
    expect(await rowsOf('rough-points-with-no-hint')).toEqual([
      'Echmiatsin check fixture: Mother Cathedral of Echmiatsin (1011-001), on a coordinate other components share',
      'Echmiatsin check fixture: Cemetery of Congregation (1011-003), on a coordinate other components share',
      'Echmiatsin check fixture: A component to the whole minute (1011-007), given to the whole minute',
    ]);
    expect(await rowsOf('rough-points-with-a-hint')).toEqual([]);

    // Places of worship holds the cathedral at its own precise coordinate.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, reported_location, curation_state, published_at)
       SELECT rec.experience_id, s.kind_id, s.id, 'Q98570001', ST_SetSRID(ST_MakePoint(44.2914, 40.1617), 4326), 'auto', NOW()
         FROM source_records rec, experience_sources s
        WHERE rec.source_id = $2 AND rec.whole_id = $1 AND rec.external_id = '1011-001' AND s.id = 4`,
      [SITE, COMPONENT_SOURCE_ID],
    );
    expect(await rowsOf('rough-points-with-no-hint')).toEqual([
      'Echmiatsin check fixture: Cemetery of Congregation (1011-003), on a coordinate other components share',
      'Echmiatsin check fixture: A component to the whole minute (1011-007), given to the whole minute',
    ]);
  });
});
