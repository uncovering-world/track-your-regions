import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getExperienceLocations } from './experienceLocationController.js';

/**
 * What the read of an object's places says of a coordinate the list counts
 * from an old meridian (ADR-0360), against PostgreSQL: a shelter of
 * Aldeaquemada, and the same shelter once a curator has placed it.
 */

const SITE = 9856;
const PART = 9857;
/** −0.3192 counted from Madrid, from Greenwich. */
const READ = -3.368739;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[PART, SITE]]);
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES
       ($1, 'Rock Art (meridian fixture)', ST_SetSRID(ST_MakePoint(-3.37, 38.39), 4326)),
       ($2, 'Poyo Inf. de la Cimbarra', ST_SetSRID(ST_MakePoint(${READ}, 38.3883), 4326))`, [SITE, PART],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, '9856', 'auto', NOW() FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`, [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 reported_meridian, published_longitude, curation_state, published_at)
     VALUES ($2, $1, 10, '9856-106', 'Poyo Inf. de la Cimbarra', ST_SetSRID(ST_MakePoint(${READ}, 38.3883), 4326),
             'Madrid', -0.3192, 'auto', NOW())`, [SITE, PART],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const shown = async () => {
  const admin = { id: 1, role: 'admin' } as Express.User;
  const { locations } = await getExperienceLocations({ params: { id: PART }, query: {}, caller: admin });
  return locations.map(({ longitude, old_meridian }) => ({ longitude, old_meridian }));
};

describe('a coordinate counted from an old meridian', () => {
  it('is said beside the pin that follows it', async () => {
    expect(await shown()).toEqual([{ longitude: READ, old_meridian: { meridian: 'Madrid', longitude: -0.3192 } }]);
  });

  it('is not said while the move to the reading waits for a curator, and is once that is published', async () => {
    const stand = async (lon: number) => {
      await pool.query('UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint($2, 38.3883), 4326) WHERE experience_id = $1', [PART, lon]);
      await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, 38.3883), 4326) WHERE id = $1', [PART, lon]);
    };
    // Where the list puts it; where it put it before a small change; on the reading of an earlier number.
    for (const waiting of [-0.3192, -0.319, -3.387939]) {
      await stand(waiting);
      expect(await shown()).toEqual([{ longitude: waiting, old_meridian: undefined }]);
    }
    await stand(READ);
    expect(await shown()).toEqual([{ longitude: READ, old_meridian: { meridian: 'Madrid', longitude: -0.3192 } }]);
  });

  it('is said no more once a curator has placed the pin', async () => {
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-3.3692, 38.3881), 4326), curated_fields = ARRAY['location'] WHERE id = $1`, [PART],
    );
    expect(await shown()).toEqual([{ longitude: -3.3692, old_meridian: undefined }]);
  });
});
