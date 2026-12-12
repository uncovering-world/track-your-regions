import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import { assignExperienceToRegion } from '../controllers/experience/curationRegionController.js';
import { unplacedAssertions } from '../controllers/admin/dataAssertions/unplacedAssertions.js';

/**
 * A record with ground is placed by its ground alone (ADR-0252), against PostgreSQL: its
 * coordinate's leaf, every leaf holding 1 % of its own outline or, where none
 * does, 1 % of the part of it the leaves hold, so an outline mostly at sea is
 * placed by the land it covers, every leaf a line's end lies on, else that end's nearest leaf, and the nearest leaf
 * within 25 km of ground no leaf holds, a pin, an outline or a line measured
 * from itself, when no other lies within 1.5 times that distance. What ground
 * does not place, ground in a strait or past reach or a record with no ground, a
 * curator places by a region, and placement keeps it there. The
 * coarse fallback through a source's country for a record with no ground comes
 * with its first kind (#1676, #1677); nothing builds it yet.
 *
 * The fixture is a base-layer world view of its own, its leaves boxes where the
 * real borders run, each a division of its own carrying the attribution GADM's
 * loader writes under GADM's point of view: Zambia's Southern and Zimbabwe's
 * Matabeleland North on the Zambezi at Victoria Falls; Argentina's Misiones and
 * Brazil's Paraná at Iguazu; and Denmark's Hovedstaden and Sweden's Skåne either
 * side of the Øresund, 0.2° of water between them; Queensland's coast, with the
 * reef off it; and Dublin, with a hole in its middle where GADM's layer has none,
 * as it has over College Green. Places 9260–9272, divisions' GADM row ids 926000
 * on; all are deleted before and after.
 */

const VIEW = 'Ground alone fixture (ADR-0252)';
const UID_FROM = 926000;
const CURATOR = '00000000-0000-4000-8000-000000002973';
const PLACE = {
  victoriaFalls: 9260, iguazu: 9261, sliver: 9262, strait: 9263, nearSkane: 9264, nshima: 9265,
  reef: 9266, collegeGreen: 9267, straitOutline: 9268, openSea: 9269, seaPark: 9270, bridge: 9271, seaParkDk: 9272,
} as const;

type Box = [number, number, number, number];
type Leaf = [string, string, number, number, number, number, Box?];

/** The leaves: name, what GADM's point of view reads it as, the box west, south, east, north, and a hole in it. */
const LEAVES: Leaf[] = [
  ['Southern', 'ZM', 25.0, -17.9285, 26.5, -16.5],
  ['Matabeleland North', 'ZW', 25.0, -19.0, 26.5, -17.9285],
  ['Misiones', 'AR', -54.6, -26.0, -54.0, -25.6],
  ['Paraná', 'BR', -54.6, -25.6, -54.0, -25.2],
  ['Hovedstaden', 'DK', 12.3, 55.5, 12.6, 56.0],
  ['Skåne', 'SE', 12.8, 55.5, 13.2, 56.0],
  ['Queensland', 'AU', 145.0, -17.5, 146.0, -16.5],
  ['Dublin', 'IE', -6.4, 53.3, -6.1, 53.4, [-6.27, 53.34, -6.25, 53.35]],
];

