import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { recordIds, setListed } from '../testSupport/listings.js';
import { getVisitedIds, markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { markPlacesVisited, unmarkPlacesVisited } from '../controllers/experience/placesVisitController.js';
import { markTreasureViewed } from '../controllers/experience/experienceTreasureController.js';
import { getExperience } from '../controllers/experience/experienceQueryController.js';
import { showsPartsSql } from './visits.js';
import { getRegionVisitStates } from '../controllers/user/visitedRegions.js';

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
 * inside Fujisan, for the tests that nest it. The site, the work and the whole
 * above stand nowhere of their own, so each is shown by its places (ADR-0218).
 * Deleted before and after; the dependants cascade.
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
/** A town whose part a statement claims is one of the site's components, as Regensburg's Danube Limes fortress (#2860). */
const OLD_TOWN = 9441;
/** A whole a curator nests inside the site around one of its components, as Oshino Hakkai inside Fujisan. */
const MIDDLE = 9443;
const PLACES = [SITE, PART_A, PART_B, PART_C, FOLDED_TWIN, CAST_WORK, GRAND, CAST_A, CAST_B, OLD_TOWN, MIDDLE];
const WORLD_VIEW = 'Visits fixture world view (#2121)';
const TRAVELLER = '00000000-0000-4000-8000-000000009431';
const WORK = 'Q9431-visits-fixture-work';

let userId = 0;
let workId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [WORLD_VIEW]);
}

async function place(id: number, name: string, offered: boolean, lon: number | null = 44.7): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 41.1), 4326))`,
    [id, name, lon],
  );
  if (offered) {
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [id, `Q${id}001`],
    );
  }
}

/** The site list's records of its parts, read; the part relations follow them. */
async function components(ids: number[]): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
     SELECT part, $1::int, 10, $1::int || '-00' || n, 'admitted', 'auto', NOW() FROM unnest($2::int[]) WITH ORDINALITY AS u(part, n)`,
    [SITE, ids],
  );
}

/** The site's list stops naming these parts, through their records' listing periods. */
const unlisted = async (ids: number[]) =>
  setListed(await recordIds('r.experience_id = ANY($1::int[]) AND r.whole_id = $2', [ids, SITE]), 'former');

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
const visit = (placeId: number) =>
  pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, placeId]);
