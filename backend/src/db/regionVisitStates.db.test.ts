import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { regionVisitStates } from './regionVisits.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import { getVisitedIds, markVisited } from '../controllers/experience/experienceVisitController.js';
import { addRegionTrip, addTrip } from '../controllers/experience/tripController.js';
import {
  answerPlaceSide, getPlaceSides, getRegionVisitStates, markRegionVisited,
} from '../controllers/user/visitedRegions.js';

/**
 * How the regions of a world view read visited (#2653, ADR-0219 decisions 3
 * to 5 and 9, ADR-0224 decisions 1 and 5), against PostgreSQL: counted or
 * "somewhere", from a traveller's ticks on regions of any view and the places
 * they ticked, read and never stored.
 *
 * Two views of the same divisions, as the Administrative and the Wikivoyage
 * views are. The divisions: Denmark over Hovedstaden, Jylland and Sjælland;
 * Sweden over Skåne; Italy over Toscana and Umbria; France over Provence and
 * Bretagne; Turkey over East Thrace and Anatolia; Finland over Lappi and
 * Uusimaa; Moldova; Armenia; Georgia. The Administrative view (8300) holds Europe over the
 * countries, each the division of its name with its regions under it, and
 * Turkey split as that view splits it: East Thrace under Europe, Anatolia under
 * Asia. The other view (8330) holds Scandinavia over Denmark and Sweden, each a
 * leaf; Italy over Tuscany (Toscana's division); a whole Turkey; France as one
 * leaf; and a region drawn over both shores of the Great Belt, Jylland and
 * Sjælland. It lists Armenia twice, as the Wikivoyage view does, a leaf under
 * Eastern Europe and one under Western Asia, and Georgia under Eastern Europe.
 * Its leaves hold no outline but Denmark's, Sweden's, the two Armenias' and
 * Georgia's, which the places there are placed by.
 *
 * The places: the Struve Geodetic Arc (8340), a whole with no ground of its
 * own, of two stations, Aavasaksa in Lappi (8341) and Rudi in Moldova (8342);
 * the Uffizi in Toscana (8343); the Øresund Bridge (8344), on its line, in
 * Hovedstaden and Skåne; a lavender field in Provence (8345); the Matenadaran
 * in Yerevan (8346); the Bagratashen–Sadakhlo crossing of the Debed (8347), on
 * its line, in Armenia and Georgia. Everything is
 * deleted before and after; the dependants cascade.
 */

const ADMIN = 8300;
const OTHER = 8330;
const D = {
  DK: 99860, HOVEDSTADEN: 99861, JYLLAND: 99862, SJAELLAND: 99863, SE: 99864, SKANE: 99865,
  IT: 99866, TOSCANA: 99867, UMBRIA: 99868, FR: 99869, PROVENCE: 99870, BRETAGNE: 99871,
  TR: 99872, THRACE: 99873, ANATOLIA: 99874, FI: 99875, LAPPI: 99876, UUSIMAA: 99877, MD: 99878, AM: 99879, GE: 99880,
};
const A = {
  EUROPE: 8301, DENMARK: 8302, HOVEDSTADEN: 8303, JYLLAND: 8304, SJAELLAND: 8305, SWEDEN: 8306, SKANE: 8307,
  ITALY: 8308, TOSCANA: 8309, UMBRIA: 8310, FRANCE: 8311, PROVENCE: 8312, BRETAGNE: 8313,
  THRACE: 8314, ASIA: 8315, ANATOLIA: 8316, FINLAND: 8317, LAPPI: 8318, UUSIMAA: 8319, MOLDOVA: 8320,
};
const W = {
  SCANDINAVIA: 8331, DENMARK: 8332, SWEDEN: 8333, ITALY: 8334, TUSCANY: 8335, TURKEY: 8336, BELT: 8337, FRANCE: 8338,
  EASTERN_EUROPE: 8321, ARMENIA_IN_EUROPE: 8322, WESTERN_ASIA: 8323, ARMENIA_IN_ASIA: 8324, GEORGIA: 8325,
};
const STRUVE = 8340;
const AAVASAKSA = 8341;
const RUDI = 8342;
const UFFIZI = 8343;
const ORESUND = 8344;
const LAVENDER = 8345;
const MATENADARAN = 8346;
const BAGRATASHEN = 8347;
const PLACES = [STRUVE, AAVASAKSA, RUDI, UFFIZI, ORESUND, LAVENDER, MATENADARAN, BAGRATASHEN];
const TRAVELLER = '00000000-0000-4000-8000-000000008300';
const OTHER_TRAVELLER = '00000000-0000-4000-8000-000000008301';

