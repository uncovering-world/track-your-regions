import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { ExperienceDetail } from '../../api/responses/experiences.js';
import { editExperience } from './curationEditController.js';
import { getExperience } from './experienceQueryController.js';
import { editExperienceBodySchema } from '../../types/index.js';

/**
 * A curator's word on what a place is on the ground (ADR-0218 decision 3,
 * #2652), against PostgreSQL: the edit pins the shape, `place_ground()` settles
 * the rest, and no run's write moves it back. The fixtures are Palace Square in
 * miniature, a square the kind's rule makes an area whose one point is its
 * own (no kind record reports one, as for a place added by hand), a serial
 * World Heritage site of two parts, which is shown by its parts whatever is
 * chosen, a museum of two wings, which its parts make an area, the
 * Hermitage, which its 2 ha outline makes one (ADR-0239), and *Maman*, a work
 * cast more than once, shown by its casts whatever is chosen (ADR-0232
 * decision 4). Deleted before and after.
 */

const SQUARE = 9471;
const SITE = 9472;
const NORTH = 9473;
const SOUTH = 9474;
const MUSEUM = 9475;
const WING = 9476;
const ARCADE = 9477;
const GONE = 9478;
const HERMITAGE = 9479;
const MAMAN = 9480;
const BILBAO = 9481;
const PLACES = [SQUARE, SITE, NORTH, SOUTH, MUSEUM, WING, ARCADE, GONE, HERMITAGE, MAMAN, BILBAO];
const ADMIN = '00000000-0000-4000-8000-000000009471';
const SQUARES = 9;
const MUSEUMS = 2;
const HERITAGE = 1;
const PUBLIC_ART = 3;
const COMPONENTS = 10;

let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

const edit = (place: number, body: object) => editExperience({
  params: { id: place },
  body: editExperienceBodySchema.parse(body),
  caller: { id: adminId, role: 'admin' } as Express.User,
});

/** What the place's own read says set its shape, as the curate dialog reads it. */
const shapeBy = async (place: number) => (await getExperience({
  params: { id: place }, caller: { id: adminId, role: 'admin' } as Express.User,
})).shape_by;

const ground = async (place: number) => (await pool.query<{
  shape: string; pinned: boolean; located: boolean; pinX: number | null; extent: number[] | null; claimed: boolean;
}>(
  `SELECT shape, shape_pinned_by IS NOT NULL AS pinned, location IS NOT NULL AS located, ST_X(pin) AS "pinX", extent,
          claimed_location IS NOT NULL AS claimed
     FROM experiences WHERE id = $1`, [place],
)).rows[0];

