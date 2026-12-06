import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { recordIds, setListed } from '../testSupport/listings.js';
import { MEMBERSHIPS } from './membership.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import { getExperiencesByRegion } from '../controllers/experience/experienceQueryController.js';
import { getExperienceLocations, getRegionExperienceLocations } from '../controllers/experience/experienceLocationController.js';
import { markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { getWorldPoints } from '../controllers/experience/worldPointsController.js';
import { unplacedAssertions } from '../controllers/admin/dataAssertions/unplacedAssertions.js';
import {
  experienceLocationsQuerySchema, experiencesByRegionQuerySchema, regionLocationsQuerySchema, worldPointsQuerySchema,
} from '../types/index.js';

/**
 * A nested whole is shown and placed by its leaves (ADR-0211), against
 * PostgreSQL: the places at the bottom of its parts (`whole_leaves`), never a
 * part that is a whole itself, place it in its regions, draw its pins, fill
 * its card and its row.
 *
 * The fixture is Fujisan once a curator nests the Oshino Hakkai ponds under
 * an Oshino Hakkai of their own: a mountain (9665) listed in a kind, whose
 * one part is a spring group (9666) with no coordinate of its own, whose parts
 * are two ponds of no kind (9667, 9668), some 430 m apart, so the spring group
 * is a container that may hold a point (ADR-0210). Neither whole holds a
 * coordinate, so neither has a pin (ADR-0218): they are shown by the ponds'. One pond stands in leaf A
 * (9662) and one in leaf B (9663) of a world view of its own (9660, root
 * 9661), either side of their border. Nothing of the mountain's own stands in
 * B: only the pond two levels down puts it there.
 * Everything is deleted before and after; the dependants cascade.
 */

const WORLD_VIEW = 9660;
const ROOT = 9661;
const LEAF_A = 9662;
const LEAF_B = 9663;
const MOUNTAIN = 9665;
const SPRINGS = 9666;
const POND_A = 9667;
const POND_B = 9668;
const PLACES = [MOUNTAIN, SPRINGS, POND_A, POND_B];
const TRAVELLER = '00000000-0000-4000-8000-000000009665';

const points: Record<number, number> = {};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

/** A place whose coordinate stands at `lon`, 50.0 (ADR-0232 decision 5: it is placed by it), or nowhere. */
async function place(id: number, name: string, lon: number | null): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, $3, ST_SetSRID(ST_MakePoint($4, 50.0), 4326)
       FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`, name, lon],
  );
}

/** A membership a reader is shown, so the place is in a region's list where its rows say so. */
async function offeredMembership(id: number): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`],
  );
}

