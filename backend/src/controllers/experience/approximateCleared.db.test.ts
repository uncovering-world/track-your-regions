import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { correctPlace } from '../../db/experienceWriter.js';
import { pinRoughSql } from '../../db/placePins.js';

/**
 * A component a curator placed no longer stands at the list's rough point (#1853),
 * against PostgreSQL: Echmiatsin's Cemetery of Congregation, on the property's
 * shared point until a curator moves it. Ids are the fixture's own.
 */

const SITE = 9854;
const UNESCO = 1;
const SHARED = { lon: 44.2951388889, lat: 40.1593055556 };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** The component of reference `ref` as a reader's ring reads it (`pinRoughSql`). */
const partOf = (ref: string) => pool.query<{ id: number; approximate: string | null }>(
  `SELECT e.id, ${pinRoughSql('e')} AS approximate
     FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
    WHERE rec.whole_id = $1 AND rec.source_id = 10 AND rec.external_id = $2`,
  [SITE, ref],
).then(result => result.rows[0]);

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Echmiatsin fixture', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [SITE, SHARED.lon, SHARED.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9854', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [SITE, UNESCO],
  );
  await writeComponentLines(SITE, [
    { ref: '1011-001', name: 'Mother Cathedral of Echmiatsin', ...SHARED },
    { ref: '1011-003', name: 'Cemetery of Congregation', ...SHARED },
  ], { syncLogId: null, sourceId: UNESCO });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a curator placing an approximate component', () => {
  it("is no longer rough once the place's coordinate is claimed, its sibling still is", async () => {
    const cemetery = await partOf('1011-003');
    expect(cemetery.approximate).toBe('shared');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await lockExperience(client, SITE);
      const part = await lockExperience(client, cemetery.id);
      expect(await correctPlace(client, part!.lock, { move: { lon: 44.2958, lat: 40.1601 } })).toBe(true);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    expect((await partOf('1011-003')).approximate).toBeNull();
    expect((await partOf('1011-001')).approximate).toBe('shared');
  });
});
