/**
 * A visit on each of its three, against PostgreSQL (#2653, ADR-0219
 * decisions 1 to 3): Toscana ticked by a traveller who was there around
 * 2015, the Mona Lisa seen at the Louvre in 2015, and a region with no ground
 * to read a tick from, which takes none. A visit and its trips are their
 * traveller's alone. Ids and names are the fixture's own, deleted before and
 * after.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { markRegionVisited, unmarkRegionVisited, UNMAPPED_REGION } from '../controllers/user/visitedRegions.js';
import { markTreasureViewed, unmarkTreasureViewed } from '../controllers/experience/experienceTreasureController.js';
import {
  addRegionTrip, addTrips, addWorkTrip, getRegionTrips, getTrips, getWorkTrips, removeTrip, restoreVisits,
} from '../controllers/experience/tripController.js';
import { deleteWorldView } from '../controllers/worldView/worldViewCrud.js';

const LOUVRE = 9481;
const MONA_LISA = 'Q12418-visit-referents-fixture';
const VIEW = 'Italy (visit referents fixture)';
const TRAVELLER = '00000000-0000-4000-8000-000000009481';
const OTHER = '00000000-0000-4000-8000-000000009482';

let travellerId = 0;
let otherId = 0;
let monaLisa = 0;
let link = 0;
let view = 0;
let toscana = 0;
let unmapped = 0;

async function clear(): Promise<void> {
  // The visits go with their travellers first: a ticked region refuses its delete.
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, OTHER]]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [MONA_LISA]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [LOUVRE]);
}

const caller = (id: number) => ({ id, role: 'user' }) as Express.User;
const year = (y: number) => ({ year: y, month: null, day: null });
const visitsOf = async (who: number) => (await pool.query<{ referent: string; id: number; trips: string | null }>(
  `SELECT CASE WHEN v.experience_id IS NOT NULL THEN 'place' WHEN v.treasure_id IS NOT NULL THEN 'work' ELSE 'region' END AS referent,
          COALESCE(v.experience_id, v.treasure_id, v.region_id) AS id,
          string_agg(concat_ws('@', t.year, t.at_link_id), ',' ORDER BY t.year) FILTER (WHERE t.id IS NOT NULL) AS trips
     FROM user_visits v LEFT JOIN user_visit_trips t ON t.visit_id = v.id
    WHERE v.user_id = $1 GROUP BY v.id ORDER BY 1, 2`, [who],
)).rows;

beforeEach(async () => {
  await clear();
  [travellerId, otherId] = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user'), ($2, 'Another', 'user') RETURNING id`,
    [TRAVELLER, OTHER],
  )).rows.map(row => row.id);

  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Louvre (visit referents fixture)', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326))`,
    [LOUVRE],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [LOUVRE, `Q${LOUVRE}001`],
  );
  monaLisa = (await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state)
     VALUES ($1, 'Mona Lisa (visit referents fixture)', 'painting', 'verified') RETURNING id`, [MONA_LISA],
  )).rows[0].id;
  link = (await pool.query<{ id: number }>(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified') RETURNING id`,
    [LOUVRE, monaLisa],
  )).rows[0].id;

  view = (await pool.query<{ id: number }>('INSERT INTO world_views (name, is_public) VALUES ($1, true) RETURNING id', [VIEW])).rows[0].id;
  // Toscana with an outline; a region of the same view with neither an outline nor a division.
  toscana = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom)
     VALUES ($1, 'Toscana', ST_Multi(ST_MakeEnvelope(9.69, 42.24, 12.37, 44.47, 4326))) RETURNING id`, [view],
  )).rows[0].id;
  unmapped = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name) VALUES ($1, 'Maremma') RETURNING id`, [view],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a tick on a region (ADR-0219 decision 3)', () => {
  it('ticks Toscana with a trip of 2015 and nothing else, offers it a date at its anchor, and gives both back on its untick', async () => {
    const marked = await markRegionVisited({ params: { regionId: toscana }, body: {}, caller: caller(travellerId) });
    expect(marked.ticked).toEqual([expect.objectContaining({ visitOf: { of: 'region', id: toscana }, name: 'Toscana', venueId: null })]);
    // Ticked again from a stale tab: the visit stays one, and no date is offered.
    const again = await markRegionVisited({ params: { regionId: toscana }, body: {}, caller: caller(travellerId) });
    expect(again.ticked).toEqual([]);

    await addRegionTrip({ params: { regionId: toscana }, body: year(2015), caller: caller(travellerId) });
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'region', id: toscana, trips: '2015' }]);
    expect((await getRegionTrips({ params: { regionId: toscana }, caller: caller(travellerId) })).trips)
      .toEqual([expect.objectContaining({ year: 2015, month: null, day: null })]);

    const { removed } = await unmarkRegionVisited({ params: { regionId: toscana }, caller: caller(travellerId) });
    expect(removed).toEqual([expect.objectContaining({
      visitOf: { of: 'region', id: toscana }, trips: [{ ...year(2015), venueId: null }],
    })]);
    expect(await visitsOf(travellerId)).toEqual([]);
    await restoreVisits({ body: { visits: removed }, caller: caller(travellerId) });
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'region', id: toscana, trips: '2015' }]);
  });

  it("puts back no tick on a region of a hidden world view for a traveller, and an admin's as it was (#2997)", async () => {
    await markRegionVisited({ params: { regionId: toscana }, body: {}, caller: caller(travellerId) });
    const { removed } = await unmarkRegionVisited({ params: { regionId: toscana }, caller: caller(travellerId) });
    await pool.query('UPDATE world_views SET is_public = false WHERE id = $1', [view]);

    expect(await restoreVisits({ body: { visits: removed }, caller: caller(travellerId) })).toEqual({ success: true, restored: 0 });
    expect(await visitsOf(travellerId)).toEqual([]);
    const admin = { ...caller(travellerId), role: 'admin' } as Express.User;
    expect(await restoreVisits({ body: { visits: removed }, caller: admin })).toEqual({ success: true, restored: 1 });
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'region', id: toscana, trips: null }]);
  });

  it('refuses a region with neither a division nor an outline, in words, and writes nothing', async () => {
    await expect(markRegionVisited({ params: { regionId: unmapped }, body: {}, caller: caller(travellerId) }))
      .rejects.toMatchObject({ statusCode: 409, message: UNMAPPED_REGION });
    await expect(markRegionVisited({ params: { regionId: 2_000_000_000 }, body: {}, caller: caller(travellerId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await visitsOf(travellerId)).toEqual([]);
  });

  it('dates no region the caller has not ticked, and shows no traveller another one\'s trips', async () => {
    await expect(addRegionTrip({ params: { regionId: toscana }, body: year(2015), caller: caller(travellerId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    await markRegionVisited({ params: { regionId: toscana }, body: {}, caller: caller(travellerId) });
    const { trip } = await addRegionTrip({ params: { regionId: toscana }, body: year(2015), caller: caller(travellerId) });

    expect(await getRegionTrips({ params: { regionId: toscana }, caller: caller(otherId) }))
      .toMatchObject({ visited: false, trips: [] });
    await expect(addRegionTrip({ params: { regionId: toscana }, body: year(1999), caller: caller(otherId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(removeTrip({ params: { tripId: trip.id }, caller: caller(otherId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    // A batch leaves out what the caller holds no visit on.
    expect((await addTrips({ body: { visits: [{ of: 'region', id: toscana }], date: year(1999) }, caller: caller(otherId) })).trips)
      .toEqual([]);
    expect(await visitsOf(otherId)).toEqual([]);
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'region', id: toscana, trips: '2015' }]);
  });

  it("refuses the delete of a ticked region, and a world view's deletion that would leave its tick nowhere", async () => {
    await markRegionVisited({ params: { regionId: toscana }, body: {}, caller: caller(travellerId) });
    await addRegionTrip({ params: { regionId: toscana }, body: year(2015), caller: caller(travellerId) });

    await expect(pool.query('DELETE FROM regions WHERE id = $1', [toscana]))
      .rejects.toMatchObject({ code: '23503', constraint: 'user_visits_region_id_fkey' });

    // Toscana here is an outline with no division, so no other view holds its ground (ADR-0219 decision 6).
    await expect(deleteWorldView({ params: { worldViewId: view } })).rejects.toMatchObject({ statusCode: 409 });
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'region', id: toscana, trips: '2015' }]);
    expect((await pool.query('SELECT 1 FROM world_views WHERE id = $1', [view])).rowCount).toBe(1);
  });
});

describe('a work seen (ADR-0199 decision 6, ADR-0225 decision 43)', () => {
  it("writes the Mona Lisa's visit and the Louvre's, and its 2015 trip names the Louvre's link", async () => {
    const marked = await markTreasureViewed({
      params: { treasureId: monaLisa }, body: { experienceId: LOUVRE }, caller: caller(travellerId),
    });
    expect(marked.ticked.map(t => [t.visitOf, t.venueId])).toEqual([
      [{ of: 'work', id: monaLisa }, LOUVRE],
      [{ of: 'place', id: LOUVRE }, null],
    ]);

    await addWorkTrip({
      params: { treasureId: monaLisa }, body: { ...year(2015), experienceId: LOUVRE }, caller: caller(travellerId),
    });
    // The offer's answer after the tick: one date under both, the work's at its venue.
    await addTrips({
      body: { visits: [{ of: 'work', id: monaLisa, venueId: LOUVRE }, { of: 'place', id: LOUVRE }], date: year(2019) },
      caller: caller(travellerId),
    });
    expect(await visitsOf(travellerId)).toEqual([
      { referent: 'place', id: LOUVRE, trips: '2019' },
      { referent: 'work', id: monaLisa, trips: `2015@${link},2019@${link}` },
    ]);
    expect((await getWorkTrips({ params: { treasureId: monaLisa }, caller: caller(travellerId) })).trips.map(t => t.year))
      .toEqual([2019, 2015]);

    // Unticking the work leaves the Louvre visited, and its Undo puts the trips back at the Louvre.
    const { removed } = await unmarkTreasureViewed({ params: { treasureId: monaLisa }, caller: caller(travellerId) });
    expect(removed).toEqual([expect.objectContaining({
      visitOf: { of: 'work', id: monaLisa },
      trips: expect.arrayContaining([{ ...year(2015), venueId: LOUVRE }]),
    })]);
    expect((await getTrips({ params: { experienceId: LOUVRE }, caller: caller(travellerId) })).visited).toBe(true);
    await restoreVisits({ body: { visits: removed }, caller: caller(travellerId) });
    expect(await visitsOf(travellerId)).toEqual([
      { referent: 'place', id: LOUVRE, trips: '2019' },
      { referent: 'work', id: monaLisa, trips: `2015@${link},2019@${link}` },
    ]);
  });

  it('keeps a trip whose link has gone, naming no venue', async () => {
    await markTreasureViewed({ params: { treasureId: monaLisa }, body: { experienceId: LOUVRE }, caller: caller(travellerId) });
    await addWorkTrip({
      params: { treasureId: monaLisa }, body: { ...year(2015), experienceId: LOUVRE }, caller: caller(travellerId),
    });
    await pool.query('DELETE FROM experience_treasures WHERE id = $1', [link]);
    expect(await visitsOf(travellerId)).toEqual([
      { referent: 'place', id: LOUVRE, trips: null },
      { referent: 'work', id: monaLisa, trips: '2015' },
    ]);
  });

  it('dates no work the caller has not seen, and names no venue that does not show it', async () => {
    await expect(addWorkTrip({
      params: { treasureId: monaLisa }, body: { ...year(2015), experienceId: LOUVRE }, caller: caller(travellerId),
    })).rejects.toMatchObject({ statusCode: 404 });

    await markTreasureViewed({ params: { treasureId: monaLisa }, body: {}, caller: caller(travellerId) });
    await addWorkTrip({
      params: { treasureId: monaLisa }, body: { ...year(2015), experienceId: LOUVRE + 1 }, caller: caller(travellerId),
    });
    await expect(addWorkTrip({ params: { treasureId: monaLisa }, body: year(2015), caller: caller(otherId) }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(await visitsOf(travellerId)).toEqual([{ referent: 'work', id: monaLisa, trips: '2015' }]);
    expect(await visitsOf(otherId)).toEqual([]);
  });
});
