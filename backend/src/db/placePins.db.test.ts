import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { recordIds, setListed } from '../testSupport/listings.js';
import {
  getExperienceLocations, getRegionExperienceLocations,
} from '../controllers/experience/experienceLocationController.js';
import { getExperiencePicture } from '../controllers/experience/experiencePictureController.js';
import { getExperience, getExperiencesByRegion } from '../controllers/experience/experienceQueryController.js';
import { getVisitedIds } from '../controllers/experience/experienceVisitController.js';
import { markPlacesVisited } from '../controllers/experience/placesVisitController.js';
import { getWorldPoints } from '../controllers/experience/worldPointsController.js';
import {
  experienceLocationsQuerySchema, experiencesByRegionQuerySchema, regionLocationsQuerySchema, worldPointsQuerySchema,
} from '../types/index.js';

/**
 * Where a reader finds a place (ADR-0232 decision 3), against PostgreSQL: a
 * place is one pin, whatever number of sources placed it, and a whole is its
 * leaves' pins. Every reader of "where" answers so — a region's batch, the
 * place's own read, the world layer, the region's list and its count, the
 * hover card's picture and a traveller's *Mark all*.
 *
 * The fixture is Seville's World Heritage site (9250), shown by its three
 * components and no pin of its own: the cathedral (9251), also a place of
 * worship of its own, the Alcázar (9252) and the Archivo de Indias (9253); and
 * a museum in Madrid (9254) whose two sources' records report coordinates 8 m
 * apart, as two sources may place one place. A world view of its
 * own (9250) holds a root (9250), the cathedral's quarter (9251), the
 * Alcázar's (9252) and Madrid (9253). Deleted before and after; the
 * dependants cascade.
 */

const WORLD_VIEW = 9250;
const ROOT = 9250;
const CENTRE = 9251;
const SOUTH = 9252;
const MADRID = 9253;
const SEVILLE = 9250;
const CATHEDRAL = 9251;
const ALCAZAR = 9252;
const ARCHIVO = 9253;
const MUSEUM = 9254;
/** Two parts of the museum, which one test gives it. */
const WING = 9255;
const ANNEX = 9256;
const PLACES = [SEVILLE, CATHEDRAL, ALCAZAR, ARCHIVO, MUSEUM, WING, ANNEX];
const TRAVELLER = '00000000-0000-4000-8000-000000009250';
const ALCAZAR_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Alcazar%20fixture.jpg';

let userId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

/** A place at `lon`, `lat`, or nowhere of its own. */
async function place(id: number, name: string, lon: number | null, lat: number | null): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, lat],
  );
}

/**
 * A published record of the place in a kind, of the source `sourceId`, under
 * an id of its scheme: the place's id for a World Heritage site, else an item;
 * reporting the coordinate `at` where one is given.
 */
async function kindRecord(id: number, sourceId: number, at: [number, number] | null = null): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW(), ST_SetSRID(ST_MakePoint($4, $5), 4326) FROM experience_sources s WHERE s.id = $2`,
    [id, sourceId, sourceId === 1 ? `${id}` : `Q${id}00${sourceId}`, at?.[0] ?? null, at?.[1] ?? null],
  );
}

/** A component of Seville's site, or of the whole named, its record in the whole under the list's reference. */
async function component(id: number, name: string, ref: string, lon: number, lat: number, whole = SEVILLE): Promise<void> {
  await place(id, name, lon, lat);
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3)`,
    [id, whole, ref],
  );
}

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
const admin = { id: 1, role: 'admin' } as Express.User;

/** The region batch's pins under `region`, as [pin's place, the object, own_pin] per object, in the read's order. */
async function batch(region = ROOT): Promise<Record<number, Array<[number, number, boolean]>>> {
  const { locationsByExperience } = await getRegionExperienceLocations({
    params: { regionId: region }, query: regionLocationsQuerySchema.parse({}),
  });
  return Object.fromEntries(PLACES.filter(id => locationsByExperience[id])
    .map(id => [id, locationsByExperience[id].map(l => [l.id, l.experience_id, l.own_pin === true] as [number, number, boolean])]));
}

