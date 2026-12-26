import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BorderAsk } from '../../api/responses/borderAsk.js';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { assignExperiencesToRegions } from '../../services/sync/regionAssignmentService.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { borderAnswerBodySchema, correctPlaceBodySchema, reviewQueueQuerySchema } from '../../types/index.js';
import { answerBorderAsk } from './borderAskAnswers.js';
import { queryBorderAsks } from './borderAsks.js';
import { correctPlace } from './placeCorrectionController.js';
import { getReviewQueue } from './reviewQueueController.js';
import { unplacedAssertions } from '../admin/dataAssertions/unplacedAssertions.js';

// The outline read a moved point asks for runs after the response (#3293); here, which places it asks.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

/**
 * A point near a border is asked which side it is on (#2999, ADR-0252),
 * against PostgreSQL. The fixture is a base-layer world view of its own, its
 * leaves boxes drawn where the real lines run near four places, each leaf
 * carrying GADM's country:
 *
 * - The Darresham chapel stands on the Iranian bank of the Aras, but its point
 *   lies 262 m inside GADM's Nakhchivan: the line is drawn off.
 * - Drobeta's castrum is in Romania, but the World Heritage list gives it the
 *   point it gives Trajan's Bridge too, 258 m inside Serbia's Borski: the
 *   point is off, and approximate, so it is asked up to 1,400 m from a line.
 * - Castel Sant'Angelo lies 657 m from the Vatican's wall: beyond 400 m, it is
 *   not asked.
 * - The Marmore falls lie 222 m from the line between Terni and Rieti, two
 *   provinces of one country: a leaf of the same country is asked as well.
 * - Glienicke Bridge spans the Havel between Berlin and Brandenburg. Its point
 *   lies 48 m inside Berlin, and its own line, 332 m long, places it on both
 *   banks: asked while it has only its point, never once it has its line.
 * - The Church of the Redeemer at Sacrow stands 61 m inside Brandenburg, with
 *   an outline 4 km off that does not reach it, as Fort Massac's and Ayla's
 *   do on the development catalogue: the outline places nothing, so it is asked.
 * - A footbridge drawn in Brandenburg whose point is given 200 m inside Berlin:
 *   its line places it in Brandenburg and its point in Berlin, so it is in
 *   both and not asked, as Sarasin Bridge is on the development catalogue
 *   (its line in Phang Nga alone, GADM's coast short of Phuket, its point in
 *   Phuket): a place with a ground of its own is in every leaf its ground and
 *   its point give it.
 *
 * Places 92990–92997, divisions' GADM row ids 929900 on; all are deleted
 * before and after.
 */

const VIEW = 'Border ask fixture (#2999)';
const OTHER_VIEW = 'Border ask fixture, not the base layer (#2999)';
const SECOND_BASE = 'Border ask fixture, the base layer imported again (#2999)';
const UID_FROM = 929900;
const CURATOR = '00000000-0000-4000-8000-000000002999';
const SCOPED = '00000000-0000-4000-8000-000000002998';
const PLACE = { darresham: 92990, drobeta: 92991, castel: 92992, marmore: 92993, folded: 92994, glienicke: 92995, sacrow: 92996, footbridge: 92997 } as const;

type Leaf = [string, string, number, number, number, number];

/**
 * The leaves: name, GADM's country, the box west, south, east, north. A box's
 * east-west edge is a great circle on the ground, which bows poleward between
 * its ends, so those boxes are narrow, and their edge lies where the real line does.
 */
const LEAVES: Leaf[] = [
  ['Nakhchivan', 'AZ', 45.44, 38.987644, 45.46, 39.2],
  ['West Azarbaijan', 'IR', 45.44, 38.8, 45.46, 38.987644],
  ['Borski', 'RS', 22.656, 44.4, 22.677, 44.61899],
  ['Mehedinți', 'RO', 22.656, 44.61899, 22.677, 44.9],
  ['Vatican City', 'VA', 12.4, 41.85, 12.45838, 41.95],
  ['Roma', 'IT', 12.45838, 41.85, 12.6, 41.95],
  ['Terni', 'IT', 12.6, 42.45, 12.71, 42.65],
  ['Rieti', 'IT', 12.71, 42.45, 12.9, 42.65],
  ['Brandenburg', 'DE', 13.0, 52.35, 13.0908, 52.45],
  ['Berlin', 'DE', 13.0908, 52.35, 13.2, 52.45],
];