let view = 0;
const leaves: Record<string, number> = {};
let caller: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACE)]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A leaf of the view, made of a division of its own, with GADM's country; its geometry is written after its member, which clears it. */
async function leaf(root: number, [name, key, west, south, east, north, hole]: Leaf, uid: number): Promise<number> {
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid],
  )).rows[0].id;
  const region = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, true) RETURNING id', [view, name, root],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region, division]);
  await pool.query(
    hole
      ? `UPDATE regions SET geom = ST_Multi(ST_Difference(ST_MakeEnvelope($2, $3, $4, $5, 4326), ST_MakeEnvelope($6, $7, $8, $9, 4326)))
          WHERE id = $1`
      : 'UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)) WHERE id = $1',
    hole ? [region, west, south, east, north, ...hole] : [region, west, south, east, north],
  );
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = $2`, [region, key],
  );
  return region;
}

/** A place a reader is shown, at a coordinate or with none, with a World Heritage record. */
async function place(id: number, name: string, at: [number, number] | null): Promise<void> {
  await pool.query(
    at
      ? `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`
      : 'INSERT INTO experiences (id, name) VALUES ($1, $2)',
    at ? [id, name, ...at] : [id, name],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [id, String(id)],
  );
}

/** The place's own outline, a box, on its kind record, as a run writes it; the place's copy follows. */
async function outline(id: number, west: number, south: number, east: number, north: number): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)), '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [id, west, south, east, north],
  );
}

/** The place's own line, from one point to another, on its kind record, as a run writes it; the place's copy follows. */
async function line(id: number, from: [number, number], to: [number, number]): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'line',
            ST_Multi(ST_MakeLine(ST_SetSRID(ST_MakePoint($2, $3), 4326), ST_SetSRID(ST_MakePoint($4, $5), 4326))),
            '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [id, ...from, ...to],
  );
}

/** The leaves of the view a place is listed in for readers, by name. */
async function placedIn(id: number): Promise<string[]> {
  const result = await pool.query<{ name: string }>(
    `SELECT r.name FROM experience_regions er
       JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
      WHERE er.experience_id = $1 AND er.listing = 'offered'
      ORDER BY r.name`,
    [id, view],
  );
  return result.rows.map(row => row.name);
}

/** The registry's keys of a place's countries under GADM's point of view. */
async function countriesOf(id: number): Promise<string[]> {
  const result = await pool.query<{ key: string }>(
    `SELECT DISTINCT c.key FROM place_countries(ARRAY[$1]::int[], (SELECT id FROM points_of_view WHERE key = 'gadm')) pc
       JOIN countries c ON c.id = pc.country_id ORDER BY c.key`,
    [id],
  );
  return result.rows.map(row => row.key);
}

const placeAgain = (ids: number[]) => assignRegionsForExperiences(ids, view);

/** Whether the check of what no region holds lists the place. */
async function heldByNoRegion(id: number): Promise<boolean> {
  const check = unplacedAssertions.find(a => a.id === 'held-by-no-region')!;
  return (await pool.query<{ experience_id: number }>(check.sql)).rows.some(row => row.experience_id === id);
}

beforeAll(async () => {
  await clear();
  view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  const root = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, NULL) RETURNING id', [view, 'World'],
  )).rows[0].id;
  for (const [n, row] of LEAVES.entries()) leaves[row[0]] = await leaf(root, row, UID_FROM + n);
  const user = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  );
  caller = { id: user.rows[0].id, role: 'admin' } as Express.User;
});

beforeEach(async () => {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACE)]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a record with ground placed by its ground alone (ADR-0252)', () => {
  it('stands Victoria Falls, with only a point on the Zambian bank, in its pin\'s leaf alone, and reads Zambia', async () => {
    await place(PLACE.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', [25.857, -17.924]);
    await placeAgain([PLACE.victoriaFalls]);
    expect(await placedIn(PLACE.victoriaFalls)).toEqual(['Southern']);
    expect(await countriesOf(PLACE.victoriaFalls)).toEqual(['ZM']);
  });

  it('places Iguazu, whose outline crosses the border, in both countries\' leaves by its outline', async () => {
    await place(PLACE.iguazu, 'Iguazu National Park', [-54.3, -25.7]);
    await outline(PLACE.iguazu, -54.5, -25.9, -54.1, -25.4);
    await placeAgain([PLACE.iguazu]);
    expect(await placedIn(PLACE.iguazu)).toEqual(['Misiones', 'Paraná']);
    expect(await countriesOf(PLACE.iguazu)).toEqual(['AR', 'BR']);
  });

  it('holds a share of an outline under 1 % to nothing: the floor places no sliver', async () => {
    // 0.002° of a 0.4° box reaches into Paraná: half a per cent.
    await place(PLACE.sliver, 'A park on the line', [-54.3, -25.7]);
    await outline(PLACE.sliver, -54.5, -25.998, -54.1, -25.598);
    await placeAgain([PLACE.sliver]);
    expect(await placedIn(PLACE.sliver)).toEqual(['Misiones']);
  });

  it('places an outline mostly at sea by the land it covers, and not in a leaf it clips by a sliver of that land', async () => {
    // A strip 1.9° long down the Øresund and out to sea: 0.2 % of it lies on Skåne's coast, under
    // the 1 % of the whole a land outline needs, and 0.5 % of that land on Hovedstaden's.
    await place(PLACE.seaPark, 'A sea park along Skåne\'s coast', null);
    await outline(PLACE.seaPark, 12.59999, 54.0, 12.802, 55.9);
    await placeAgain([PLACE.seaPark]);
    expect(await placedIn(PLACE.seaPark)).toEqual(['Skåne']);
    expect(await countriesOf(PLACE.seaPark)).toEqual(['SE']);
    expect(await heldByNoRegion(PLACE.seaPark)).toBe(false);
  });

  it('keeps the floor of the whole outline where a leaf holds 1 % of it, so a sliver of the other coast places nothing', async () => {
    // The same strip, reaching 0.02° onto Hovedstaden: 1.9 % of it lies there, and the 0.2 % on
    // Skåne, 9 % of its land, stays under the floor of the whole, as the Lower Saxony Wadden Sea
    // beside Hamburg's islands is in Niedersachsen alone.
    await place(PLACE.seaParkDk, 'A sea park along Hovedstaden\'s coast', null);
    await outline(PLACE.seaParkDk, 12.58, 54.0, 12.802, 55.9);
    await placeAgain([PLACE.seaParkDk]);
    expect(await placedIn(PLACE.seaParkDk)).toEqual(['Hovedstaden']);
  });

  it('places a bridge over the strait on both shores by its ends, one of them 20 m off the coast', async () => {
    // As Confederation Bridge: under 1 % of its length on either shore, one end in Hovedstaden and
    // the other 0.0003° (19 m) short of Skåne, whose leaf is its nearest by far.
    await place(PLACE.bridge, 'A bridge over the Øresund', null);
    await line(PLACE.bridge, [12.5995, 55.75], [12.7997, 55.75]);
    await placeAgain([PLACE.bridge]);
    expect(await placedIn(PLACE.bridge)).toEqual(['Hovedstaden', 'Skåne']);
    expect(await countriesOf(PLACE.bridge)).toEqual(['DK', 'SE']);
  });
});

describe('what ground does not place, a curator places by a region (ADR-0252 decisions 4 and 5)', () => {
  it('places a pin in the strait, as near Denmark as Sweden, nowhere, and the check lists it', async () => {
    await place(PLACE.strait, 'Oresund Connection', [12.7, 55.75]);
    await placeAgain([PLACE.strait]);
    expect(await placedIn(PLACE.strait)).toEqual([]);
    expect(await heldByNoRegion(PLACE.strait)).toBe(true);
  });

  it('places a pin far nearer one shore than the other in that shore\'s leaf, and the check is silent', async () => {
    await place(PLACE.nearSkane, 'A lighthouse off Skåne', [12.78, 55.75]);
    await placeAgain([PLACE.nearSkane]);
    expect(await placedIn(PLACE.nearSkane)).toEqual(['Skåne']);
    expect(await heldByNoRegion(PLACE.nearSkane)).toBe(false);
  });

  it('answers the strait pin with a curator\'s region, which a new placement keeps, and reads its country', async () => {
    await place(PLACE.strait, 'Oresund Connection', [12.7, 55.75]);
    await placeAgain([PLACE.strait]);
    await assignExperienceToRegion({ params: { id: PLACE.strait }, body: { regionId: leaves.Hovedstaden, reasonCode: 'missing-from-rule' }, caller });
    expect(await heldByNoRegion(PLACE.strait)).toBe(false);
    await placeAgain([PLACE.strait]);
    expect(await placedIn(PLACE.strait)).toEqual(['Hovedstaden']);
    expect(await countriesOf(PLACE.strait)).toEqual(['DK']);
  });

  it('places an outline at sea, 10 km off Queensland\'s coast and touching no leaf, in Queensland by its nearest leaf', async () => {
    // The reef's own outline and no coordinate, as the Great Barrier Reef holds: 0.1° east of the
    // coast at 17° S is 10.6 km, and no other leaf lies within 37.5 km.
    await place(PLACE.reef, 'A reef off Queensland', null);
    await outline(PLACE.reef, 146.1, -17.4, 146.6, -16.6);
    await placeAgain([PLACE.reef]);
    expect(await placedIn(PLACE.reef)).toEqual(['Queensland']);
    expect(await countriesOf(PLACE.reef)).toEqual(['AU']);
    expect(await heldByNoRegion(PLACE.reef)).toBe(false);
  });

  it('places an outline in a hole of the layer in the leaf around it, as College Green in Dublin', async () => {
    await place(PLACE.collegeGreen, 'College Green', null);
    await outline(PLACE.collegeGreen, -6.262, 53.3435, -6.258, 53.3445);
    await placeAgain([PLACE.collegeGreen]);
    expect(await placedIn(PLACE.collegeGreen)).toEqual(['Dublin']);
    expect(await countriesOf(PLACE.collegeGreen)).toEqual(['IE']);
  });

  it('places an outline in the strait, as near Denmark as Sweden, nowhere, and the check lists it', async () => {
    // 0.08° of water either side: 5.0 km to Hovedstaden and to Skåne.
    await place(PLACE.straitOutline, 'A shoal in the Øresund', null);
    await outline(PLACE.straitOutline, 12.68, 55.7, 12.72, 55.8);
    await placeAgain([PLACE.straitOutline]);
    expect(await placedIn(PLACE.straitOutline)).toEqual([]);
    expect(await heldByNoRegion(PLACE.straitOutline)).toBe(true);
  });

  it('places an outline past every leaf\'s reach nowhere, and the check lists it', async () => {
    // The North Sea, over 500 km from Hovedstaden, the nearest leaf of the fixture.
    await place(PLACE.openSea, 'A bank in the North Sea', null);
    await outline(PLACE.openSea, 3.0, 55.0, 3.2, 55.2);
    await placeAgain([PLACE.openSea]);
    expect(await placedIn(PLACE.openSea)).toEqual([]);
    expect(await heldByNoRegion(PLACE.openSea)).toBe(true);
  });

  it('places a record with no ground nowhere until a curator places it by a region, which a new placement keeps', async () => {
    await place(PLACE.nshima, 'Nshima', null);
    await placeAgain([PLACE.nshima]);
    expect(await placedIn(PLACE.nshima)).toEqual([]);
    await assignExperienceToRegion({ params: { id: PLACE.nshima }, body: { regionId: leaves.Southern, reasonCode: 'missing-from-rule' }, caller });
    await placeAgain([PLACE.nshima]);
    expect(await placedIn(PLACE.nshima)).toEqual(['Southern']);
    expect(await countriesOf(PLACE.nshima)).toEqual(['ZM']);
  });
});
