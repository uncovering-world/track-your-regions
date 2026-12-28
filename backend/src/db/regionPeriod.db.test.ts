import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { answerHandPlacement } from '../controllers/experience/handPlacements.js';
import { addRegionTrip, getRegionTrips } from '../controllers/experience/tripController.js';
import { markRegionVisited } from '../controllers/user/visitedRegions.js';
import { createRegion, deleteRegion, updateRegion } from '../controllers/worldView/regionCrud.js';
import { addDivisionsToRegion } from '../controllers/worldView/regionMemberMutations.js';
import { deleteWorldView } from '../controllers/worldView/worldViewCrud.js';
import { regionVisitStates } from './regionVisits.js';
import { beginRegionTransaction, setRegionPeriod } from './regionWriter.js';

/**
 * A region's period, and an end that closes it (#2891, ADR-0219 decision 6,
 * ADR-0225 decisions 36 and 41), against PostgreSQL: the period's one writer,
 * the closing it records and what it places again, a closed region kept with
 * its ticks and drawn and counted nowhere, a trip held to the period, and each
 * refusal, in words, having written nothing.
 *
 * The divisions: the South Caucasus's Armenia, Azerbaijan and Artsakh's ground
 * within it; Sudan and South Sudan. A public world view draws them, and a
 * second one holds the same ground for a tick to go to.
 */

const D = { ARMENIA: 992890, AZERBAIJAN: 992891, ARTSAKH: 992892, SUDAN: 992893, SOUTH_SUDAN: 992894 };
const VIEWS = [28910, 28911];
const [CAUCASUS, OTHER] = VIEWS;
const MONASTERY = 28910;
/** Its key comes before the monastery's (`lock_place_regions()`). */
const NEIGHBOUR = 28900;
const TRAVELLER = '00000000-0000-4000-8000-000000028910';
const ADMIN = '00000000-0000-4000-8000-000000028911';

let traveller: Express.User;
let admin: Express.User;

const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[MONASTERY, NEIGHBOUR]]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, ADMIN]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [VIEWS]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [VIEWS]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
}

/** A public world view and its regions, parents first: [name, parent's name or null, divisions, outline]. */
async function view(id: number, rows: Array<[string, string | null, number[], string?]>): Promise<Record<string, number>> {
  await pool.query('INSERT INTO world_views (id, name, is_default, is_public) VALUES ($1, $2, false, true)', [id, `View ${id}`]);
  const ids: Record<string, number> = {};
  for (const [name, parent, members, outline] of rows) {
    ids[name] = (await pool.query<{ id: number }>(
      'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id',
      [id, name, parent === null ? null : ids[parent]],
    )).rows[0].id;
    for (const division of members) {
      await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [ids[name], division]);
    }
    // After its members, whose change clears a region's outline (invalidate_member_regions_geometry()).
    if (outline) await pool.query(`UPDATE regions SET geom = ${outline} WHERE id = $1`, [ids[name]]);
  }
  return ids;
}

/** The Caucasus view: Armenia and Azerbaijan, and Artsakh drawn on its ground. */
const caucasus = () => view(CAUCASUS, [
  ['Caucasus', null, []],
  ['Armenia', 'Caucasus', [D.ARMENIA], box(43.4, 38.8, 46.6, 41.3)],
  ['Azerbaijan', 'Caucasus', [D.AZERBAIJAN], box(46.6, 38.4, 50.4, 41.9)],
  ['Artsakh', 'Caucasus', [D.ARTSAKH], box(46.2, 39.2, 47.2, 40.3)],
]);

type End = { year: number; month: number | null; day: number | null } | null;

/** The admin's edit of a region's period, as the editor's dialog sends it. */
const setPeriod = (regionId: number, from: End, until: End) =>
  updateRegion({ params: { regionId }, body: { period: { from, until } }, caller: admin });

const ARTSAKH_ENDED = { year: 2024, month: 1, day: 1 };

/** What `run` was refused with: its status and its words. */
async function refusal(run: () => Promise<unknown>): Promise<{ status: number; message: string }> {
  try {
    await run();
  } catch (err) {
    const { statusCode, message } = err as { statusCode: number; message: string };
    return { status: statusCode, message };
  }
  throw new Error('not refused');
}

/** The region's period columns as stored. */
async function stored(regionId: number) {
  return (await pool.query<{ ended: boolean; until_year: number | null; from_year: number | null }>(
    'SELECT ended, until_year, from_year FROM regions WHERE id = $1', [regionId],
  )).rows[0];
}