/** A place at `lon`, its kind record in `kind` under `item`, of `type`, reporting no point of its own. */
async function place(id: number, source: number, item: string, name: string, lon: number, type: string | null): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 59.939), 4326))`,
    [id, name, lon],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, admission, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, $4, 'admitted', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [id, source, item, type],
  );
}

/** A component of `whole` under `reference`, 100 m apart from the next. */
async function component(id: number, reference: string, lon: number, whole = SITE): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 59.939), 4326))`,
    [id, `Component ${reference} (fixture)`, lon],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, $3, $4)`,
    [id, whole, COMPONENTS, reference],
  );
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  await place(SQUARE, SQUARES, 'Q9471001', 'Palace Square (fixture)', 30.3157, 'square');
  await place(SITE, HERITAGE, '9472', 'Historic Centre (fixture)', 30.32, 'cultural');
  await component(NORTH, '9472-001', 30.321);
  await component(SOUTH, '9472-002', 30.3228);
  await place(MUSEUM, MUSEUMS, 'Q9475001', 'Museum of two wings (fixture)', 30.3140, null);
  await component(WING, '9475-001', 30.3141, MUSEUM);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a curator's shape for a place", () => {
  it('stands over the kind\'s rule, is logged, and no run\'s write moves it back', async () => {
    expect(await ground(SQUARE)).toMatchObject({ shape: 'area', pinned: false, located: true });
    expect(await shapeBy(SQUARE)).toBe('kinds');

    await edit(SQUARE, { shape: 'point' });

    expect(await ground(SQUARE)).toMatchObject({ shape: 'point', pinned: true, located: true });
    expect(await shapeBy(SQUARE)).toBe('curator');
    const log = await pool.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'edited'`, [SQUARE],
    );
    expect(log.rows[0].details.shape).toEqual({ old: 'area', new: 'point' });

    // A run that moves the point and retypes the record leaves the curator's shape.
    await pool.query(
      'UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(30.3159, 59.939), 4326) WHERE id = $1', [SQUARE],
    );
    await pool.query("UPDATE source_records SET type = 'street' WHERE experience_id = $1", [SQUARE]);
    expect(await ground(SQUARE)).toMatchObject({ shape: 'point', pinned: true });
  });

  it('keeps the pin of an area with no outline of its own, until one arrives', async () => {
    await pool.query("UPDATE source_records SET type = NULL WHERE experience_id = $1", [SQUARE]);
    expect(await ground(SQUARE)).toMatchObject({ shape: 'point', pinned: false });

    await edit(SQUARE, { shape: 'area' });

    expect(await ground(SQUARE)).toMatchObject({ shape: 'area', pinned: true, located: true, extent: null });
  });

  it('shows a place by its parts before any part arrives, and keeps its own point to take back', async () => {
    await edit(SQUARE, { shape: 'none' });
    expect(await ground(SQUARE)).toMatchObject({ shape: 'none', pinned: true, located: false, pinX: null, claimed: true });

    // No kind record reports a point, so the one it gave up is the one it takes back.
    await edit(SQUARE, { shape: 'point' });
    expect(await ground(SQUARE)).toMatchObject({ shape: 'point', located: true, pinX: 30.3157, claimed: false });
  });

  it('keeps that point when the same save changes another field too', async () => {
    // The columns' write sets the curated fields as they stood before the
    // edit, so the shape's claim is written after it.
    const answer = await edit(SQUARE, { subtitle: 'The square before the Winter Palace', shape: 'none' });
    expect(answer.curatedFields).toEqual(expect.arrayContaining(['subtitle', 'location']));
    expect(await ground(SQUARE)).toMatchObject({ shape: 'none', located: false, claimed: true });

    await edit(SQUARE, { shape: 'point' });
    expect(await ground(SQUARE)).toMatchObject({ shape: 'point', located: true, pinX: 30.3157 });
  });

  it('refuses a point for a place that holds no coordinate at all', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name) VALUES ($1, 'A place with no point (fixture)')`,
      [GONE],
    );
    expect(await ground(GONE)).toMatchObject({ shape: 'none', located: false });

    await expect(edit(GONE, { shape: 'point' }))
      .rejects.toMatchObject({ message: 'This place holds no coordinate to show it at. Nothing was saved.' });
    expect(await ground(GONE)).toMatchObject({ shape: 'none', pinned: false });
  });

  it("names what set the shape: a square's type over its parts, a museum's parts", async () => {
    expect(await shapeBy(MUSEUM)).toBe('parts');
    await component(ARCADE, '9471-001', 30.3158, SQUARE);
    expect(await ground(SQUARE)).toMatchObject({ shape: 'area' });
    expect(await shapeBy(SQUARE)).toBe('kinds');
  });

  it("names an outline of a hectare or more, and lets a curator's point stand over it", async () => {
    await place(HERMITAGE, MUSEUMS, 'Q9479001', 'The Hermitage (fixture)', 30.3146, null);
    // Its record reports the point, which a curator's point takes back.
    await pool.query(
      'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint(30.3146, 59.939), 4326) WHERE experience_id = $1',
      [HERMITAGE],
    );
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, r.experience_id, 'outline',
              ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(30.3146, 59.939), 4326)::geography, 80)::geometry),
              '{way/1}', 'local', NOW()
         FROM source_records r WHERE r.experience_id = $1`,
      [HERMITAGE],
    );
    expect(await ground(HERMITAGE)).toMatchObject({ shape: 'area', located: false });
    expect(await shapeBy(HERMITAGE)).toBe('outline');

    await edit(HERMITAGE, { shape: 'point' });
    expect(await ground(HERMITAGE)).toMatchObject({ shape: 'point', pinned: true, located: true, pinX: 30.3146, extent: null });
    expect(await shapeBy(HERMITAGE)).toBe('curator');
  });

  it('hands over an outline of one piece, thinned as too large to draw, as the MultiPolygon the answer declares (#3708)', async () => {
    await place(HERMITAGE, MUSEUMS, 'Q9479001', 'A lake of one piece (fixture)', 30.3146, null);
    // A circle of 8,000 points, as Lake Baikal's shore is one ring of many.
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(30.3146, 59.939), 4326), 0.3, 2000)),
              '{way/1}', 'local', NOW()
         FROM source_records r WHERE r.experience_id = $1`,
      [HERMITAGE],
    );
    const { boundary_geojson: outline } = await getExperience({ params: { id: HERMITAGE }, caller: undefined });
    expect(ExperienceDetail.shape.boundary_geojson.safeParse(outline).error).toBeUndefined();
    expect(outline?.coordinates).toHaveLength(1);
    expect(outline?.coordinates[0][0].length).toBeLessThan(5000);
  });

  it('keeps a World Heritage site with components shown by its parts, whatever is chosen', async () => {
    expect(await ground(SITE)).toMatchObject({ shape: 'none', located: false });
    expect(await shapeBy(SITE)).toBe('components');

    await expect(edit(SITE, { shape: 'area' }))
      .rejects.toMatchObject({ message: 'A World Heritage site with components is shown by its parts. Nothing was saved.' });
    expect(await ground(SITE)).toMatchObject({ shape: 'none', pinned: false });
  });

  it('keeps a work cast more than once shown by its casts, and says so rather than naming World Heritage', async () => {
    await place(MAMAN, PUBLIC_ART, 'Q9480001', 'Maman (fixture)', 30.33, 'sculpture');
    const key = 'Q9480001$00000000-0000-0000-0000-000000009481';
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Bilbao', ST_SetSRID(ST_MakePoint(-2.934, 43.268), 4326))`,
      [BILBAO],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, part_role) VALUES ($1, $2, $3, $4, 'copy')`,
      [BILBAO, MAMAN, PUBLIC_ART, key],
    );
    expect(await ground(MAMAN)).toMatchObject({ shape: 'none', located: false });
    expect(await shapeBy(MAMAN)).toBe('casts');

    await expect(edit(MAMAN, { shape: 'point' }))
      .rejects.toMatchObject({ message: 'A work cast more than once is shown by its casts. Nothing was saved.' });
    expect(await ground(MAMAN)).toMatchObject({ shape: 'none', pinned: false });
  });
});