/** The places the traveller holds a visit row on, among the fixture's. */
async function held(): Promise<number[]> {
  const rows = await pool.query<{ experience_id: number }>(
    'SELECT experience_id FROM user_visits WHERE user_id = $1 AND experience_id = ANY($2::int[]) ORDER BY 1',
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
  await place(GRAND, 'A whole above the serial site (visits fixture)', true, null);
  await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [GRAND, SITE]);
}
/** Map mode's and Discover's read: the fixture's places visited. */
async function states(): Promise<number[]> {
  const answer = await getVisitedIds({ query: {}, caller: traveller() });
  return answer.visitedIds.filter(id => PLACES.includes(id)).sort();
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;

  await place(SITE, 'A serial site (visits fixture)', true, null);
  await place(PART_A, 'A cathedral and museum (visits fixture)', true);
  await place(PART_B, 'A monastery (visits fixture)', false);
  await place(PART_C, 'A bridge (visits fixture)', false);
  await components([PART_A, PART_B, PART_C]);
  await place(FOLDED_TWIN, 'The first part again (visits fixture)', false);
  await pool.query('UPDATE experiences SET merged_into_id = $1 WHERE id = $2', [PART_A, FOLDED_TWIN]);

  // A work cast twice, as Maman in Bilbao and Ottawa: each cast a place of its own, a part of the reason copy.
  await place(CAST_WORK, 'A sculpture cast twice (visits fixture)', true, null);
  await place(CAST_A, 'Bilbao (visits fixture)', false);
  await place(CAST_B, 'Ottawa (visits fixture)', false);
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
    expect(await counts()).toEqual({ [SITE]: { visited: 2, total: 3 } });
  });

  it('reads the site visited after one part, and not visited once that visit is taken back', async () => {
    // The Struve Geodetic Arc after one station of 34 (ADR-0206 decision 1).
    await visit(PART_A);
    expect(await states()).toEqual([SITE, PART_A]);
    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 } });

    await unmarkVisited({ params: { experienceId: PART_A }, caller: traveller() });
    expect(await states()).toEqual([]);
    expect(await counts()).toEqual({});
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

    await unmarkPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(await held()).toEqual([]);
    expect(await states()).toEqual([]);
  });

  it("marks every place a site shows with its card's Mark all, each place once, and offers each a date", async () => {
    // Haghpat and Sanahin's card: both monasteries and the bridge, ticked on
    // the places themselves; the site reads them through its parts.
    const marked = await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(marked).toMatchObject({ experienceId: SITE, regionId: null, placesMarked: 3 });
    expect(marked.ticked.map(place => place.visitOf.id)).toEqual([PART_A, PART_B, PART_C]);
    expect(await held()).toEqual([PART_A, PART_B, PART_C]);
    expect(await counts()).toEqual({ [SITE]: { visited: 3, total: 3 } });

    // Marked again from a stale tab: no place gains a visit, so no date is offered.
    expect((await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() })).ticked).toEqual([]);
  });

  it('marks only the places a reader is shown, never a part its source stopped listing', async () => {
    await unlisted([PART_C]);
    const marked = await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(marked.placesMarked).toBe(2);
    expect(await held()).toEqual([PART_A, PART_B]);
  });

  it("keeps a visit on a part the traveller is not shown when the site's places are all unmarked", async () => {
    await unlisted([PART_C]);
    await visit(PART_B);
    await visit(PART_C);

    await unmarkPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(await held()).toEqual([PART_C]);

    await expect(unmarkVisited({ params: { experienceId: PART_C }, caller: traveller() }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await held()).toEqual([PART_C]);
  });

  it('never clears the visit on a place since folded, from a stale page', async () => {
    await visit(FOLDED_TWIN);

    await unmarkPlacesVisited({ params: { experienceId: FOLDED_TWIN }, query: {}, caller: traveller() });
    await expect(unmarkVisited({ params: { experienceId: FOLDED_TWIN }, caller: traveller() }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await held()).toEqual([FOLDED_TWIN]);
  });

  it("records a tick on a site that holds a pin of its own on the site, visited, and lists no tick 'as a whole' for it", async () => {
    // The City of Graz: an area its parts make, standing at a coordinate of its own.
    await pool.query(
      `UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(44.69, 41.1), 4326) WHERE id = $1`, [SITE],
    );

    // Its tick is the site's own row, a place it stands at, and the site is visited.
    await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() });
    expect(await held()).toEqual([SITE]);
    expect(await states()).toEqual([SITE]);
    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.wholeTickedIds.filter(id => PLACES.includes(id))).toEqual([]);
    // Its own pin's checkbox reads the tick.
    expect(answer.pinTickedIds.filter(id => PLACES.includes(id))).toEqual([SITE]);
  });

  it("reads a site with a pin of its own visited through a part, and its own pin unticked", async () => {
    // The City of Graz after one house: visited, and its own pin not ticked.
    await pool.query(
      `UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(44.69, 41.1), 4326) WHERE id = $1`, [SITE],
    );
    await visit(PART_A);

    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.visitedIds.filter(id => PLACES.includes(id)).sort()).toEqual([SITE, PART_A]);
    expect(answer.pinTickedIds.filter(id => PLACES.includes(id))).toEqual([PART_A]);
  });

  it('reads a site ticked as a whole visited before any of its parts is named', async () => {
    await visit(SITE);

    expect(await states()).toEqual([SITE]);
    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.wholeTickedIds.filter(id => PLACES.includes(id))).toEqual([SITE]);
    // Shown by its parts, it has no pin to tick.
    expect(answer.pinTickedIds.filter(id => PLACES.includes(id))).toEqual([]);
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

  it("counts a whole above the site by the site's places, never by the site's own pin (ADR-0211)", async () => {
    // Fujisan after a pond of Oshino Hakkai, which holds a pin of its own:
    // Fujisan counts the ponds, its leaves, and so does Oshino Hakkai.
    await nestSite();
    await pool.query(
      `UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(44.69, 41.1), 4326) WHERE id = $1`, [SITE],
    );
    await visit(PART_A);
    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 }, [GRAND]: { visited: 1, total: 3 } });
    expect(await states()).toEqual([SITE, PART_A, GRAND]);
  });

  it("counts no town k of N by another site's component a statement makes its part, as Regensburg's Danube Limes fortress (#2860)", async () => {
    // The town a statement claims the monastery for: the monastery is the
    // site's component, so the site counts it, and the town, whose parts no
    // list names in full, is visited with it and reads no "1 of 1".
    await place(OLD_TOWN, 'An old town (visits fixture)', true, null);
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'wikidata_part_of')`, [OLD_TOWN, PART_B]);
    await visit(PART_B);

    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 } });
    expect(await states()).toEqual([SITE, PART_B, OLD_TOWN]);
  });

  it("counts a whole a curator nests inside the site by the site's list, as Oshino Hakkai's ponds inside Fujisan (#2860)", async () => {
    // The component's site is above the nested whole, so its places are listed in full.
    await place(MIDDLE, 'A group inside the site (visits fixture)', true, null);
    await pool.query(
      `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator'), ($3, $1, 'curator')`,
      [MIDDLE, PART_A, SITE],
    );
    await visit(PART_A);

    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 }, [MIDDLE]: { visited: 1, total: 1 } });
  });

  it('reads a whole ticked as a whole, or through a whole inside it, as ? of N', async () => {
    await nestSite();
    await visit(SITE);

    expect(await counts()).toEqual({ [SITE]: { visited: null, total: 3 }, [GRAND]: { visited: null, total: 3 } });
  });

  it('reads a visit to a part since withdrawn as ? of the parts still offered, never 0 of them', async () => {
    await unlisted([PART_C]);
    await visit(PART_C);

    expect(await counts()).toEqual({ [SITE]: { visited: null, total: 2 } });
    // The traveller was at the site, at a place its list no longer names, and
    // the site's own read says so though none of the points it shows is ticked.
    expect(await states()).toEqual([SITE, PART_C]);
  });

  it('gives a whole with no offered part, and a work cast more than once, no count', async () => {
    // No part a reader is shown, as none of Wudang's 45, which all wait for a
    // curator: here the source no longer lists them.
    await unlisted([PART_A, PART_B, PART_C]);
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

  it("sends a whole's offered leaves as its leaf_count, each place once however many records it holds", async () => {
    // The cathedral is also a museum's place: two records, one place.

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

  it('counts the region of the station ticked, and none for the whole listed in two of them (ADR-0206 decision 7)', async () => {
    // The Struve Geodetic Arc is listed in Finland and in Moldova; a station
    // ticked in Finland makes the Arc visited in both lists, counts Finland by
    // the station's own placement, and leaves Moldova unvisited.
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

    await markVisited({ params: { experienceId: PART_A }, body: {}, caller: traveller() });

    expect(await states()).toContain(SITE);
    expect(await counts()).toEqual({ [SITE]: { visited: 1, total: 3 } });
    expect(await getRegionVisitStates({ params: { worldViewId: worldView }, caller: traveller() }))
      .toEqual([{ region_id: regions[0], how: 'counted', tick: null }]);
  });

  it('reads a work seen from a tick on one cast, on that cast alone, which its untick takes back (ADR-0232 decision 4)', async () => {
    await markVisited({ params: { experienceId: CAST_A }, body: {}, caller: traveller() });

    expect(await held()).toEqual([CAST_A]);
    expect(await states()).toEqual([CAST_WORK, CAST_A].sort());
    // Seen, with no count: the work is no whole of which one cast is a share.
    expect(await counts()).toEqual({});

    // Ottawa holds no visit, so its untick finds none and takes back nothing: the visit stands on Bilbao.
    await expect(unmarkVisited({ params: { experienceId: CAST_B }, caller: traveller() }))
      .rejects.toThrow('Visit record not found');
    expect(await held()).toEqual([CAST_A]);
    await unmarkVisited({ params: { experienceId: CAST_A }, caller: traveller() });
    expect(await held()).toEqual([]);
    expect(await states()).toEqual([]);
  });
});
