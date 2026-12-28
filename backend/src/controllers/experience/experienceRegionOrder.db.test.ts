import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getExperiencesByRegion } from './experienceQueryController.js';
import { getPlaceCards } from './placeCardsController.js';
import { experiencesByRegionQuerySchema, placeCardsQuerySchema } from '../../types/index.js';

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
const ALBERTINA = 9895;
const ZWINGER = 9896;
const PLACES = [CHAPEL, BARTHOLOMEW, SAGRADA, MAST, EIFFEL, ALBERTINA, ZWINGER];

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

  it('sends the card of the best known with a picture only, and gives the others by their ids', async () => {
    const PHOTO = 'http://commons.wikimedia.org/wiki/Special:FilePath/Mast.jpg';
    await pool.query(
      `UPDATE experiences SET subtitle = 'mast in North Dakota', image_url = $2, metadata = '{"imageCredit": {"author": "A. Photographer", "license": "CC0"}}' WHERE id = $1`,
      [MAST, PHOTO],
    );
    await pool.query('UPDATE experiences SET image_url = $2 WHERE id = $1', [BARTHOLOMEW, PHOTO]);
    const { experiences } = await listed({ cards: '1' });
    // The list opens on the photographed, so the two better known without a picture take no card's place.
    expect(experiences.find(({ id }) => id === BARTHOLOMEW)).toMatchObject({ image_url: PHOTO });
    expect(experiences.filter(({ has_picture }) => has_picture).map(({ id }) => id)).toEqual([MAST]);
    const mast = experiences.find(({ id }) => id === MAST)!;
    expect(mast).toMatchObject({ has_picture: true, name: 'KVLY-TV mast (fixture)' });
    expect(mast).not.toHaveProperty('subtitle');
    expect(mast).not.toHaveProperty('image_url');
    // A place without a picture is a line of words, and is sent whole: nothing under it moves later.
    expect(experiences.find(({ id }) => id === CHAPEL)).toMatchObject({ subtitle: null, image_url: null, image_credit: null });

    const { cards } = await getPlaceCards({ query: placeCardsQuerySchema.parse({ ids: `${MAST},${CHAPEL}` }) });
    expect(cards.find(({ id }) => id === MAST)).toMatchObject({ subtitle: 'mast in North Dakota', image_url: PHOTO, image_credit: { author: 'A. Photographer' } });
    expect(cards.find(({ id }) => id === CHAPEL)).toEqual({ id: CHAPEL, subtitle: null, image_url: null, image_credit: null });
  });

  it('gives no card of a place no reader is shown', async () => {
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1", [MAST]);
    const { cards } = await getPlaceCards({ query: placeCardsQuerySchema.parse({ ids: `${MAST},${EIFFEL}` }) });
    expect(cards.map(({ id }) => id)).toEqual([EIFFEL]);
  });

  it('says how well known each is, and nothing of one nobody measured', async () => {
    const { experiences } = await listed({});
    const fame = new Map(experiences.map(({ id, kinds }) => [id, kinds?.[0].fame]));
    expect(fame.get(EIFFEL)).toBeGreaterThan(fame.get(MAST)!);
    expect(fame.get(CHAPEL)).toBeNull();
  });

  it('orders a kind with no crowding rule by name, though its readers are counted for the search (#3759)', async () => {
    await place(ALBERTINA, 'Albertina (fixture)', 'Art Museums', { readers: 10, score: 0.1 });
    await place(ZWINGER, 'Zwinger (fixture)', 'Art Museums', { readers: 5_000_000, score: 0.9 });
    const { experiences } = await listed({ kindId: '2', limit: '1' });
    expect(experiences.map(({ id, kinds }) => [id, kinds?.[0].fame])).toEqual([[ALBERTINA, null]]);
  });
});
