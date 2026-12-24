import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getExperiencesByRegion } from './experienceQueryController.js';
import { experiencesByRegionQuerySchema } from '../../types/index.js';

/**
 * What a region's list keeps where it is cut, against PostgreSQL: the best known of each kind in
 * turn, whatever letter a name starts with.
 *
 * Five places in one region: three places of worship, Aachen's chapel nobody has measured, St.
 * Bartholomew's little known and the Sagrada Família widely known; and two towers, a television
 * mast that is the best of its type, so its score is high, and the Eiffel Tower, which far more
 * people read about.
 */

const CHAPEL = 9890;
const BARTHOLOMEW = 9891;
const SAGRADA = 9892;
const MAST = 9893;
const EIFFEL = 9894;
const PLACES = [CHAPEL, BARTHOLOMEW, SAGRADA, MAST, EIFFEL];

let regionId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query("DELETE FROM regions WHERE name = 'Best known fixture'");
}

async function place(id: number, name: string, source: string, fame: { readers: number; score: number } | null): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(2.174, 41.403), 4326))', [id, name],
  );
  const { rows: [membership] } = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [id, `Q${id}001`, source],
  );
  if (fame !== null) {
    await pool.query(
      'INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, score) VALUES ($1, $2, 1, 1, $3)',
      [membership.id, fame.readers, fame.score],
    );
  }
  await pool.query(
    "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [id, regionId],
  );
}

beforeEach(async () => {
  await clear();
  regionId = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name) SELECT id, 'Best known fixture' FROM world_views ORDER BY id LIMIT 1 RETURNING id`,
  )).rows[0].id;
  await place(CHAPEL, 'Aachen chapel (fixture)', 'Places of worship', null);
  await place(BARTHOLOMEW, "Bartholomew's (fixture)", 'Places of worship', { readers: 900, score: 0.2 });
  await place(SAGRADA, 'Sagrada Família (fixture)', 'Places of worship', { readers: 2_000_000, score: 0.9 });
  await place(MAST, 'KVLY-TV mast (fixture)', 'Towers', { readers: 90_000, score: 0.71 });
  await place(EIFFEL, 'Eiffel Tower (fixture)', 'Towers', { readers: 4_000_000, score: 0.69 });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const listed = (query: Record<string, string>) => getExperiencesByRegion({
  params: { regionId }, query: experiencesByRegionQuerySchema.parse(query), caller: undefined,
});

describe("a region's list, cut", () => {
  it('keeps the best known of each kind, not the first of the alphabet nor of a type', async () => {
    for (const includeChildren of ['true', 'false']) {
      const { experiences, total } = await listed({ includeChildren, limit: '2' });
      expect(experiences.map(({ id }) => id).sort()).toEqual([SAGRADA, EIFFEL]);
      expect(total).toBe(5);
    }
  });

  it('gives the rest on the pages after it, the unmeasured last', async () => {
    const page = async (offset: string) => (await listed({ limit: '1', offset })).experiences.map(({ id }) => id);
    expect([...await page('2'), ...await page('3'), ...await page('4')]).toEqual([BARTHOLOMEW, MAST, CHAPEL]);
  });

  it('sends what a page holds by name', async () => {
    const { experiences } = await listed({});
    expect(experiences.map(({ id }) => id)).toEqual([CHAPEL, BARTHOLOMEW, EIFFEL, MAST, SAGRADA]);
  });

  it('says how well known each is, and nothing of one nobody measured', async () => {
    const { experiences } = await listed({});
    const fame = new Map(experiences.map(({ id, kinds }) => [id, kinds?.[0].fame]));
    expect(fame.get(EIFFEL)).toBeGreaterThan(fame.get(MAST)!);
    expect(fame.get(CHAPEL)).toBeNull();
  });
});
