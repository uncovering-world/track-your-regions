import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { getVisitedIds, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import {
  getExperienceVisitedStatus, getVisitedLocationIds, markLocationVisited, unmarkAllLocationsVisited, unmarkLocationVisited,
} from '../controllers/experience/locationVisitController.js';
import { markTreasureViewed } from '../controllers/experience/experienceTreasureController.js';
import { getExperience } from '../controllers/experience/experienceQueryController.js';
import { showsPartsSql } from './visits.js';
import { getVisitedRegions, getVisitedRegionsInWorldView } from '../controllers/user/visitedRegions.js';

/**
 * A traveller's visit is one row on the place they ticked, and a whole is read
 * through its parts (#2120), against PostgreSQL. Map mode and Discover read
 * the same state, so a serial site with one of its three monasteries visited
 * reads visited in both, as Haghpat and Sanahin does (ADR-0206).
 *
 * The fixture: a serial site (9431) of three parts with no kind of their own
 * (9432–9434), one of them also a museum holding a work, as Antwerp Cathedral
 * is one of the Belfries of Belgium and France; a twin of the first part a
 * merge folded (9435); a work cast twice (9436), a whole of its two casts;
 * and a whole the site is itself a part of (9437), as Oshino Hakkai is named
 * inside Fujisan, for the tests that nest it. Deleted before and after; the dependants cascade.
 */

const SITE = 9431;
const PART_A = 9432;
const PART_B = 9433;
const PART_C = 9434;
const FOLDED_TWIN = 9435;
const CAST_WORK = 9436;
const GRAND = 9437;
const CAST_A = 9438;
const CAST_B = 9439;
const PLACES = [SITE, PART_A, PART_B, PART_C, FOLDED_TWIN, CAST_WORK, GRAND, CAST_A, CAST_B];
const WORLD_VIEW = 'Visits fixture world view (#2121)';
const TRAVELLER = '00000000-0000-4000-8000-000000009431';
const WORK = 'Q9431-visits-fixture-work';

const points: Record<number, number[]> = {};
let userId = 0;
let workId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [WORLD_VIEW]);
}

async function place(id: number, name: string, offered: boolean): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, $3, ST_SetSRID(ST_MakePoint(44.7, 41.1), 4326) FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`, name],
  );
  if (offered) {
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [id, `Q${id}001`],
    );
  }
}

async function point(placeId: number, lon: number): Promise<void> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, ordinal, location, curation_state)
     VALUES ($1, 'fixture point', 1, ST_SetSRID(ST_MakePoint($2, 41.1), 4326), 'auto') RETURNING id`,
    [placeId, lon],
  );
  points[placeId] = [...(points[placeId] ?? []), row.rows[0].id];
}

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
const visit = (placeId: number) =>
  pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, placeId]);
/** The places the traveller holds a visit row on, among the fixture's. */
async function held(): Promise<number[]> {
  const rows = await pool.query<{ experience_id: number }>(
    'SELECT experience_id FROM user_visited_experiences WHERE user_id = $1 AND experience_id = ANY($2::int[]) ORDER BY 1',
    [userId, PLACES],
  );
  return rows.rows.map(row => row.experience_id);
}
/** Each fixture whole's count over its offered leaves, as the visited-ids read answers it (ADR-0206). */
async function counts(): Promise<Record<number, { visited: number | null; total: number }>> {
  const answer = await getVisitedIds({ query: {}, caller: traveller() });
  return Object.fromEntries(answer.wholeProgress
    .filter(row => PLACES.includes(row.experienceId))
    .map(row => [row.experienceId, { visited: row.visited, total: row.total }]));
}
/** Make the site a part of a whole above it, as Oshino Hakkai inside Fujisan. */
async function nestSite(): Promise<void> {
  await place(GRAND, 'A whole above the serial site (visits fixture)', true);
  await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [GRAND, SITE]);
}
/** Map mode's and Discover's read: the fixture's places visited. */
async function states(): Promise<number[]> {
  const answer = await getVisitedIds({ query: {}, caller: traveller() });
  return answer.visitedIds.filter(id => PLACES.includes(id)).sort();
}