async function point(placeId: number, lon: number): Promise<void> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, ordinal, location, curation_state)
     VALUES ($1, 'fixture point', 1, ST_SetSRID(ST_MakePoint($2, 50.0), 4326), 'auto') RETURNING id`,
    [placeId, lon],
  );
  points[placeId] = row.rows[0].id;
}

const parts = (whole: number, ids: number[]) => pool.query(
  `INSERT INTO experience_parts (whole_id, part_id, reason) SELECT $1, part, 'curator' FROM unnest($2::int[]) AS part`,
  [whole, ids],
);

/** A place's rows in the fixture's world view, as region and listing, in region order. */
async function rows(placeId: number): Promise<Array<[number, string]>> {
  const result = await pool.query<{ region_id: number; listing: string }>(
    `SELECT er.region_id, er.listing FROM experience_regions er
       JOIN regions r ON r.id = er.region_id AND r.world_view_id = $2
      WHERE er.experience_id = $1 ORDER BY er.region_id`,
    [placeId, WORLD_VIEW],
  );
  return result.rows.map(row => [row.region_id, row.listing]);
}

const offered = (...regions: number[]) => regions.map(region => [region, 'offered']);

/** The region batch's pins of each fixture place under the root, as [pin's place, own_pin] in id order. */
async function batch(): Promise<Record<number, Array<[number, boolean]>>> {
  const { locationsByExperience } = await getRegionExperienceLocations({
    params: { regionId: ROOT }, query: regionLocationsQuerySchema.parse({}),
  });
  return Object.fromEntries(PLACES.filter(id => locationsByExperience[id])
    .map(id => [id, locationsByExperience[id].map(l => [l.id, l.own_pin === true] as [number, boolean]).sort((a, b) => a[0] - b[0])]));
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Nested whole fixture', false)`, [WORLD_VIEW],
  );
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
       ($1, $4, 'Root', NULL, false, NULL),
       ($2, $4, 'Leaf A', $1, true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326))),
       ($3, $4, 'Leaf B', $1, true, ST_Multi(ST_MakeEnvelope(10.5, 49.5, 11.5, 50.5, 4326)))`,
    [ROOT, LEAF_A, LEAF_B, WORLD_VIEW],
  );
  await place(MOUNTAIN, 'A mountain (nested whole fixture)', null);
  await offeredMembership(MOUNTAIN);
  await place(SPRINGS, 'A spring group (nested whole fixture)', null);
  await place(POND_A, 'A pond in A (nested whole fixture)', 10.497);
  await place(POND_B, 'A pond in B (nested whole fixture)', 10.503);
  await point(POND_A, 10.497);
  await point(POND_B, 10.503);
  await parts(SPRINGS, [POND_A, POND_B]);
  await parts(MOUNTAIN, [SPRINGS]);

  // Placing the mountain places its leaves, two levels down, by their coordinates.
  await assignRegionsForExperiences([MOUNTAIN], WORLD_VIEW);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a nested whole is shown and placed by its leaves (ADR-0211)', () => {
  it('places the whole where the places inside the whole nested in it are', async () => {
    // The spring group stands nowhere of its own, so its direct parts alone
    // would give the mountain no region at all.
    expect(await rows(MOUNTAIN)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
    const listedInB = await getExperiencesByRegion({
      params: { regionId: LEAF_B }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(listedInB.experiences.map(row => row.id)).toContain(MOUNTAIN);
  });

  it("rewrites the whole's rows in the statement that withdraws a pond's record two levels down", async () => {
    // A list's record of the pond in its spring group, then withdrawn from it (#2652).
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 10, $3, 'admitted', 'auto', NOW())`,
      [POND_B, SPRINGS, `${SPRINGS}-002`],
    );
    expect(await rows(MOUNTAIN)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [POND_B, SPRINGS]), 'former');
    // The pond still stands in B, and no reader is shown it there: the mountain
    // stays in B for a curator alone.
    expect(await rows(MOUNTAIN)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope']]);

    const check = unplacedAssertions.find(a => a.id === 'place-regions-out-of-step');
    const out = (await pool.query(check!.sql)).rows.filter(row => PLACES.includes(Number(row.experience_id)));
    expect(out).toEqual([]);
  });

  it("draws the ponds' pins under the whole, its card lists them, and its row counts them with no checkbox", async () => {
    // Each pin is its pond's: the place a reader is sent to, never a stored point.
    expect(await batch()).toEqual({ [MOUNTAIN]: [[POND_A, false], [POND_B, false]] });

    const card = await getExperienceLocations({
      params: { id: MOUNTAIN }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(card.locations.map(l => [l.id, l.own_pin])).toEqual([[POND_A, undefined], [POND_B, undefined]]);

    // The spring group has no pin, so a row asking one level down would keep
    // a checkbox whose untick takes back no visit.
    const list = await getExperiencesByRegion({
      params: { regionId: ROOT }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
    });
    expect(list.experiences.find(row => row.id === MOUNTAIN))
      .toMatchObject({ has_parts: true, location_count: 2, leaf_count: 2 });
  });

  it("keeps the nested whole's own pin to the nested whole: its pin opens it, never the whole above (#2534)", async () => {
    // The spring group as an area its ponds make, with a coordinate of its own.
    await offeredMembership(SPRINGS);
    await pool.query(
      `UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(10.2, 50.0), 4326) WHERE id = $1`, [SPRINGS],
    );
    await point(SPRINGS, 10.2);
    await assignRegionsForExperiences([MOUNTAIN, SPRINGS], WORLD_VIEW);

    expect(await batch()).toEqual({
      [MOUNTAIN]: [[POND_A, false], [POND_B, false]],
      [SPRINGS]: [[SPRINGS, true], [POND_A, false], [POND_B, false]],
    });

    const world = await getWorldPoints({ query: worldPointsQuerySchema.parse({ detail: 'markers' }) });
    const at = (place: number) => (world.placeId ?? []).flatMap((id, i) => (id === place ? [world.experienceId?.[i]] : []));
    expect(at(SPRINGS)).toEqual([SPRINGS]);
    // A pond of no kind is drawn once, for one of the two wholes it is a leaf of.
    expect(at(POND_A)).toHaveLength(1);
  });
});

describe("a traveller's tick on a pond the mountain's card lists", () => {
  it('ticks and unticks the pond two levels down, and not once no reader is shown the mountain', async () => {
    const id = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
    )).rows[0].id;
    const traveller = { id, role: 'user' } as Express.User;

    // The spring group holds no kind, so the pond is offered only through the mountain.
    expect((await markVisited({ params: { experienceId: POND_A }, body: {}, caller: traveller })).experienceId).toBe(POND_A);
    const { removed } = await unmarkVisited({ params: { experienceId: POND_A }, caller: traveller });
    expect(removed.map(visit => visit.experienceId)).toEqual([POND_A]);

    // A pond a curator made shape none keeps its point and no pin: the card
    // draws no row for it, so no tick by its id reaches it either.
    await pool.query(
      `UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1`, [POND_B, id],
    );
    await expect(markVisited({ params: { experienceId: POND_B }, body: {}, caller: traveller }))
      .rejects.toMatchObject({ statusCode: 404 });

    await pool.query(`DELETE FROM ${MEMBERSHIPS} WHERE experience_id = $1`, [MOUNTAIN]);
    await expect(markVisited({ params: { experienceId: POND_A }, body: {}, caller: traveller }))
      .rejects.toMatchObject({ statusCode: 404 });
  });
});