let traveller: Express.User;
let otherTraveller: Express.User;

const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, OTHER_TRAVELLER]]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[ADMIN, OTHER]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[ADMIN, OTHER]]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
}

/** Regions of a view, parents first, each with its members and, for a leaf a place is placed in, an outline. */
async function regions(view: number, rows: Array<[number, string, number | null, number[], string?]>): Promise<void> {
  for (const [id, name, parent, members] of rows) {
    await pool.query(
      'INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES ($1, $2, $3, $4)', [id, view, name, parent],
    );
    for (const division of members) {
      await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [id, division]);
    }
  }
  // Outlines last, once the tree is whole: a child's outline clears its parent's.
  for (const [id, , , , outline] of rows) {
    if (outline) await pool.query(`UPDATE regions SET geom = ${outline} WHERE id = $1`, [id]);
  }
}

/** A place a reader is shown, at a coordinate or none. */
async function place(id: number, name: string, at: [number, number] | null): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, CASE WHEN $3::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($3, $4), 4326) END)`,
    [id, name, at?.[0] ?? null, at?.[1] ?? null],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`],
  );
}

/** A place's line, from its record, which places it in every region the line reaches. */
async function line(placeId: number, [[w, s], [e, n]]: [[number, number], [number, number]]): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'line',
            ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint($2, $3), ST_MakePoint($4, $5)), 4326)),
            ARRAY[$6::text], 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [placeId, w, s, e, n, `way/${placeId}`],
  );
}