/** The world layer's markers of the fixture, as [pin's place, the object its card opens]. */
async function markers(): Promise<Array<[number, number]>> {
  const world = await getWorldPoints({ query: worldPointsQuerySchema.parse({ detail: 'markers' }) });
  return (world.placeId ?? []).flatMap((id, i) => (PLACES.includes(id) ? [[id, world.experienceId![i]] as [number, number]] : []))
    .sort((a, b) => a[0] - b[0]);
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;
  await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Place pins fixture', false)`, [WORLD_VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
       ($1, $5, 'Root', NULL, false, NULL),
       ($2, $5, 'Santa Cruz (pins fixture)', $1, true, ST_Multi(ST_MakeEnvelope(-6.0, 37.384, -5.98, 37.40, 4326))),
       ($3, $5, 'El Arenal (pins fixture)', $1, true, ST_Multi(ST_MakeEnvelope(-6.0, 37.37, -5.98, 37.384, 4326))),
       ($4, $5, 'Madrid (pins fixture)', $1, true, ST_Multi(ST_MakeEnvelope(-3.8, 40.3, -3.6, 40.5, 4326)))`,
    [ROOT, CENTRE, SOUTH, MADRID, WORLD_VIEW],
  );

  // A serial World Heritage site has no coordinate of its own (ADR-0218): it is its components.
  await place(SEVILLE, 'Cathedral, Alcázar and Archivo de Indias in Seville (pins fixture)', null, null);
  await kindRecord(SEVILLE, 1);
  await component(CATHEDRAL, 'Seville Cathedral (pins fixture)', '383-001', -5.9931, 37.3858);
  await kindRecord(CATHEDRAL, 4);
  await component(ALCAZAR, 'Alcázar of Seville (pins fixture)', '383-002', -5.9910, 37.3831);
  await pool.query(
    `UPDATE experiences SET image_url = $2, metadata = jsonb_build_object('imageCredit', jsonb_build_object('author', 'E.5', 'license', 'CC0'))
      WHERE id = $1`,
    [ALCAZAR, ALCAZAR_PICTURE],
  );
  await component(ARCHIVO, 'Archivo de Indias (pins fixture)', '383-003', -5.9925, 37.3846);

  // A museum two sources place 8 m apart: one place, one coordinate.
  await place(MUSEUM, 'Madrid museum (pins fixture)', -3.6921, 40.4138);
  await kindRecord(MUSEUM, 2, [-3.6921, 40.4138]);
  await kindRecord(MUSEUM, 5, [-3.6920, 40.4138]);

});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a place is one pin, and a whole its leaves\' (ADR-0232 decision 3)', () => {
  it("answers Seville's site as its three components in the list's order, and no pin of its own", async () => {
    expect((await pool.query('SELECT shape, pin FROM experiences WHERE id = $1', [SEVILLE])).rows)
      .toEqual([{ shape: 'none', pin: null }]);
    expect(await batch()).toEqual({
      [SEVILLE]: [[CATHEDRAL, SEVILLE, false], [ALCAZAR, SEVILLE, false], [ARCHIVO, SEVILLE, false]],
      // The cathedral is a place of worship of its own too, and its own row is its pin.
      [CATHEDRAL]: [[CATHEDRAL, CATHEDRAL, true]],
      [MUSEUM]: [[MUSEUM, MUSEUM, true]],
    });

    const own = await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(own.locations.map(l => [l.id, l.external_ref, l.is_part, l.longitude, l.latitude])).toEqual([
      [CATHEDRAL, '383-001', true, -5.9931, 37.3858],
      [ALCAZAR, '383-002', true, -5.991, 37.3831],
      [ARCHIVO, '383-003', true, -5.9925, 37.3846],
    ]);
    expect(own.totalLocations).toBe(3);
  });

  it("answers a reader's read of a place two sources placed as one row, the place itself", async () => {
    const own = await getExperienceLocations({
      params: { id: MUSEUM }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(own.locations.map(l => l.id)).toEqual([MUSEUM]);
    for (const key of ['ordinal', 'created_at', 'curation_state', 'own_point']) {
      expect(own.locations[0]).not.toHaveProperty(key);
    }
  });

  it("names no component by its site and reference alone, and keeps a name of its own that starts with the site's", async () => {
    const site = 'Cathedral, Alcázar and Archivo de Indias in Seville (pins fixture)';
    // The list names the Archivo's line nothing, so the run named the part for
    // its site with the reference; the Alcázar's name is its own.
    await pool.query('UPDATE experiences SET name = $2 WHERE id = $1', [ARCHIVO, `${site} (383-003)`]);
    await pool.query('UPDATE experiences SET name = $2 WHERE id = $1', [ALCAZAR, `${site} (Alcázar)`]);
    const own = await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(own.locations.map(l => [l.id, l.name, l.external_ref])).toEqual([
      [CATHEDRAL, 'Seville Cathedral (pins fixture)', '383-001'],
      [ALCAZAR, `${site} (Alcázar)`, '383-002'],
      [ARCHIVO, null, '383-003'],
    ]);
  });

  it('draws a place two sources placed as one pin, on every read', async () => {
    expect((await batch())[MUSEUM]).toHaveLength(1);
    expect((await markers()).filter(([id]) => id === MUSEUM)).toEqual([[MUSEUM, MUSEUM]]);
    const list = await getExperiencesByRegion({
      params: { regionId: MADRID }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(list.experiences.find(e => e.id === MUSEUM)).toMatchObject({ location_count: 1, longitude: -3.6921, latitude: 40.4138 });
  });

  it("draws each component once on the world layer, the cathedral opening its own card, and the site never", async () => {
    expect(await markers()).toEqual([[CATHEDRAL, CATHEDRAL], [ALCAZAR, SEVILLE], [ARCHIVO, SEVILLE], [MUSEUM, MUSEUM]]);
    const world = await getWorldPoints({ query: worldPointsQuerySchema.parse({ detail: 'markers' }) });
    const at = (world.placeId ?? []).indexOf(CATHEDRAL);
    expect(world.kinds?.[at]?.map(kind => kind.kindId).sort()).toEqual([1, 4]);
    // The heat counts the site once (ADR-0333): the cathedral, a place of worship, weighs one, and the
    // site's other two places share its one, though all three stand in a tenth of a degree (#3100).
    const heat = await getWorldPoints({ query: worldPointsQuerySchema.parse({}) });
    const seville = heat.lng.findIndex((lng, i) => Math.abs(lng + 5.992) < 0.01 && Math.abs(heat.lat[i] - 37.384) < 0.01);
    expect(heat.weight![seville]).toBe(2);
  });

  it('counts a place with a pin of its own and parts drawn beside it once in the heat (ADR-0333)', async () => {
    // As Pompeii is: a place on the map itself, whose houses are its parts and no places of a kind of their own.
    await pool.query(`UPDATE experiences SET shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1`, [MUSEUM, userId]);
    await component(WING, 'East wing (pins fixture)', '9254-001', -3.6915, 40.4141, MUSEUM);
    await component(ANNEX, 'Annex (pins fixture)', '9254-002', -3.6930, 40.4135, MUSEUM);
    expect((await markers()).filter(([, object]) => object === MUSEUM)).toEqual([[MUSEUM, MUSEUM], [WING, MUSEUM], [ANNEX, MUSEUM]]);
    const heat = await getWorldPoints({ query: worldPointsQuerySchema.parse({}) });
    const madrid = heat.lng.findIndex((lng, i) => Math.abs(lng + 3.692) < 0.01 && Math.abs(heat.lat[i] - 40.414) < 0.01);
    expect(heat.weight![madrid]).toBe(1);
  });

  it("counts the site's places in its region's list, and frames it by them with no coordinate (#2122)", async () => {
    const list = await getExperiencesByRegion({
      params: { regionId: ROOT }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
    });
    const site = list.experiences.find(e => e.id === SEVILLE);
    expect(site).toMatchObject({ location_count: 3, longitude: null, latitude: null });
    expect(site?.focus?.bbox).toEqual([-5.9931, 37.3831, -5.991, 37.3858]);
    const card = await getExperience({ params: { id: SEVILLE }, caller: undefined });
    expect(card.focus?.bbox).toEqual([-5.9931, 37.3831, -5.991, 37.3858]);
  });

  it('names the site a listed place is a part of, and none on the site or on a place in no other (#3268)', async () => {
    const partOf = async () => {
      const list = await getExperiencesByRegion({
        params: { regionId: ROOT }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
      });
      return Object.fromEntries(list.experiences.filter(e => PLACES.includes(e.id)).map(e => [e.id, e.part_of]));
    };
    expect(await partOf()).toEqual({ [SEVILLE]: undefined, [CATHEDRAL]: [SEVILLE], [MUSEUM]: undefined });
    // A part no reader is offered in the site has no pin there, so the list reads it by itself.
    await pool.query('UPDATE whole_leaves SET offered = false WHERE whole_id = $1 AND leaf_id = $2', [SEVILLE, CATHEDRAL]);
    expect((await partOf())[CATHEDRAL]).toBeUndefined();
  });

  it("marks which of the places lie in the region asked, on the place's read and on the region's batch, which draws all three", async () => {
    const own = await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({ regionId: SOUTH }), caller: undefined,
    });
    expect(own.locations.map(l => [l.id, l.in_region])).toEqual([[CATHEDRAL, false], [ALCAZAR, true], [ARCHIVO, false]]);
    const { locationsByExperience } = await getRegionExperienceLocations({
      params: { regionId: SOUTH }, query: regionLocationsQuerySchema.parse({}),
    });
    expect(locationsByExperience[SEVILLE]?.map(l => [l.id, l.in_region]))
      .toEqual([[CATHEDRAL, false], [ALCAZAR, true], [ARCHIVO, false]]);
  });

  it('shows a curator a component no reader is shown yet, and a reader not', async () => {
    // The Archivo's record in the site arrives from a gated source, unread (#2652).
    await pool.query(`DELETE FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND whole_id = $2`, [ARCHIVO, SEVILLE]);
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, curation_state) VALUES ($1, $2, 10, '383-003', 'pending')`,
      [ARCHIVO, SEVILLE],
    );
    const read = async (caller: Express.User | undefined) => (await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({}), caller,
    })).locations.map(l => [l.id, l.unread]);
    expect(await read(undefined)).toEqual([[CATHEDRAL, false], [ALCAZAR, false]]);
    // The curator's card says it waits for review.
    expect(await read(admin)).toEqual([[CATHEDRAL, false], [ALCAZAR, false], [ARCHIVO, true]]);
    expect((await batch())[SEVILLE]?.map(([id]) => id)).toEqual([CATHEDRAL, ALCAZAR]);

    // Turned down by a curator, it stays unread (ADR-0053), and its record's mark says which (#859).
    await pool.query(
      `UPDATE ${MEMBERSHIPS} SET refused_at = NOW() WHERE experience_id = $1 AND whole_id = $2 AND source_id = 10`,
      [ARCHIVO, SEVILLE],
    );
    const refused = (await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({}), caller: admin,
    })).locations.map(l => [l.id, l.unread, l.refused]);
    expect(refused).toEqual([[CATHEDRAL, false, false], [ALCAZAR, false, false], [ARCHIVO, true, true]]);
  });

  it('shows a curator no component its source withdrew, nor frames the site by it', async () => {
    // The Archivo stood outside the frame of the other two, and the World
    // Heritage list stops giving it.
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-5.95, 37.40), 4326) WHERE id = $1', [ARCHIVO]);
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [ARCHIVO, SEVILLE]), 'former');
    const ids = (await getExperienceLocations({
      params: { id: SEVILLE }, query: experienceLocationsQuerySchema.parse({}), caller: admin,
    })).locations.map(l => l.id);
    expect(ids).toEqual([CATHEDRAL, ALCAZAR]);
    const card = await getExperience({ params: { id: SEVILLE }, caller: admin });
    expect(card.focus?.bbox).toEqual([-5.9931, 37.3831, -5.991, 37.3858]);
  });

  it("answers the hover card a component's own picture, and the site's own when the site is asked", async () => {
    const part = await getExperiencePicture({ params: { id: SEVILLE }, query: { placeId: ALCAZAR } });
    expect(part.part?.image_url).toBe(ALCAZAR_PICTURE);
    expect((await getExperiencePicture({ params: { id: SEVILLE }, query: { placeId: SEVILLE } })).part).toBeNull();
    // A place the site does not show is no part of it.
    expect((await getExperiencePicture({ params: { id: SEVILLE }, query: { placeId: MUSEUM } })).part).toBeNull();
  });
});