beforeEach(async () => {
  await clear();
  const user = (uuid: string, role: string) => pool.query<{ id: number }>(
    'INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, $3) RETURNING id', [uuid, `A ${role}`, role],
  );
  traveller = { id: (await user(TRAVELLER, 'user')).rows[0].id, role: 'user' } as Express.User;
  admin = { id: (await user(ADMIN, 'admin')).rows[0].id, role: 'admin' } as Express.User;
  await pool.query(`
    INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
      (${D.ARMENIA}, 'Armenia', NULL, ${box(43.4, 38.8, 46.6, 41.3)}),
      (${D.AZERBAIJAN}, 'Azerbaijan', NULL, ${box(46.6, 38.4, 50.4, 41.9)}),
      (${D.ARTSAKH}, 'Artsakh''s ground', ${D.AZERBAIJAN}, ${box(46.6, 39.2, 47.2, 40.3)}),
      (${D.SUDAN}, 'Sudan', NULL, ${box(22, 10, 38, 22)}),
      (${D.SOUTH_SUDAN}, 'South Sudan', NULL, ${box(24, 3.5, 35.9, 10)})
  `);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a region closed as an entity', () => {
  it('keeps its tick, records its closing, and paints and counts nothing of today: Artsakh', async () => {
    const r = await caucasus();
    await markRegionVisited({ params: { regionId: r.Artsakh }, body: {}, caller: traveller });

    const region = await setPeriod(r.Artsakh, { year: 1991, month: 9, day: 2 }, ARTSAKH_ENDED);

    expect(region).toMatchObject({ closed: true, period: { until: ARTSAKH_ENDED } });
    expect(region.closingRecordedAt).not.toBeNull();
    expect((await pool.query(
      'SELECT kind, act, successor_region_id, decided_by, division_ids FROM region_changes WHERE region_id = $1', [r.Artsakh],
    )).rows).toEqual([{ kind: 'replaced', act: 'closed', successor_region_id: null, decided_by: admin.id, division_ids: [D.ARTSAKH] }]);
    expect(await regionVisitStates(traveller.id, CAUCASUS)).toMatchObject([
      { region_id: r.Artsakh, name: 'Artsakh', how: 'closed', marked_at: expect.any(Date), notes: null, ticked: true },
    ]);
  });

  it('places what it held by its ground again, holding none, and takes it back when opened again', async () => {
    const r = await caucasus();
    await pool.query(
      "INSERT INTO experiences (id, name, location) VALUES ($1, 'Gandzasar (fixture)', ST_SetSRID(ST_MakePoint(46.9, 39.8), 4326))",
      [MONASTERY],
    );
    const placedIn = async () => (await pool.query<{ region_id: number }>(
      'SELECT region_id FROM experience_regions WHERE experience_id = $1 ORDER BY region_id', [MONASTERY],
    )).rows.map((row) => row.region_id);
    expect(await placedIn()).toContain(r.Artsakh);

    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    expect(await placedIn()).not.toContain(r.Artsakh);

    await setPeriod(r.Artsakh, null, null);
    expect(await stored(r.Artsakh)).toMatchObject({ ended: false, until_year: null });
    expect(await placedIn()).toContain(r.Artsakh);
    // The closing stays as the history of the region.
    expect((await pool.query('SELECT 1 FROM region_changes WHERE region_id = $1', [r.Artsakh])).rowCount).toBe(1);
  });

  it('gives back what it held by being nearest, and what lies near its line, when opened again', async () => {
    const r = await caucasus();
    // The world view the border ask reads, so its leaves near a point are kept.
    await pool.query("UPDATE world_views SET source_type = 'base_layer' WHERE id = $1", [CAUCASUS]);
    expect((await pool.query('SELECT border_ask_world_view() AS id')).rows).toEqual([{ id: CAUCASUS }]);
    // An oil platform 4 km off Azerbaijan's coast; then the place 90 m inside Armenia.
    const stands = (lon: number) => pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'Near Azerbaijan (fixture)', ST_SetSRID(ST_MakePoint($2, 41.0), 4326))
       ON CONFLICT (id) DO UPDATE SET location = EXCLUDED.location`, [MONASTERY, lon],
    );
    const held = async (table: 'experience_regions' | 'experience_border_leaves') => (await pool.query<{ region_id: number }>(
      `SELECT region_id FROM ${table} WHERE experience_id = $1 AND region_id <> $2 ORDER BY region_id`, [MONASTERY, r.Caucasus],
    )).rows.map((row) => row.region_id);

    await stands(50.45);
    expect(await held('experience_regions')).toEqual([r.Azerbaijan]);
    await setPeriod(r.Azerbaijan, null, ARTSAKH_ENDED);
    expect(await held('experience_regions')).toEqual([]);
    await setPeriod(r.Azerbaijan, null, null);
    expect(await held('experience_regions')).toEqual([r.Azerbaijan]);

    await stands(46.599);
    expect(await held('experience_border_leaves')).toEqual([r.Armenia, r.Azerbaijan]);
    await setPeriod(r.Azerbaijan, null, ARTSAKH_ENDED);
    expect(await held('experience_border_leaves')).toEqual([]);
    await setPeriod(r.Azerbaijan, null, null);
    expect(await held('experience_border_leaves')).toEqual([r.Armenia, r.Azerbaijan]);
    expect(await held('experience_regions')).toEqual([r.Armenia]);
  });

  it('asks where a place put in it by hand goes now, offering the open regions on its divisions', async () => {
    const r = await caucasus();
    await pool.query("INSERT INTO experiences (id, name) VALUES ($1, 'Gandzasar (fixture)')", [MONASTERY]);
    await pool.query(
      "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [MONASTERY, r.Artsakh],
    );

    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);

    expect((await pool.query(
      'SELECT region_id, former_region_name, former_change_id IS NOT NULL AS asked, offered_region_ids FROM experience_regions WHERE experience_id = $1',
      [MONASTERY],
    )).rows).toEqual([{ region_id: r.Artsakh, former_region_name: 'Artsakh', asked: true, offered_region_ids: [r.Azerbaijan] }]);
  });

  it('takes the keys of every place it will place again before it writes the ones put in it by hand', async () => {
    const r = await caucasus();
    await pool.query(`
      INSERT INTO experiences (id, name, location) VALUES
        ($1, 'Gandzasar (fixture)', NULL),
        ($2, 'Dadivank (fixture)', ST_SetSRID(ST_MakePoint(46.9, 39.8), 4326))
    `, [MONASTERY, NEIGHBOUR]);
    await pool.query(
      "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [MONASTERY, r.Artsakh],
    );
    const client = await pool.connect();
    const keys = async () => (await client.query<{ key: number }>(
      "SELECT objid::int AS key FROM pg_locks WHERE locktype = 'advisory' AND classid = 1197 AND pid = pg_backend_pid() ORDER BY 1",
    )).rows.map((row) => row.key);
    try {
      for (const until of [ARTSAKH_ENDED, null]) {
        await setRegionPeriod(await beginRegionTransaction(client), r.Artsakh, { from: null, until }, admin.id);
        const held = await keys();
        expect(held).toEqual([NEIGHBOUR % 1024, MONASTERY % 1024]);
        await client.query('SELECT settle_place_ground()');
        expect(await keys()).toEqual(held);
        await client.query('COMMIT');
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('withdraws that question when opened again, keeping its listing in another view', async () => {
    const r = await caucasus();
    const other = await view(OTHER, [['Karabakh', null, [D.ARTSAKH]]]);
    await pool.query("INSERT INTO experiences (id, name) VALUES ($1, 'Gandzasar (fixture)')", [MONASTERY]);
    await pool.query(
      "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [MONASTERY, r.Artsakh],
    );
    const rows = async () => (await pool.query<{ region_id: number; asked: boolean }>(
      'SELECT region_id, offered_region_ids IS NOT NULL AS asked FROM experience_regions WHERE experience_id = $1 ORDER BY region_id',
      [MONASTERY],
    )).rows;
    // The region above lists it by the same placement while Artsakh is not closed.
    const above = { region_id: r.Caucasus, asked: false };
    expect(await rows()).toEqual([above, { region_id: r.Artsakh, asked: false }, { region_id: other.Karabakh, asked: false }]);

    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    expect(await rows()).toEqual([{ region_id: r.Artsakh, asked: true }, { region_id: other.Karabakh, asked: false }]);

    await setPeriod(r.Artsakh, null, null);
    expect(await rows()).toEqual([above, { region_id: r.Artsakh, asked: false }, { region_id: other.Karabakh, asked: false }]);
    expect((await pool.query(
      'SELECT former_region_name, former_change_id FROM experience_regions WHERE region_id = $1', [r.Artsakh],
    )).rows).toEqual([{ former_region_name: null, former_change_id: null }]);
  });

  /** Gandzasar, put in Artsakh by hand, asked about since Shusha was merged into Artsakh, with Artsakh on offer. */
  async function askedSinceShusha(r: Record<string, number>): Promise<number> {
    await pool.query("INSERT INTO experiences (id, name) VALUES ($1, 'Gandzasar (fixture)')", [MONASTERY]);
    const { rows: [merge] } = await pool.query<{ id: number }>(`
      INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id, division_ids)
      VALUES ($1, NULL, 'Shusha', 'redrawn', 'merged', $2, '{}') RETURNING id
    `, [CAUCASUS, r.Artsakh]);
    await pool.query(`
      INSERT INTO experience_regions (experience_id, region_id, assignment_type, former_region_name, former_change_id, offered_region_ids)
      VALUES ($1, $2, 'manual', 'Shusha', $3, $4)
    `, [MONASTERY, r.Artsakh, merge.id, [r.Artsakh]]);
    return merge.id;
  }

  const question = async (regionId: number) => (await pool.query(
    'SELECT former_region_name, former_change_id, offered_region_ids FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
    [MONASTERY, regionId],
  )).rows;

  it("keeps an earlier edit's question through a closing, offering today's regions in place of the closed one", async () => {
    const r = await caucasus();
    const merge = await askedSinceShusha(r);

    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    const asked = [{ former_region_name: 'Shusha', former_change_id: merge, offered_region_ids: [r.Azerbaijan] }];
    expect(await question(r.Artsakh)).toEqual(asked);

    // Not the closing's question, so opening again leaves it to its answer.
    await setPeriod(r.Artsakh, null, null);
    expect(await question(r.Artsakh)).toEqual(asked);
  });

  it('refuses Keep on a closed region, changing nothing', async () => {
    const r = await caucasus();
    await askedSinceShusha(r);
    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    const before = await question(r.Artsakh);

    expect(await refusal(() => answerHandPlacement({
      params: { id: MONASTERY }, body: { regionId: r.Artsakh, answer: 'keep' }, caller: admin,
    }))).toEqual({
      status: 409, message: 'Artsakh is closed, so the place cannot stay in it. Choose a region of today, or leave it out.',
    });
    expect(await question(r.Artsakh)).toEqual(before);
  });

  it('is never a haven: a tick leaving a deleted view goes to an open region holding its ground', async () => {
    const r = await caucasus();
    const other = await view(OTHER, [['Karabakh', null, [D.ARTSAKH]]]);
    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    await markRegionVisited({ params: { regionId: other.Karabakh }, body: {}, caller: traveller });

    await deleteWorldView({ params: { worldViewId: OTHER } });

    expect((await pool.query<{ region_id: number }>('SELECT region_id FROM user_visits WHERE user_id = $1', [traveller.id]))
      .rows.map((row) => row.region_id)).toEqual([r.Azerbaijan]);
  });
});

describe('the refusals, in words, having written nothing', () => {
  it('refuses an end whose day has not come', async () => {
    const r = await caucasus();
    expect(await refusal(() => setPeriod(r.Artsakh, null, { year: 2999, month: 1, day: 1 }))).toEqual({
      status: 409, message: "An end can be entered once its day has come. Artsakh's end, 1 Jan 2999, is still ahead.",
    });
    expect(await stored(r.Artsakh)).toMatchObject({ ended: false, until_year: null });
    // The schema holds the same rule for a writer that skipped the check.
    await expect(pool.query('UPDATE regions SET ended = true, until_year = 2999 WHERE id = $1', [r.Artsakh]))
      .rejects.toThrow(/regions_end_come/);
  });

  it('refuses an end before the beginning', async () => {
    const r = await caucasus();
    expect(await refusal(() => setPeriod(r.Artsakh, { year: 2025, month: null, day: null }, ARTSAKH_ENDED)))
      .toEqual({ status: 409, message: 'Artsakh cannot end before it begins.' });
    expect(await stored(r.Artsakh)).toMatchObject({ ended: false, from_year: null });
  });

  it('refuses closing a region that holds an open region', async () => {
    const r = await caucasus();
    expect(await refusal(() => setPeriod(r.Caucasus, null, ARTSAKH_ENDED))).toEqual({
      status: 409, message: 'Caucasus holds regions that are still open: Armenia, Artsakh, Azerbaijan. Close them or move them out first.',
    });
    expect(await stored(r.Caucasus)).toMatchObject({ ended: false });
  });

  it('refuses an open region put under a closed one, created, added as a subregion or moved', async () => {
    const r = await caucasus();
    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);
    const words = { status: 409, message: 'Artsakh is closed, so no open region can be put under it.' };

    expect(await refusal(() => createRegion({
      params: { worldViewId: CAUCASUS }, body: { name: 'Shusha', parentRegionId: r.Artsakh },
    }))).toEqual(words);
    expect(await refusal(() => addDivisionsToRegion({
      params: { regionId: r.Artsakh }, body: { divisionIds: [D.ARTSAKH], createAsSubregions: true, inheritColor: true },
    }))).toEqual(words);
    expect(await refusal(() => updateRegion({ params: { regionId: r.Armenia }, body: { parentRegionId: r.Artsakh }, caller: admin })))
      .toEqual(words);
    expect((await pool.query('SELECT 1 FROM regions WHERE parent_region_id = $1', [r.Artsakh])).rowCount).toBe(0);
  });

  it("refuses a closed region's delete, and its view's, while a traveller's tick is on it", async () => {
    const r = await caucasus();
    await markRegionVisited({ params: { regionId: r.Artsakh }, body: {}, caller: traveller });
    await setPeriod(r.Artsakh, null, ARTSAKH_ENDED);

    expect(await refusal(() => deleteRegion({ params: { regionId: r.Artsakh }, query: { moveChildrenToParent: 'false' }, caller: admin })))
      .toEqual({
        status: 409,
        message: 'Travellers marked Artsakh visited, and it is closed. A closed region keeps its visits, so it cannot be deleted.',
      });
    expect(await refusal(() => deleteWorldView({ params: { worldViewId: CAUCASUS } }))).toEqual({
      status: 409,
      message: 'Travellers marked Artsakh visited, and it is closed. Deleting this world view would lose those visits, so it was not deleted.',
    });
    expect((await pool.query('SELECT 1 FROM user_visits WHERE region_id = $1', [r.Artsakh])).rowCount).toBe(1);
  });
});

describe('a trip held to its region\'s period', () => {
  it('refuses a trip before South Sudan began and flags one written before its beginning was', async () => {
    const r = await view(CAUCASUS, [['Africa', null, []], ['South Sudan', 'Africa', [D.SOUTH_SUDAN]]]);
    await markRegionVisited({ params: { regionId: r['South Sudan'] }, body: {}, caller: traveller });
    await addRegionTrip({ params: { regionId: r['South Sudan'] }, body: { year: 2005, month: null, day: null }, caller: traveller });

    await setPeriod(r['South Sudan'], { year: 2011, month: 7, day: 9 }, null);

    const refused = await refusal(() => addRegionTrip({
      params: { regionId: r['South Sudan'] }, body: { year: 2011, month: 6, day: null }, caller: traveller,
    }));
    expect(refused).toEqual({ status: 409, message: 'South Sudan has existed since 9 July 2011. When were you there?' });
    // A year does not settle it: 2011 fits.
    await addRegionTrip({ params: { regionId: r['South Sudan'] }, body: { year: 2011, month: null, day: null }, caller: traveller });
    const { trips } = await getRegionTrips({ params: { regionId: r['South Sudan'] }, caller: traveller });
    expect(trips.map((trip) => [trip.year, trip.doesNotFit])).toEqual([
      [2011, null],
      [2005, 'South Sudan has existed since 9 July 2011. Change the date or remove this trip.'],
    ]);
  });

  it('refuses a tick on a region whose period misses every year a visit may be recorded in', async () => {
    const r = await view(CAUCASUS, [['Europe', null, []], ['Kingdom of Sardinia', 'Europe', [D.ARMENIA]]]);
    await setPeriod(r['Kingdom of Sardinia'], null, { year: 1861, month: 3, day: 17 });

    expect(await refusal(() => markRegionVisited({ params: { regionId: r['Kingdom of Sardinia'] }, body: {}, caller: traveller })))
      .toEqual({
        status: 409,
        message: 'Kingdom of Sardinia existed until 17 March 1861. No visit can be recorded before 1900.',
      });
    expect((await pool.query('SELECT 1 FROM user_visits WHERE user_id = $1', [traveller.id])).rowCount).toBe(0);
  });
});