beforeEach(async () => {
  await clear();
  const users = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user'), ($2, 'Another traveller', 'user')
     RETURNING id`,
    [TRAVELLER, OTHER_TRAVELLER],
  );
  traveller = { id: users.rows[0].id, role: 'user' } as Express.User;
  otherTraveller = { id: users.rows[1].id, role: 'user' } as Express.User;

  await pool.query(`
    INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
      (${D.DK}, 'Denmark', NULL, ${box(8.0, 54.5, 12.75, 57.8)}),
      (${D.HOVEDSTADEN}, 'Hovedstaden', ${D.DK}, ${box(12.0, 55.5, 12.75, 56.1)}),
      (${D.JYLLAND}, 'Jylland', ${D.DK}, ${box(8.0, 54.8, 10.9, 57.8)}),
      (${D.SJAELLAND}, 'Sjælland', ${D.DK}, ${box(10.9, 54.9, 12.0, 56.0)}),
      (${D.SE}, 'Sweden', NULL, ${box(12.8, 55.3, 23.9, 69.1)}),
      (${D.SKANE}, 'Skåne', ${D.SE}, ${box(12.8, 55.3, 14.6, 56.5)}),
      (${D.IT}, 'Italy', NULL, ${box(6.6, 36.6, 18.5, 47.1)}),
      (${D.TOSCANA}, 'Toscana', ${D.IT}, ${box(10.0, 42.3, 12.4, 44.5)}),
      (${D.UMBRIA}, 'Umbria', ${D.IT}, ${box(12.4, 42.4, 13.3, 43.6)}),
      (${D.FR}, 'France', NULL, ${box(-5.2, 42.3, 8.2, 51.1)}),
      (${D.PROVENCE}, 'Provence-Alpes-Côte d''Azur', ${D.FR}, ${box(4.2, 43.0, 7.7, 45.1)}),
      (${D.BRETAGNE}, 'Bretagne', ${D.FR}, ${box(-5.2, 47.2, -1.0, 48.9)}),
      (${D.TR}, 'Turkey', NULL, ${box(26.0, 36.0, 44.8, 42.1)}),
      (${D.THRACE}, 'East Thrace', ${D.TR}, ${box(26.0, 40.0, 29.0, 42.1)}),
      (${D.ANATOLIA}, 'Anatolia', ${D.TR}, ${box(29.0, 36.0, 44.8, 42.1)}),
      (${D.FI}, 'Finland', NULL, ${box(20.5, 59.8, 31.6, 70.1)}),
      (${D.LAPPI}, 'Lappi', ${D.FI}, ${box(20.5, 65.7, 29.5, 70.1)}),
      (${D.UUSIMAA}, 'Uusimaa', ${D.FI}, ${box(23.0, 59.8, 26.0, 60.8)}),
      (${D.MD}, 'Moldova', NULL, ${box(26.6, 45.4, 30.2, 48.5)}),
      (${D.AM}, 'Armenia', NULL, ${box(43.4, 38.8, 46.6, 41.3)}),
      (${D.GE}, 'Georgia', NULL, ${box(40.0, 41.3, 46.7, 43.6)})
  `);
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Administrative (visit states fixture)', false),
       ($2, 'Another view (visit states fixture)', false)`,
    [ADMIN, OTHER],
  );
  await regions(ADMIN, [
    [A.EUROPE, 'Europe', null, []], [A.ASIA, 'Asia', null, []],
    [A.DENMARK, 'Denmark', A.EUROPE, [D.DK]],
    [A.HOVEDSTADEN, 'Hovedstaden', A.DENMARK, [D.HOVEDSTADEN], box(12.0, 55.5, 12.75, 56.1)],
    [A.JYLLAND, 'Jylland', A.DENMARK, [D.JYLLAND]], [A.SJAELLAND, 'Sjælland', A.DENMARK, [D.SJAELLAND]],
    [A.SWEDEN, 'Sweden', A.EUROPE, [D.SE]],
    [A.SKANE, 'Skåne', A.SWEDEN, [D.SKANE], box(12.8, 55.3, 14.6, 56.5)],
    [A.ITALY, 'Italy', A.EUROPE, [D.IT]],
    [A.TOSCANA, 'Toscana', A.ITALY, [D.TOSCANA], box(10.0, 42.3, 12.4, 44.5)], [A.UMBRIA, 'Umbria', A.ITALY, [D.UMBRIA]],
    [A.FRANCE, 'France', A.EUROPE, [D.FR]],
    [A.PROVENCE, 'Provence-Alpes-Côte d\'Azur', A.FRANCE, [D.PROVENCE], box(4.2, 43.0, 7.7, 45.1)],
    [A.BRETAGNE, 'Bretagne', A.FRANCE, [D.BRETAGNE]],
    [A.THRACE, 'Turkey (East Thrace)', A.EUROPE, [D.THRACE]], [A.ANATOLIA, 'Turkey (Anatolia)', A.ASIA, [D.ANATOLIA]],
    [A.FINLAND, 'Finland', A.EUROPE, [D.FI]],
    [A.LAPPI, 'Lappi', A.FINLAND, [D.LAPPI], box(20.5, 65.7, 29.5, 70.1)], [A.UUSIMAA, 'Uusimaa', A.FINLAND, [D.UUSIMAA]],
    [A.MOLDOVA, 'Moldova', A.EUROPE, [D.MD], box(26.6, 45.4, 30.2, 48.5)],
  ]);
  await regions(OTHER, [
    [W.SCANDINAVIA, 'Scandinavia', null, []],
    [W.DENMARK, 'Denmark', W.SCANDINAVIA, [D.DK], box(8.0, 54.5, 12.75, 57.8)],
    [W.SWEDEN, 'Sweden', W.SCANDINAVIA, [D.SE], box(12.8, 55.3, 23.9, 69.1)],
    [W.ITALY, 'Italy', null, []], [W.TUSCANY, 'Tuscany', W.ITALY, [D.TOSCANA]],
    [W.TURKEY, 'Turkey', null, [D.TR]],
    [W.BELT, 'The Great Belt shores', null, [D.JYLLAND, D.SJAELLAND]],
    [W.FRANCE, 'France', null, [D.FR]],
    [W.EASTERN_EUROPE, 'Eastern Europe', null, []],
    [W.ARMENIA_IN_EUROPE, 'Armenia', W.EASTERN_EUROPE, [D.AM], box(43.4, 38.8, 46.6, 41.3)],
    [W.WESTERN_ASIA, 'Western Asia', null, []],
    [W.ARMENIA_IN_ASIA, 'Armenia', W.WESTERN_ASIA, [D.AM], box(43.4, 38.8, 46.6, 41.3)],
    [W.GEORGIA, 'Georgia', W.EASTERN_EUROPE, [D.GE], box(40.0, 41.3, 46.7, 43.6)],
  ]);

  await place(STRUVE, 'Struve Geodetic Arc (visit states fixture)', null);
  await place(AAVASAKSA, 'Aavasaksa (visit states fixture)', [24.0, 66.4]);
  await place(RUDI, 'Rudi (visit states fixture)', [28.05, 48.3]);
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator'), ($1, $3, 'curator')`,
    [STRUVE, AAVASAKSA, RUDI],
  );
  await place(UFFIZI, 'Uffizi (visit states fixture)', [11.255, 43.768]);
  await place(LAVENDER, 'A lavender field (visit states fixture)', [5.9, 43.8]);
  await place(MATENADARAN, 'Matenadaran (visit states fixture)', [44.521, 40.192]);
  // The bridge's coordinate stands in the strait, nearly as near both shores; its line reaches into each.
  await place(ORESUND, 'Øresund Bridge (visit states fixture)', [12.775, 55.6]);
  await line(ORESUND, [[12.6, 55.62], [12.95, 55.57]]);
  // The crossing stands on the Armenian bank; its line reaches over the Debed into Georgia.
  await place(BAGRATASHEN, 'Bagratashen–Sadakhlo crossing (visit states fixture)', [44.81, 41.25]);
  await line(BAGRATASHEN, [[44.81, 41.22], [44.81, 41.36]]);
  for (const view of [ADMIN, OTHER]) await assignRegionsForExperiences(PLACES, view);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const tickPlace = (experienceId: number, caller = traveller) =>
  markVisited({ params: { experienceId }, body: {}, caller });