beforeEach(async () => {
  await clear();
  for (const key of Object.keys(points)) delete points[Number(key)];
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;

  await place(SITE, 'A serial site (visits fixture)', true);
  await place(PART_A, 'A cathedral and museum (visits fixture)', true);
  await place(PART_B, 'A monastery (visits fixture)', false);
  await place(PART_C, 'A bridge (visits fixture)', false);
  await point(PART_A, 44.70);
  await point(PART_B, 44.71);
  await point(PART_C, 44.72);
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason)
     SELECT $1, part, 'curator' FROM unnest($2::int[]) AS part`,
    [SITE, [PART_A, PART_B, PART_C]],
  );
  await place(FOLDED_TWIN, 'The first part again (visits fixture)', false);
  await pool.query('UPDATE experiences SET merged_into_id = $1 WHERE id = $2', [PART_A, FOLDED_TWIN]);

  // A work cast twice, as Maman in Bilbao and Ottawa: each cast a place of its own, a part of the reason copy.
  await place(CAST_WORK, 'A sculpture cast twice (visits fixture)', true);
  await place(CAST_A, 'Bilbao (visits fixture)', false);
  await place(CAST_B, 'Ottawa (visits fixture)', false);
  await point(CAST_A, 2.93);
  await point(CAST_B, -75.70);
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) SELECT $1, part, 'copy' FROM unnest($2::int[]) AS part`,
    [CAST_WORK, [CAST_A, CAST_B]],
  );

  workId = (await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state)
     VALUES ($1, 'An altarpiece (visits fixture)', 'painting', 'verified') RETURNING id`, [WORK],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified')`,
    [PART_A, workId],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a traveller's visits, one row on the place ticked (#2120)", () => {
  it('reads a site with two of its three parts visited as visited, and its folded twin nowhere', async () => {
    // Haghpat and Sanahin: two monasteries visited, the bridge not, and a
    // visit left on a twin a merge folded into the first monastery.
    await visit(PART_A);
    await visit(PART_B);
    await visit(FOLDED_TWIN);

    expect(await states()).toEqual([SITE, PART_A, PART_B]);
    expect(await getExperienceVisitedStatus({ params: { id: SITE }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 2, totalLocations: 3 });
    const ticks = await getVisitedLocationIds({ query: { experienceId: SITE }, caller: traveller() });
    expect(ticks.visitedLocationIds.sort()).toEqual([points[PART_A][0], points[PART_B][0]].sort());
  });

  it('reads the site visited after one part, and not visited once that visit is taken back', async () => {
    // The Struve Geodetic Arc after one station of 34 (ADR-0206 decision 1).
    await visit(PART_A);
    expect(await states()).toEqual([SITE, PART_A]);
    expect(await getExperienceVisitedStatus({ params: { id: SITE }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 1, totalLocations: 3 });

    await unmarkVisited({ params: { experienceId: PART_A }, caller: traveller() });
    expect(await states()).toEqual([]);
    expect(await getExperienceVisitedStatus({ params: { id: SITE }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'not_visited', visitedLocations: 0 });
  });

  it('marks the cathedral where a work was seen, and neither the other parts nor the site itself', async () => {
    await markTreasureViewed({ params: { treasureId: workId }, body: { experienceId: PART_A }, caller: traveller() });

    expect(await held()).toEqual([PART_A]);
    expect(await states()).toEqual([SITE, PART_A]);
  });

  it("takes back only a site's own tick, and its card's Unmark all clears its parts too", async () => {
    await visit(SITE);
    await visit(PART_A);
    await visit(PART_B);

    await unmarkVisited({ params: { experienceId: SITE }, caller: traveller() });
    expect(await held()).toEqual([PART_A, PART_B]);
    expect(await states()).toEqual([SITE, PART_A, PART_B]);

    await unmarkAllLocationsVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(await held()).toEqual([]);
    expect(await states()).toEqual([]);
  });

  it("keeps a visit on a part the traveller is not shown when the site's places are all unmarked", async () => {
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [points[PART_C][0]]);
    await visit(PART_B);
    await visit(PART_C);

    await unmarkAllLocationsVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(await held()).toEqual([PART_C]);

    await expect(unmarkLocationVisited({ params: { locationId: points[PART_C][0] }, caller: traveller() }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await held()).toEqual([PART_C]);
  });

  it('never clears the visit on a place since folded, from a stale page', async () => {
    await visit(FOLDED_TWIN);

    await unmarkAllLocationsVisited({ params: { experienceId: FOLDED_TWIN }, query: {}, caller: traveller() });
    await expect(unmarkVisited({ params: { experienceId: FOLDED_TWIN }, caller: traveller() }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await held()).toEqual([FOLDED_TWIN]);
  });

  it("records a tick on a site's own point on the site, visited, and lists no tick 'as a whole' for it", async () => {
    // The City of Graz: a point named for the whole site beside its parts.
    await point(SITE, 44.69);

    // Its own point's tick is the site's own row, and the site is visited.
    await markLocationVisited({ params: { locationId: points[SITE][0] }, body: {}, caller: traveller() });
    expect(await held()).toEqual([SITE]);
    expect(await states()).toEqual([SITE]);
    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.wholeTickedIds.filter(id => PLACES.includes(id))).toEqual([]);
  });

  it('reads a site ticked as a whole visited before any of its parts is named', async () => {
    await visit(SITE);

    expect(await states()).toEqual([SITE]);
    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.wholeTickedIds.filter(id => PLACES.includes(id))).toEqual([SITE]);
  });

  it('counts a site k of N over its offered leaves, and a whole above it the same leaves', async () => {
    // The Struve Geodetic Arc after one station reads 1 of 34, and a whole
    // nesting it counts the same stations as its own leaves.
    await nestSite();
    expect(await counts()).toEqual({});

    await visit(PART_A);
    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 }, [GRAND]: { visited: 1, total: 3 } });
    // Visited at every level of nesting (ADR-0206 decision 1).
    expect(await states()).toEqual([SITE, PART_A, GRAND]);
  });

  it("reads a whole above the site by the site's places, never by the site's own point (ADR-0211)", async () => {
    // Fujisan after a pond of Oshino Hakkai, which holds a point of its own:
    // Fujisan's own read lists the ponds, the places its count counts, and
    // the springs' own point only on the springs' card.
    await nestSite();
    await point(SITE, 44.69);
    expect(await getExperienceVisitedStatus({ params: { id: GRAND }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'not_visited', visitedLocations: 0, totalLocations: 3 });

    await visit(PART_A);
    expect(await getExperienceVisitedStatus({ params: { id: GRAND }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 1, totalLocations: 3 });
    expect(await getExperienceVisitedStatus({ params: { id: SITE }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 1, totalLocations: 4 });
  });

  it('reads a whole ticked as a whole, or through a whole inside it, as ? of N', async () => {
    await nestSite();
    await visit(SITE);

    expect(await counts()).toEqual({ [SITE]: { visited: null, total: 3 }, [GRAND]: { visited: null, total: 3 } });
  });

  it('reads a visit to a part since withdrawn as ? of the parts still offered, never 0 of them', async () => {
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [points[PART_C][0]]);
    await visit(PART_C);

    expect(await counts()).toEqual({ [SITE]: { visited: null, total: 2 } });
    // The traveller was at the site, at a place its list no longer names, and
    // the site's own read says so though none of the points it shows is ticked.
    expect(await states()).toEqual([SITE, PART_C]);
    expect(await getExperienceVisitedStatus({ params: { id: SITE }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 0, totalLocations: 2 });
  });

  it('gives a whole with no offered part, and a work cast more than once, no count', async () => {
    // No part a reader is shown, as none of Wudang's 45, which all wait for a
    // curator: here the source no longer lists them.
    await pool.query(
      'UPDATE experience_locations SET missing_since = NOW() WHERE experience_id = ANY($1::int[])',
      [[PART_A, PART_B, PART_C]],
    );
    await visit(SITE);
    await visit(CAST_A);

    // The work counts its casts, "stands in 2 places", and no "1 of 2" is read anywhere.
    expect(await counts()).toEqual({});
    expect((await getExperience({ params: { id: SITE }, caller: undefined })).leaf_count).toBeNull();
    expect(await getExperience({ params: { id: CAST_WORK }, caller: undefined }))
      .toMatchObject({ leaf_count: 2, cast_group: true });
    // Shown by its casts, so its row shows the state and ticks nothing.
    expect((await pool.query<{ has_parts: boolean }>(`SELECT ${showsPartsSql('$1::int')} AS has_parts`, [CAST_WORK]))
      .rows[0].has_parts).toBe(true);
    expect((await getExperience({ params: { id: SITE }, caller: undefined })).cast_group).toBe(false);
  });

  it("sends a whole's offered leaves as its leaf_count, each place once however many points it holds", async () => {
    // The Cave of Altamira's part holds its point twice.
    await point(PART_A, 44.705);

    expect((await getExperience({ params: { id: SITE }, caller: undefined })).leaf_count).toBe(3);
  });

  it('reads a whole whose places all sit inside a whole nested in it by those places, with no checkbox (ADR-0211)', async () => {
    // The site nested in it holds no point of its own. Its card lists the
    // places inside, so its row reads their state: a checkbox there would
    // send an untick that takes back no visit, after a visit two levels down.
    await nestSite();
    const shownByParts = async (id: number) => (await pool.query<{ has_parts: boolean }>(
      `SELECT ${showsPartsSql('$1::int')} AS has_parts`, [id],
    )).rows[0].has_parts;

    expect(await shownByParts(SITE)).toBe(true);
    expect(await shownByParts(GRAND)).toBe(true);
    expect((await getExperience({ params: { id: GRAND }, caller: undefined })).leaf_count).toBe(3);
  });

  it('marks no region visited when a whole listed in two of them reads visited (ADR-0206 decision 7)', async () => {
    // The Struve Geodetic Arc is listed in Finland and in Moldova; a station
    // ticked in Finland makes the Arc visited in both lists, and neither
    // region visited.
    const worldView = (await pool.query<{ id: number }>(
      'INSERT INTO world_views (name) VALUES ($1) RETURNING id', [WORLD_VIEW],
    )).rows[0].id;
    const regions = (await pool.query<{ id: number }>(
      `INSERT INTO regions (world_view_id, name) SELECT $1, n FROM unnest($2::text[]) AS n RETURNING id`,
      [worldView, ['Finland (visits fixture)', 'Moldova (visits fixture)']],
    )).rows.map(row => row.id);
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type)
       VALUES ($1, $3, 'manual'), ($1, $4, 'manual'), ($2, $3, 'manual')`,
      [SITE, PART_A, regions[0], regions[1]],
    );

    await markLocationVisited({ params: { locationId: points[PART_A][0] }, body: {}, caller: traveller() });

    expect(await states()).toContain(SITE);
    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 } });
    expect(await getVisitedRegions({ caller: traveller() })).toEqual([]);
    expect(await getVisitedRegionsInWorldView({ params: { worldViewId: worldView }, caller: traveller() })).toEqual([]);
  });

  it('reads a work seen from a tick on one cast, on that cast alone, which its untick takes back (ADR-0232 decision 4)', async () => {
    await markLocationVisited({ params: { locationId: points[CAST_A][0] }, body: {}, caller: traveller() });

    expect(await held()).toEqual([CAST_A]);
    expect(await states()).toEqual([CAST_WORK, CAST_A].sort());
    expect(await getExperienceVisitedStatus({ params: { id: CAST_WORK }, caller: traveller() }))
      .toMatchObject({ visitedStatus: 'visited', visitedLocations: 1, totalLocations: 2 });
    // Seen, with no count: the work is no whole of which one cast is a share.
    expect(await counts()).toEqual({});

    // Ottawa holds no visit, so its untick finds none and takes back nothing: the visit stands on Bilbao.
    await expect(unmarkLocationVisited({ params: { locationId: points[CAST_B][0] }, caller: traveller() }))
      .rejects.toThrow('Visit record not found');
    expect(await held()).toEqual([CAST_A]);
    await unmarkLocationVisited({ params: { locationId: points[CAST_A][0] }, caller: traveller() });
    expect(await held()).toEqual([]);
    expect(await states()).toEqual([]);
  });
});