let view = 0;
const leaves: Record<string, number> = {};
let admin: Express.User;
let scoped: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACE)]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = ANY($1))', [[VIEW, OTHER_VIEW, SECOND_BASE]]);
  await pool.query('DELETE FROM world_views WHERE name = ANY($1)', [[VIEW, OTHER_VIEW, SECOND_BASE]]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
  // The scoped curator's assignment names the admin who made it, which refuses the admin's delete.
  await pool.query(
    'DELETE FROM curator_assignments WHERE user_id IN (SELECT id FROM users WHERE uuid = ANY($1::text[]))', [[SCOPED, CURATOR]],
  );
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[SCOPED, CURATOR]]);
}

/** A leaf of the view, made of a division of its own, with GADM's country; its geometry is written after its member, which clears it. */
async function leaf(root: number, [name, key, west, south, east, north]: Leaf, uid: number, inView = view): Promise<number> {
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid],
  )).rows[0].id;
  const region = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, true) RETURNING id', [inView, name, root],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region, division]);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)) WHERE id = $1', [region, west, south, east, north]);
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = $2`, [region, key],
  );
  return region;
}

/**
 * A place readers are shown, at a coordinate, with a World Heritage record
 * that gives it that point, read roughly where `rough` says so, as the list
 * gives Drobeta the point of Trajan's Bridge.
 */
async function place(id: number, name: string, at: [number, number], rough: 'shared' | null = null): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, ...at],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_location, reported_location_rough)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), ST_SetSRID(ST_MakePoint($3, $4), 4326), $5
       FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [id, String(id), ...at, rough],
  );
}

/** The place's own line or outline, read from OpenStreetMap onto its first kind record, as a run writes it; the place's copy follows by trigger. */
async function ground(id: number, role: 'line' | 'outline', wkt: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $2, ST_GeomFromText($3, 4326), '{way/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL ORDER BY r.id LIMIT 1`,
    [id, role, wkt],
  );
}

/** The leaves near a place's point, as placement wrote them. */
async function borderLeaves(id: number): Promise<number> {
  return (await pool.query('SELECT 1 FROM experience_border_leaves WHERE experience_id = $1', [id])).rowCount ?? 0;
}

/** The card of a place, as the queue reads it for an admin, or undefined where it is not asked. */
async function card(id: number): Promise<BorderAsk | undefined> {
  const read = await queryBorderAsks([id], { params: [admin.id], membershipSourceFilter: '', membershipScopeFilter: 'TRUE' });
  const row = read.rows[0] as { border_ask: unknown } | undefined;
  return row && BorderAsk.parse(row.border_ask);
}

/** The leaves of the view a place is listed in for readers, by name. */
async function placedIn(id: number): Promise<string[]> {
  const result = await pool.query<{ name: string }>(
    `SELECT r.name FROM experience_regions er
       JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
      WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`,
    [id, view],
  );
  return result.rows.map(row => row.name);
}

const answer = (id: number, body: unknown, caller = admin) => answerBorderAsk({
  params: { id }, body: borderAnswerBodySchema.parse(body), caller,
});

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
  admin = { id: user.rows[0].id, role: 'admin' } as Express.User;
  // A curator of Art Museums alone, whose scope holds no World Heritage place.
  const other = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A museums curator', 'curator') RETURNING id`, [SCOPED],
  );
  scoped = { id: other.rows[0].id, role: 'curator' } as Express.User;
  await pool.query(
    `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
     SELECT $1, 'source', s.id, $2 FROM experience_sources s WHERE s.name = 'Art Museums'`, [scoped.id, admin.id],
  );
});