const tickRegion = (regionId: number, caller = traveller) =>
  markRegionVisited({ params: { regionId }, body: {}, caller });

/** The traveller's regions of a view by name, each with how it reads and whether they ticked it there. */
async function states(view: number, caller = traveller): Promise<Record<string, string>> {
  const rows = await regionVisitStates(caller.id, view);
  const names = await pool.query<{ id: number; name: string }>(
    'SELECT id, name FROM regions WHERE id = ANY($1::int[])', [rows.map(row => row.region_id)],
  );
  const nameOf = new Map(names.rows.map(row => [row.id, row.name]));
  return Object.fromEntries(rows.map(row => [nameOf.get(row.region_id), row.ticked ? `${row.how}, ticked` : row.how]));
}

describe("a region's visited state, read (ADR-0219 decision 9)", () => {
  it('counts a Struve station in Finland in its leaf and every region above, and Moldova not at all', async () => {
    await tickPlace(AAVASAKSA);

    expect(await states(ADMIN)).toEqual({ Lappi: 'counted', Finland: 'counted', Europe: 'counted' });
  });

  it('paints nothing for the Arc ticked as a whole, which holds no ground of its own (ADR-0225 decision 46)', async () => {
    await tickPlace(STRUVE);

    expect(await states(ADMIN)).toEqual({});
    expect(await states(OTHER)).toEqual({});
  });

  it('counts Toscana ticked here, and the Tuscany of the other view, which holds all of its divisions', async () => {
    await tickRegion(A.TOSCANA);

    expect(await states(ADMIN)).toEqual({ Toscana: 'counted, ticked', Italy: 'counted', Europe: 'counted' });
    expect(await states(OTHER)).toEqual({ Tuscany: 'counted', Italy: 'counted' });
  });

  it('reads France ticked as somewhere in France, until a place in Provence counts it, and keeps the tick', async () => {
    await tickRegion(A.FRANCE);

    expect(await states(ADMIN)).toEqual({ France: 'somewhere, ticked', Europe: 'somewhere' });
    // The other view's France is one leaf, and holds all of the ticked one's ground.
    expect(await states(OTHER)).toEqual({ France: 'counted' });

    await tickPlace(LAVENDER);
    expect(await states(ADMIN)).toEqual({
      'Provence-Alpes-Côte d\'Azur': 'counted', France: 'counted, ticked', Europe: 'counted',
    });
  });

  it('paints neither shore of the Øresund Bridge, only the region holding both, lighter (ADR-0224 decision 1)', async () => {
    await tickPlace(ORESUND);

    expect(await states(ADMIN)).toEqual({ Europe: 'somewhere' });
    expect(await states(OTHER)).toEqual({ Scandinavia: 'somewhere' });

    // A Swedish place visited beside it counts Sweden, and Denmark still reads nothing of its own.
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(13.0, 55.6), 4326) WHERE id = $1', [LAVENDER]);
    await assignRegionsForExperiences([LAVENDER], ADMIN);
    await tickPlace(LAVENDER);
    expect(await states(ADMIN)).toEqual({ Skåne: 'counted', Sweden: 'counted', Europe: 'counted' });
  });

  it('counts both of the Armenias a view lists, under Europe and under Asia, for a museum in Yerevan', async () => {
    await tickPlace(MATENADARAN);

    const rows = await regionVisitStates(traveller.id, OTHER);
    expect(rows.map(row => [row.region_id, row.how])).toEqual([
      [W.EASTERN_EUROPE, 'counted'], [W.ARMENIA_IN_EUROPE, 'counted'],
      [W.WESTERN_ASIA, 'counted'], [W.ARMENIA_IN_ASIA, 'counted'],
    ]);
  });

  it('paints nothing in the view that splits Turkey for a whole Turkey ticked elsewhere (ADR-0224 decision 5)', async () => {
    await tickRegion(W.TURKEY);

    expect(await states(ADMIN)).toEqual({});
    expect(await states(OTHER)).toEqual({ Turkey: 'counted, ticked' });
  });

  it('paints Denmark lighter for a region drawn over both shores of the Great Belt, and neither shore', async () => {
    // traveller-052: the drawn region holds Jylland and Sjælland; only Denmark holds both.
    await tickRegion(W.BELT);

    expect(await states(ADMIN)).toEqual({ Denmark: 'somewhere', Europe: 'somewhere' });
  });

  it('reads no visit\'s date: the same regions count with trips of 1975, 2015 and 2024 as with none (R15)', async () => {
    await tickPlace(AAVASAKSA);
    await tickPlace(UFFIZI);
    await tickRegion(A.FRANCE);
    const undated = { admin: await states(ADMIN), other: await states(OTHER) };
    const visited = async () => {
      const { visitedIds, wholeProgress, total } = await getVisitedIds({ query: {}, caller: traveller });
      return { visitedIds: [...visitedIds].sort(), wholeProgress, total };
    };
    const undatedPlaces = await visited();

    for (const [i, year] of [1975, 2015, 2024].entries()) {
      const date = { year, month: null, day: null };
      await addTrip({ params: { experienceId: [AAVASAKSA, UFFIZI, AAVASAKSA][i] }, body: date, caller: traveller });
      await addRegionTrip({ params: { regionId: A.FRANCE }, body: date, caller: traveller });
    }
    const trips = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id WHERE v.user_id = $1`,
      [traveller.id],
    );
    expect(trips.rows[0].n).toBe(6);

    expect({ admin: await states(ADMIN), other: await states(OTHER) }).toEqual(undated);
    expect(await visited()).toEqual(undatedPlaces);
  });

  it("reads the caller's own visits alone, and answers each region once with the caller's own tick", async () => {
    await tickRegion(A.TOSCANA, otherTraveller);
    await tickPlace(AAVASAKSA, otherTraveller);
    await tickRegion(A.UMBRIA);

    expect(await getRegionVisitStates({ params: { worldViewId: ADMIN }, caller: traveller })).toEqual([
      { region_id: A.EUROPE, how: 'counted', tick: null },
      { region_id: A.ITALY, how: 'counted', tick: null },
      { region_id: A.UMBRIA, how: 'counted', tick: { marked_at: expect.any(String), notes: null } },
    ]);
  });
});

describe('which side of a place in two counted regions the traveller was on (#2892, ADR-0219 decision 5)', () => {
  const answer = (experienceId: number, regionId: number, caller = traveller) =>
    answerPlaceSide({ params: { experienceId }, body: { regionId }, caller });
  const sidesIn = (worldViewId: number, caller = traveller) => getPlaceSides({ params: { worldViewId }, caller });
  const regionTicks = async (caller = traveller) => (await pool.query<{ region_id: number }>(
    'SELECT region_id FROM user_visits WHERE user_id = $1 AND region_id IS NOT NULL ORDER BY region_id', [caller.id],
  )).rows.map(row => row.region_id);
  const BRIDGE = 'Øresund Bridge (visit states fixture)';

  it('asks the side of the Øresund Bridge on the region holding both shores, offering the two shores alone', async () => {
    await tickPlace(ORESUND);
    await tickPlace(UFFIZI);

    expect(await sidesIn(ADMIN)).toEqual([{
      experienceId: ORESUND, name: BRIDGE, askedOn: [A.EUROPE],
      sides: [{ id: A.HOVEDSTADEN, name: 'Hovedstaden', ticked: false }, { id: A.SKANE, name: 'Skåne', ticked: false }],
    }]);
    expect(await sidesIn(OTHER)).toEqual([{
      experienceId: ORESUND, name: BRIDGE, askedOn: [W.SCANDINAVIA],
      sides: [{ id: W.DENMARK, name: 'Denmark', ticked: false }, { id: W.SWEDEN, name: 'Sweden', ticked: false }],
    }]);
  });

  it('counts Skåne and Sweden once the side is answered as Skåne, a tick of its own, and asks no more', async () => {
    await tickPlace(ORESUND);

    const answered = await answer(ORESUND, A.SKANE);

    expect(answered).toMatchObject({ region_id: A.SKANE, notes: null });
    expect(await regionTicks()).toEqual([A.SKANE]);
    expect(await states(ADMIN)).toEqual({ Skåne: 'counted, ticked', Sweden: 'counted', Europe: 'counted' });
    expect((await sidesIn(ADMIN))[0].sides).toEqual([
      { id: A.HOVEDSTADEN, name: 'Hovedstaden', ticked: false }, { id: A.SKANE, name: 'Skåne', ticked: true },
    ]);
  });

  it('counts both shores for a traveller who answers both, as two ticks', async () => {
    await tickPlace(ORESUND);

    await answer(ORESUND, A.HOVEDSTADEN);
    await answer(ORESUND, A.SKANE);

    expect(await regionTicks()).toEqual([A.HOVEDSTADEN, A.SKANE]);
    expect(await states(ADMIN)).toEqual({
      Hovedstaden: 'counted, ticked', Denmark: 'counted', Skåne: 'counted, ticked', Sweden: 'counted', Europe: 'counted',
    });
    expect((await sidesIn(ADMIN))[0].sides.map(side => side.ticked)).toEqual([true, true]);
  });

  it('refuses a region the bridge does not lie in, and a place in one region, writing nothing', async () => {
    await tickPlace(ORESUND);
    await tickPlace(UFFIZI);

    // Sjælland is Danish and on no shore of the bridge; Sweden holds a shore but is not one; Toscana is the Uffizi's alone.
    await expect(answer(ORESUND, A.SJAELLAND)).rejects.toMatchObject({ statusCode: 409 });
    await expect(answer(ORESUND, A.SWEDEN)).rejects.toMatchObject({ statusCode: 409 });
    await expect(answer(UFFIZI, A.TOSCANA)).rejects.toMatchObject({ statusCode: 409 });

    expect(await regionTicks()).toEqual([]);
    expect(await states(ADMIN)).toEqual({ Toscana: 'counted', Italy: 'counted', Europe: 'counted' });
  });

  it('offers Armenia once for a crossing into Georgia, in a view that lists Armenia twice, and says it by either', async () => {
    await tickPlace(BAGRATASHEN);

    const georgia = { id: W.GEORGIA, name: 'Georgia', ticked: false };
    expect(await sidesIn(OTHER)).toEqual([{
      experienceId: BAGRATASHEN, name: 'Bagratashen–Sadakhlo crossing (visit states fixture)', askedOn: [W.EASTERN_EUROPE],
      sides: [{ id: W.ARMENIA_IN_EUROPE, name: 'Armenia', ticked: false }, georgia],
    }]);
    // The Armenia offered is the one taken; its twin, not offered, is refused.
    await expect(answer(BAGRATASHEN, W.ARMENIA_IN_ASIA)).rejects.toMatchObject({ statusCode: 409 });

    await tickRegion(W.ARMENIA_IN_ASIA);
    expect((await sidesIn(OTHER))[0].sides).toEqual([{ id: W.ARMENIA_IN_EUROPE, name: 'Armenia', ticked: true }, georgia]);
  });

  it("answers 404 for a place the caller has not ticked, whoever else has, and lists no other traveller's places", async () => {
    await tickPlace(ORESUND, otherTraveller);

    await expect(answer(ORESUND, A.SKANE)).rejects.toMatchObject({ statusCode: 404 });

    expect(await regionTicks()).toEqual([]);
    expect(await regionTicks(otherTraveller)).toEqual([]);
    expect(await sidesIn(ADMIN)).toEqual([]);
    expect((await sidesIn(ADMIN, otherTraveller)).map(place => place.experienceId)).toEqual([ORESUND]);
  });
});