describe('"Mark all" ticks the places, never a point', () => {
  it('marks the three components on the components, and in a region only the one there', async () => {
    const inSouth = await markPlacesVisited({ params: { experienceId: SEVILLE }, query: { regionId: SOUTH }, caller: traveller() });
    expect(inSouth).toMatchObject({ regionId: SOUTH, placesMarked: 1 });
    const held = async () => (await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM user_visits WHERE user_id = $1 ORDER BY 1', [userId],
    )).rows.map(row => row.experience_id);
    expect(await held()).toEqual([ALCAZAR]);

    const all = await markPlacesVisited({ params: { experienceId: SEVILLE }, query: {}, caller: traveller() });
    expect(all.placesMarked).toBe(3);
    expect(all.ticked.map(t => t.visitOf.id)).toEqual([CATHEDRAL, ARCHIVO]);
    expect(await held()).toEqual([CATHEDRAL, ALCAZAR, ARCHIVO]);
  });

  it('marks a place two sources placed once', async () => {
    const marked = await markPlacesVisited({ params: { experienceId: MUSEUM }, query: {}, caller: traveller() });
    expect(marked).toMatchObject({ placesMarked: 1, ticked: [expect.objectContaining({ visitOf: { of: 'place', id: MUSEUM } })] });
  });

  it('counts the places it can mark: a component a curator made shape none is no place of the "k of N"', async () => {
    // The Archivo keeps its published record, and has no pin to list it by.
    await pool.query(
      `UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1`, [ARCHIVO, userId],
    );
    expect((await pool.query('SELECT pin FROM experiences WHERE id = $1', [ARCHIVO])).rows).toEqual([{ pin: null }]);

    expect((await markPlacesVisited({ params: { experienceId: SEVILLE }, query: {}, caller: traveller() })).placesMarked).toBe(2);
    const { wholeProgress } = await getVisitedIds({ query: {}, caller: traveller() });
    expect(wholeProgress.find(whole => whole.experienceId === SEVILLE)).toEqual({ experienceId: SEVILLE, visited: 2, total: 2 });
    const list = await getExperiencesByRegion({
      params: { regionId: ROOT }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
    });
    expect(list.experiences.find(row => row.id === SEVILLE)).toMatchObject({ leaf_count: 2 });
  });
});