beforeEach(async () => {
  vi.mocked(readOutlinesAfterCommit).mockClear();
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACE)]);
  await place(PLACE.darresham, 'Darresham Chapel', [45.4522222, 38.99]);
  await place(PLACE.drobeta, 'Drobeta', [22.6666667, 44.6166667], 'shared');
  await place(PLACE.castel, "Castel Sant'Angelo", [12.4663, 41.9031]);
  await place(PLACE.marmore, 'Cascata delle Marmore', [12.7073, 42.5524]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('which places are asked which side of a border they are on', () => {
  it('asks the Darresham chapel, 262 m from West Azarbaijan, naming both sides and their countries', async () => {
    expect(await card(PLACE.darresham)).toEqual({
      latitude: 38.99, longitude: 45.4522222, approximate: null, sharedWith: [],
      pointSource: expect.objectContaining({ name: 'UNESCO World Heritage Sites' }), reachM: 400,
      leaf: { regionId: leaves.Nakhchivan, name: 'Nakhchivan', country: 'Azerbaijan', layer: VIEW },
      near: [{ regionId: leaves['West Azarbaijan'], name: 'West Azarbaijan', country: 'Iran', layer: VIEW, metres: 262 }],
    });
  });

  it('asks Drobeta, whose point is approximate, with a reach of 1,400 m', async () => {
    expect(await card(PLACE.drobeta)).toMatchObject({
      approximate: 'shared', reachM: 1400,
      leaf: { name: 'Borski', country: 'Serbia' },
      near: [{ name: 'Mehedinți', country: 'Romania', metres: 258 }],
    });
  });

  it("does not ask Castel Sant'Angelo, 657 m from the Vatican's wall, beyond 400 m", async () => {
    expect(await card(PLACE.castel)).toBeUndefined();
    // The leaf is written all the same, within the widest reach: an approximate point there would be asked.
    const rows = await pool.query('SELECT metres FROM experience_border_leaves WHERE experience_id = $1 AND NOT holds', [PLACE.castel]);
    expect(rows.rows).toEqual([{ metres: 657 }]);
  });

  it('asks a place near a leaf of its own country: the Marmore falls, between Terni and Rieti', async () => {
    expect(await card(PLACE.marmore)).toMatchObject({
      leaf: { name: 'Terni', country: 'Italy' }, near: [{ name: 'Rieti', country: 'Italy', metres: 222 }],
    });
  });

  it('asks Glienicke Bridge by its point, and no more once its own line places it on both banks', async () => {
    await place(PLACE.glienicke, 'Glienicke Bridge', [13.0915, 52.4133]);
    expect(await card(PLACE.glienicke)).toMatchObject({
      leaf: { name: 'Berlin' }, near: [{ name: 'Brandenburg', metres: 48 }],
    });
    await ground(PLACE.glienicke, 'line', 'MULTILINESTRING((13.0887 52.4138, 13.0933 52.4128))');
    // Still a point, drawn with its line, and placed by that line in both leaves.
    const shape = await pool.query('SELECT shape, path IS NOT NULL AS lined FROM experiences WHERE id = $1', [PLACE.glienicke]);
    expect(shape.rows).toEqual([{ shape: 'point', lined: true }]);
    expect(await placedIn(PLACE.glienicke)).toEqual(['Berlin', 'Brandenburg']);
    expect(await borderLeaves(PLACE.glienicke)).toBe(0);
    expect(await card(PLACE.glienicke)).toBeUndefined();
  });

  it('asks the Sacrow church by its point, whose outline lies 4 km off and places nothing', async () => {
    await place(PLACE.sacrow, 'Church of the Redeemer, Sacrow', [13.0899, 52.4300]);
    await ground(PLACE.sacrow, 'outline', 'MULTIPOLYGON(((13.03 52.40, 13.04 52.40, 13.04 52.41, 13.03 52.41, 13.03 52.40)))');
    const shape = await pool.query('SELECT shape, boundary IS NOT NULL AS outlined FROM experiences WHERE id = $1', [PLACE.sacrow]);
    expect(shape.rows).toEqual([{ shape: 'point', outlined: true }]);
    expect(await placedIn(PLACE.sacrow)).toEqual(['Brandenburg']);
    expect(await card(PLACE.sacrow)).toMatchObject({
      leaf: { name: 'Brandenburg' }, near: [{ name: 'Berlin', metres: 61 }],
    });
  });

  it('does not ask a footbridge whose line lies only across the border from its point: both place it', async () => {
    await place(PLACE.footbridge, 'Footbridge given off', [13.0938, 52.42]);
    await ground(PLACE.footbridge, 'line', 'MULTILINESTRING((13.086 52.42, 13.089 52.42))');
    expect(await placedIn(PLACE.footbridge)).toEqual(['Berlin', 'Brandenburg']);
    expect(await borderLeaves(PLACE.footbridge)).toBe(0);
    expect(await card(PLACE.footbridge)).toBeUndefined();
  });

  it('is reported by the Catalogue Checks where the borders kept near its point are not those near it (#3351)', async () => {
    const check = unplacedAssertions.find(a => a.id === 'place-regions-out-of-step')!;
    const told = async () => (await pool.query(check.sql)).rows
      .filter(row => row.experience_id === PLACE.darresham).map(row => check.describe(row));
    expect(await told()).toEqual([]);
    await pool.query('UPDATE experience_border_leaves SET metres = 900 WHERE experience_id = $1 AND NOT holds', [PLACE.darresham]);
    expect(await told()).toEqual([expect.stringMatching(/ and West Azarbaijan: is kept as 900 m from the region, but is \d+ m from it/)]);
  });

  it('lists the asks in the review queue, in the kind of their own', async () => {
    const queue = await getReviewQueue({ query: reviewQueueQuerySchema.parse({ q: 'Darresham Chapel' }), caller: admin });
    expect(queue.order).toEqual([expect.objectContaining({ kind: 'border-asks', id: PLACE.darresham })]);
    expect(queue.borderAsks).toEqual([expect.objectContaining({ id: PLACE.darresham, kind: 'border-asks' })]);
  });

  it('does not ask a place folded into another', async () => {
    await place(PLACE.folded, 'Darresham Chapel, again', [45.4522222, 38.99]);
    expect(await card(PLACE.folded)).toBeDefined();
    await pool.query('UPDATE experiences SET merged_into_id = $2 WHERE id = $1', [PLACE.folded, PLACE.darresham]);
    expect(await card(PLACE.folded)).toBeUndefined();
  });

  it('writes nothing for a world view that is not the base layer', async () => {
    const other = (await pool.query<{ id: number }>(
      'INSERT INTO world_views (name, is_default) VALUES ($1, false) RETURNING id', [OTHER_VIEW],
    )).rows[0].id;
    const written = await pool.query<{ n: number }>('SELECT refresh_place_border_leaves(ARRAY[$1::int], $2) AS n', [PLACE.darresham, other]);
    expect(written.rows[0].n).toBe(0);
    await pool.query('DELETE FROM world_views WHERE id = $1', [other]);
  });

  it('asks in the oldest base-layer view alone, when the base layer is imported again beside it', async () => {
    expect((await pool.query('SELECT border_ask_world_view() AS id')).rows[0].id).toBe(view);
    const second = (await pool.query<{ id: number }>(
      `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [SECOND_BASE],
    )).rows[0].id;
    const root = (await pool.query<{ id: number }>(
      'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, NULL) RETURNING id', [second, 'World'],
    )).rows[0].id;
    await leaf(root, LEAVES[0], UID_FROM + 50, second);
    await leaf(root, LEAVES[1], UID_FROM + 51, second);
    await assignExperiencesToRegions(second);
    const inSecond = await pool.query(
      `SELECT 1 FROM experience_border_leaves bl JOIN regions r ON r.id = bl.region_id
        WHERE bl.experience_id = $1 AND r.world_view_id = $2`, [PLACE.darresham, second],
    );
    expect(inSecond.rowCount).toBe(0);
    // One question, in the view asked: not "in Nakhchivan, or in Nakhchivan?".
    expect(await card(PLACE.darresham)).toMatchObject({
      leaf: { regionId: leaves.Nakhchivan }, near: [{ regionId: leaves['West Azarbaijan'] }],
    });
    await answer(PLACE.darresham, { answer: 'stands', regionId: leaves.Nakhchivan });
    expect(await card(PLACE.darresham)).toBeUndefined();
    await pool.query('DELETE FROM regions WHERE world_view_id = $1', [second]);
    await pool.query('DELETE FROM world_views WHERE id = $1', [second]);
  });
});

describe('the three answers', () => {
  it('reports the line drawn off for the Darresham chapel, and leaves it where its point lies', async () => {
    const answered = await answer(PLACE.darresham, { answer: 'line', regionId: leaves.Nakhchivan, sideRegionId: leaves['West Azarbaijan'] });
    expect(answered).toMatchObject({ experienceId: PLACE.darresham, answer: 'line' });
    expect(await placedIn(PLACE.darresham)).toEqual(['Nakhchivan']);
    expect(await card(PLACE.darresham)).toBeUndefined();
    // The line report the builds of the political territory set and the travel canon read: the leaf it is in and the leaf whose line is off.
    const report = await pool.query(
      'SELECT answer, region_id, side_region_id FROM experience_border_answers WHERE experience_id = $1', [PLACE.darresham],
    );
    expect(report.rows).toEqual([{ answer: 'line', region_id: leaves.Nakhchivan, side_region_id: leaves['West Azarbaijan'] }]);
    // A point left where it lies asks for no outline.
    expect(readOutlinesAfterCommit).not.toHaveBeenCalled();
    const log = await pool.query(
      `SELECT action, details->>'sideRegionName' AS side FROM experience_curation_log WHERE experience_id = $1`, [PLACE.darresham],
    );
    expect(log.rows).toEqual([{ action: 'border_answered', side: 'West Azarbaijan' }]);
  });

  it('moves Drobeta onto the castrum: it is placed in Mehedinți, in Romania, and not asked again', async () => {
    await answer(PLACE.drobeta, { answer: 'moved', regionId: leaves.Borski, latitude: 44.6239, longitude: 22.6667 });
    expect(await placedIn(PLACE.drobeta)).toEqual(['Mehedinți']);
    expect(await card(PLACE.drobeta)).toBeUndefined();
    // The outline at the castrum is asked for once the answer has committed (#3293).
    expect(readOutlinesAfterCommit).toHaveBeenCalledWith([PLACE.drobeta]);
    const log = await pool.query<{ action: string }>(
      'SELECT action FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [PLACE.drobeta],
    );
    expect(log.rows.map(row => row.action)).toEqual(['location_edited', 'border_answered']);
    // The leaves near the new point are those placement writes: Borski 546 m south, beyond its new reach of 400 m.
    const near = await pool.query('SELECT region_id, metres, holds FROM experience_border_leaves WHERE experience_id = $1 ORDER BY holds DESC', [PLACE.drobeta]);
    expect(near.rows).toEqual([
      { region_id: leaves['Mehedinți'], metres: 0, holds: true }, { region_id: leaves.Borski, metres: 546, holds: false },
    ]);
  });

  it('does not ask again about a point the answer moved to another place near the line', async () => {
    // 30 m nearer the line than the point that was asked: the answer holds the leaves near the new point.
    await answer(PLACE.marmore, { answer: 'moved', regionId: leaves.Terni, latitude: 42.5524, longitude: 12.7077 });
    expect(await placedIn(PLACE.marmore)).toEqual(['Terni']);
    expect(await card(PLACE.marmore)).toBeUndefined();
  });

  it('keeps the Marmore falls where their point is, and asks again once the point moves', async () => {
    await answer(PLACE.marmore, { answer: 'stands', regionId: leaves.Terni });
    expect(await card(PLACE.marmore)).toBeUndefined();
    expect(await placedIn(PLACE.marmore)).toEqual(['Terni']);
    // A correction from the place's dialog, 30 m nearer the line: asked again.
    await correctPlace({
      params: { id: PLACE.marmore }, body: correctPlaceBodySchema.parse({ latitude: 42.5524, longitude: 12.7077 }), caller: admin,
    });
    expect(await card(PLACE.marmore)).toMatchObject({ near: [{ name: 'Rieti' }] });
  });

  it('asks again once the line near the point is redrawn', async () => {
    await answer(PLACE.marmore, { answer: 'stands', regionId: leaves.Terni });
    await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(12.6, 42.45, 12.709, 42.65, 4326)) WHERE id = $1', [leaves.Terni]);
    await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(12.709, 42.45, 12.9, 42.65, 4326)) WHERE id = $1', [leaves.Rieti]);
    await assignExperiencesToRegions(view);
    expect(await card(PLACE.marmore)).toMatchObject({ near: [{ name: 'Rieti', metres: 140 }] });
    // Put back for the other cases.
    await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(12.6, 42.45, 12.71, 42.65, 4326)) WHERE id = $1', [leaves.Terni]);
    await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(12.71, 42.45, 12.9, 42.65, 4326)) WHERE id = $1', [leaves.Rieti]);
  });
});

describe('an answer the ask does not stand for is refused', () => {
  it('refuses an answer to a closed ask', async () => {
    await answer(PLACE.darresham, { answer: 'stands', regionId: leaves.Nakhchivan });
    await expect(answer(PLACE.darresham, { answer: 'stands', regionId: leaves.Nakhchivan })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("refuses a card that showed another leaf than the point's", async () => {
    await expect(answer(PLACE.darresham, { answer: 'stands', regionId: leaves['West Azarbaijan'] })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses a side the ask did not offer', async () => {
    await expect(answer(PLACE.darresham, { answer: 'line', regionId: leaves.Nakhchivan, sideRegionId: leaves.Rieti }))
      .rejects.toMatchObject({ statusCode: 409 });
    const written = await pool.query('SELECT 1 FROM experience_border_answers WHERE experience_id = $1', [PLACE.darresham]);
    expect(written.rowCount).toBe(0);
  });

  it('refuses a place not asked', async () => {
    await expect(answer(PLACE.castel, { answer: 'stands', regionId: leaves.Roma })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses a moved point that stands where it stood', async () => {
    await expect(answer(PLACE.darresham, { answer: 'moved', regionId: leaves.Nakhchivan, latitude: 38.99, longitude: 45.4522222 }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses a curator whose scope does not hold the place', async () => {
    await expect(answer(PLACE.darresham, { answer: 'stands', regionId: leaves.Nakhchivan }, scoped)).rejects.toMatchObject({ statusCode: 403 });
    expect(readOutlinesAfterCommit).not.toHaveBeenCalled();
  });

  it('refuses a body that names a side without a line, a line without a side, or a move without a point', () => {
    expect(borderAnswerBodySchema.safeParse({ answer: 'stands', regionId: 1, sideRegionId: 2 }).success).toBe(false);
    expect(borderAnswerBodySchema.safeParse({ answer: 'line', regionId: 1 }).success).toBe(false);
    expect(borderAnswerBodySchema.safeParse({ answer: 'moved', regionId: 1 }).success).toBe(false);
    expect(borderAnswerBodySchema.safeParse({ answer: 'moved', regionId: 1, latitude: 44.6 }).success).toBe(false);
    expect(borderAnswerBodySchema.safeParse({ answer: 'stands', regionId: 1, latitude: 44.6, longitude: 22.6 }).success).toBe(false);
  });
});
