import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { addRegionTrip } from '../controllers/experience/tripController.js';
import {
  answerMovedRegionVisit, getMovedRegionVisits, markRegionVisited,
} from '../controllers/user/visitedRegions.js';
import { deleteRegion } from '../controllers/worldView/regionCrud.js';
import { flattenSubregion } from '../controllers/worldView/regionMemberOperations.js';
import { removeDivisionsFromRegion } from '../controllers/worldView/regionMemberMutations.js';
import { deleteWorldView, getDeleteImpact } from '../controllers/worldView/worldViewCrud.js';

/**
 * A tick is never lost when its region goes (#2653, ADR-0219 decision 6,
 * ADR-0247), against PostgreSQL: every region edit and a world view's
 * deletion move the ticks on the regions they delete, plainly where the tick
 * still counts and otherwise as a lighter tick that asks; the one refusal is
 * a tick no region would be left to hold.
 *
 * The divisions: Italy over Toscana and Umbria, Toscana over Firenze, Siena
 * and Grosseto; Denmark over Sjælland, Fyn and Jylland; the United Kingdom over London;
 * Australia, New Zealand and Fiji; Georgia, Armenia and Dagestan. Each test builds the world views it needs,
 * public as the ones a traveller reads, from those divisions. Everything is
 * deleted before and after; the dependants cascade.
 */

const D = {
  ITALY: 99930, TOSCANA: 99931, UMBRIA: 99932, FIRENZE: 99933, SIENA: 99934, GROSSETO: 99935,
  DENMARK: 99936, SJAELLAND: 99937, FYN: 99938, JYLLAND: 99944, UK: 99939, LONDON: 99940,
  AUSTRALIA: 99941, NEW_ZEALAND: 99942, FIJI: 99943, GEORGIA: 99945, ARMENIA: 99946, DAGESTAN: 99947,
};
const VIEWS = [9930, 9931, 9932];
const [ONE, TWO, THREE] = VIEWS;
const TRAVELLER = '00000000-0000-4000-8000-000000009930';
const ADMIN = '00000000-0000-4000-8000-000000009931';

let travellerId = 0;
let admin: Express.User;
const traveller = () => ({ id: travellerId, role: 'user' }) as Express.User;

const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

async function clear(): Promise<void> {
  // The ticks go with their traveller first: the key refuses a ticked region's delete.
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, ADMIN]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [VIEWS]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [VIEWS]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
}

/** A public world view and its regions, parents first: [name, parent's name or null, divisions]. */
async function view(id: number, rows: Array<[string, string | null, number[]]>): Promise<Record<string, number>> {
  await pool.query('INSERT INTO world_views (id, name, is_default, is_public) VALUES ($1, $2, false, true)', [id, `View ${id}`]);
  const ids: Record<string, number> = {};
  for (const [name, parent, members] of rows) {
    ids[name] = (await pool.query<{ id: number }>(
      'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id',
      [id, name, parent === null ? null : ids[parent]],
    )).rows[0].id;
    for (const division of members) {
      await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [ids[name], division]);
    }
  }
  return ids;
}

async function tick(regionId: number, notes?: string, year?: number): Promise<void> {
  await markRegionVisited({ params: { regionId }, body: notes ? { notes } : {}, caller: traveller() });
  if (year) await addRegionTrip({ params: { regionId }, body: { year, month: null, day: null }, caller: traveller() });
}

/** The traveller's ticks: the region's name, whether it asks, its note and its trips' years. */
async function ticks(): Promise<string[]> {
  return (await pool.query<{ line: string }>(`
    SELECT concat_ws(' | ', r.name, CASE WHEN v.offered_region_ids IS NULL THEN 'as it was' ELSE 'asked' END,
                     v.notes, (SELECT string_agg(t.year::text, ',' ORDER BY t.year) FROM user_visit_trips t WHERE t.visit_id = v.id)) AS line
      FROM user_visits v JOIN regions r ON r.id = v.region_id
     WHERE v.user_id = $1 ORDER BY r.name
  `, [travellerId])).rows.map((row) => row.line);
}

beforeEach(async () => {
  await clear();
  travellerId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;
  admin = {
    id: (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
    )).rows[0].id,
    role: 'admin',
  } as Express.User;
  await pool.query(`
    INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
      (${D.ITALY}, 'Italy', NULL, ${box(10, 40, 15, 45)}),
      (${D.TOSCANA}, 'Toscana', ${D.ITALY}, ${box(10, 42, 12, 44)}),
      (${D.UMBRIA}, 'Umbria', ${D.ITALY}, ${box(12, 42, 13, 44)}),
      (${D.FIRENZE}, 'Firenze', ${D.TOSCANA}, ${box(10, 43.5, 12, 44)}),
      (${D.SIENA}, 'Siena', ${D.TOSCANA}, ${box(10, 43, 12, 43.5)}),
      (${D.GROSSETO}, 'Grosseto', ${D.TOSCANA}, ${box(10, 42, 12, 43)}),
      (${D.DENMARK}, 'Denmark', NULL, ${box(8, 54, 13, 58)}),
      (${D.SJAELLAND}, 'Sjælland', ${D.DENMARK}, ${box(11, 55, 13, 56)}),
      (${D.FYN}, 'Fyn', ${D.DENMARK}, ${box(9.5, 55, 11, 56)}),
      (${D.JYLLAND}, 'Jylland', ${D.DENMARK}, ${box(8, 54, 9.5, 58)}),
      (${D.UK}, 'United Kingdom', NULL, ${box(-8, 50, 2, 59)}),
      (${D.LONDON}, 'London', ${D.UK}, ${box(-0.5, 51.3, 0.3, 51.7)}),
      (${D.AUSTRALIA}, 'Australia', NULL, ${box(113, -44, 154, -10)}),
      (${D.NEW_ZEALAND}, 'New Zealand', NULL, ${box(166, -47, 179, -34)}),
      (${D.FIJI}, 'Fiji', NULL, ${box(177, -19, 179.9, -16)}),
      (${D.GEORGIA}, 'Georgia', NULL, ${box(40, 41, 46.7, 43.6)}),
      (${D.ARMENIA}, 'Armenia', NULL, ${box(43.4, 38.8, 46.6, 41.3)}),
      (${D.DAGESTAN}, 'Dagestan', NULL, ${box(45, 41.2, 48.6, 44.9)})
  `);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a region edit inside a world view', () => {
  it('moves a tick on a region deleted with its land to the region above, asking with nothing to offer', async () => {
    const one = await view(ONE, [
      ['Central Italy', null, []], ['Tuscany', 'Central Italy', [D.FIRENZE, D.SIENA, D.GROSSETO]],
      ['Umbria', 'Central Italy', [D.UMBRIA]],
    ]);
    await tick(one.Tuscany, 'Siena cathedral', 2015);

    await deleteRegion({ params: { regionId: one.Tuscany }, query: { moveChildrenToParent: 'false' }, caller: admin });

    expect(await ticks()).toEqual(['Central Italy | asked | Siena cathedral | 2015']);
    expect(await getMovedRegionVisits({ caller: traveller() })).toMatchObject([{
      regionId: one['Central Italy'], formerRegionName: 'Tuscany', change: { act: 'deleted' }, offers: [],
      trips: [{ year: 2015, month: null, day: null }],
    }]);
  });

  it('offers the regions now on its ground where its children take its place: Tuscany divided in three', async () => {
    const one = await view(ONE, [
      ['Central Italy', null, []], ['Tuscany', 'Central Italy', []],
      ['Metropolitan Florence', 'Tuscany', [D.FIRENZE]], ['Siena', 'Tuscany', [D.SIENA]],
      ['Maremma', 'Tuscany', [D.GROSSETO]], ['Umbria', 'Central Italy', [D.UMBRIA]],
    ]);
    await tick(one.Tuscany);

    await deleteRegion({ params: { regionId: one.Tuscany }, query: { moveChildrenToParent: 'true' }, caller: admin });

    const [moved] = await getMovedRegionVisits({ caller: traveller() });
    expect(moved.formerRegionName).toBe('Tuscany');
    expect(moved.offers.map((offer) => offer.name)).toEqual(['Maremma', 'Metropolitan Florence', 'Siena']);
  });

  it('offers an asked tick what lies on the ground it first stood on when its region goes again', async () => {
    const one = await view(ONE, [
      ['Italy', null, []], ['Central Italy', 'Italy', []], ['Tuscany', 'Central Italy', []],
      ['Metropolitan Florence', 'Tuscany', [D.FIRENZE]], ['Siena', 'Tuscany', [D.SIENA]],
      ['Maremma', 'Tuscany', [D.GROSSETO]], ['Umbria', 'Central Italy', [D.UMBRIA]],
    ]);
    await tick(one.Tuscany);
    await deleteRegion({ params: { regionId: one.Tuscany }, query: { moveChildrenToParent: 'true' }, caller: admin });

    await deleteRegion({ params: { regionId: one['Central Italy'] }, query: { moveChildrenToParent: 'true' }, caller: admin });

    const [moved] = await getMovedRegionVisits({ caller: traveller() });
    expect(moved).toMatchObject({ regionId: one.Italy, formerRegionName: 'Tuscany' });
    expect(moved.offers.map((offer) => offer.name)).toEqual(['Maremma', 'Metropolitan Florence', 'Siena']);
  });

  it('moves a tick plainly where the region it goes to is a leaf once the edit is done: a flatten', async () => {
    const one = await view(ONE, [['Toscana', null, []], ['Tuscany', 'Toscana', [D.TOSCANA]]]);
    await tick(one.Tuscany, 'Lucca walls', 2015);

    await flattenSubregion({ params: { parentRegionId: one.Toscana, subregionId: one.Tuscany }, caller: admin });

    expect(await ticks()).toEqual(['Toscana | as it was | Lucca walls | 2015']);
    expect(await getMovedRegionVisits({ caller: traveller() })).toEqual([]);
  });

  it('moves a tick to another view\'s region of the same ground rather than ask', async () => {
    const one = await view(ONE, [
      ['Central Italy', null, []], ['Tuscany', 'Central Italy', [D.TOSCANA]], ['Umbria', 'Central Italy', [D.UMBRIA]],
    ]);
    const two = await view(TWO, [['Italy', null, []], ['Toscana', 'Italy', [D.FIRENZE, D.SIENA, D.GROSSETO]]]);
    await tick(one.Tuscany);

    await deleteRegion({ params: { regionId: one.Tuscany }, query: { moveChildrenToParent: 'false' }, caller: admin });

    const left = await pool.query<{ region_id: number; asked: boolean }>(
      'SELECT region_id, offered_region_ids IS NOT NULL AS asked FROM user_visits WHERE user_id = $1', [travellerId],
    );
    expect(left.rows).toEqual([{ region_id: two.Toscana, asked: false }]);
  });

  it('folds two ticks that land on one region into one visit with both notes and trips', async () => {
    const one = await view(ONE, [
      ['Tuscany and Umbria', null, []], ['Tuscany', 'Tuscany and Umbria', [D.TOSCANA]],
      ['Umbria', 'Tuscany and Umbria', [D.UMBRIA]],
    ]);
    await tick(one.Tuscany, 'Florence', 2015);
    await tick(one.Umbria, 'Assisi', 2018);

    await deleteRegion({ params: { regionId: one.Tuscany }, query: { moveChildrenToParent: 'false' }, caller: admin });
    expect(await ticks()).toEqual(['Tuscany and Umbria | asked | Florence | 2015', 'Umbria | as it was | Assisi | 2018']);
    // The second delete leaves a leaf, which counts both again.
    await deleteRegion({ params: { regionId: one.Umbria }, query: { moveChildrenToParent: 'false' }, caller: admin });

    expect(await ticks()).toEqual(['Tuscany and Umbria | as it was | Florence\n\nAssisi | 2015,2018']);
  });

  it('keeps a tick where its region\'s boundary is redrawn: it stays on the region', async () => {
    const one = await view(ONE, [['Tuscany', null, [D.FIRENZE, D.SIENA, D.GROSSETO]]]);
    await tick(one.Tuscany, 'Siena cathedral', 2015);

    await removeDivisionsFromRegion({ params: { regionId: one.Tuscany }, body: { divisionIds: [D.GROSSETO] } });

    expect(await ticks()).toEqual(['Tuscany | as it was | Siena cathedral | 2015']);
  });

  it('refuses the delete of a ticked root no region would be left to hold, having changed nothing', async () => {
    const one = await view(ONE, [['Oceania', null, [D.AUSTRALIA, D.NEW_ZEALAND, D.FIJI]]]);
    await tick(one.Oceania);

    await expect(deleteRegion({ params: { regionId: one.Oceania }, query: { moveChildrenToParent: 'false' }, caller: admin }))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('Oceania') });

    expect(await ticks()).toEqual(['Oceania | as it was']);
    expect((await pool.query('SELECT 1 FROM region_changes WHERE world_view_id = $1', [ONE])).rowCount).toBe(0);
  });

  it('deletes the same root unticked', async () => {
    const one = await view(ONE, [['Oceania', null, [D.AUSTRALIA, D.NEW_ZEALAND, D.FIJI]]]);

    await deleteRegion({ params: { regionId: one.Oceania }, query: { moveChildrenToParent: 'false' }, caller: admin });

    expect((await pool.query('SELECT 1 FROM regions WHERE id = $1', [one.Oceania])).rowCount).toBe(0);
  });

  it('keeps the key as the last refusal: a plain delete of a ticked region fails', async () => {
    const one = await view(ONE, [['Fiji', null, [D.FIJI]]]);
    await tick(one.Fiji);

    await expect(pool.query('DELETE FROM regions WHERE id = $1', [one.Fiji]))
      .rejects.toMatchObject({ code: '23503', constraint: 'user_visits_region_id_fkey' });
  });
});

describe('a world view deleted', () => {
  it('moves its ticks to another view: the Great Belt shores to Denmark, asked; Greater London to London, counted (traveller-059, -060)', async () => {
    const one = await view(ONE, [
      ['Denmark', null, []], ['Sjælland', 'Denmark', [D.SJAELLAND]], ['Fyn', 'Denmark', [D.FYN]],
      ['Jylland', 'Denmark', [D.JYLLAND]], ['United Kingdom', null, []], ['London', 'United Kingdom', [D.LONDON]],
    ]);
    const two = await view(TWO, [['Great Belt shores', null, [D.SJAELLAND, D.FYN]], ['Greater London', null, [D.LONDON]]]);
    await tick(one.London, 'Camden Market');
    await tick(two['Great Belt shores']);
    await tick(two['Greater London'], 'the British Museum', 2022);

    expect(await getDeleteImpact({ params: { worldViewId: TWO } }))
      .toMatchObject({ userVisitCount: 2, visitsWithNowhereToGo: [] });
    await deleteWorldView({ params: { worldViewId: TWO } });

    expect(await ticks()).toEqual(['Denmark | asked', 'London | as it was | Camden Market\n\nthe British Museum | 2022']);
    const [moved] = await getMovedRegionVisits({ caller: traveller() });
    expect(moved).toMatchObject({ formerRegionName: 'Great Belt shores', change: null, worldViewId: ONE });
    expect(moved.offers.map((offer) => offer.name)).toEqual(['Fyn', 'Sjælland']);
  });

  it('moves a tick no view holds as one region to the one of least ground, and the traveller answers it', async () => {
    await view(ONE, [['Italy', null, [D.ITALY]]]);
    const two = await view(TWO, [
      ['Central Italy', null, []], ['Metropolitan Florence', 'Central Italy', [D.FIRENZE]],
      ['Siena', 'Central Italy', [D.SIENA]], ['Maremma', 'Central Italy', [D.GROSSETO]],
      ['Umbria', 'Central Italy', [D.UMBRIA]],
    ]);
    const three = await view(THREE, [['Tuscany', null, [D.FIRENZE, D.SIENA, D.GROSSETO]]]);
    await tick(three.Tuscany, 'Val d\'Orcia', 2015);

    await deleteWorldView({ params: { worldViewId: THREE } });

    // Italy, a leaf of its view, holds more ground than Central Italy, which asks.
    expect(await ticks()).toEqual(['Central Italy | asked | Val d\'Orcia | 2015']);
    const [moved] = await getMovedRegionVisits({ caller: traveller() });
    expect(moved.offers.map((offer) => offer.name)).toEqual(['Maremma', 'Metropolitan Florence', 'Siena']);

    // A region it was not offered is refused, and nothing is written.
    await expect(answerMovedRegionVisit({
      params: { regionId: two['Central Italy'] }, body: { regionIds: [two.Siena, two.Umbria] }, caller: traveller(),
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(await ticks()).toEqual(['Central Italy | asked | Val d\'Orcia | 2015']);

    expect(await answerMovedRegionVisit({
      params: { regionId: two['Central Italy'] }, body: { regionIds: [two.Siena, two.Maremma] }, caller: traveller(),
    })).toEqual({ ticked: 2 });
    expect(await ticks()).toEqual([
      'Central Italy | as it was | Val d\'Orcia | 2015',
      'Maremma | as it was | Val d\'Orcia | 2015',
      'Siena | as it was | Val d\'Orcia | 2015',
    ]);
    expect(await getMovedRegionVisits({ caller: traveller() })).toEqual([]);
  });

  it('leaves another traveller\'s moved tick unanswerable by this one', async () => {
    const two = await view(TWO, [
      ['Denmark', null, []], ['Sjælland', 'Denmark', [D.SJAELLAND]], ['Fyn', 'Denmark', [D.FYN]],
      ['Jylland', 'Denmark', [D.JYLLAND]],
    ]);
    const three = await view(THREE, [['Great Belt shores', null, [D.SJAELLAND, D.FYN]]]);
    await tick(three['Great Belt shores']);
    await deleteWorldView({ params: { worldViewId: THREE } });

    await expect(answerMovedRegionVisit({
      params: { regionId: two.Denmark }, body: { regionIds: [two.Fyn] }, caller: admin,
    })).rejects.toMatchObject({ statusCode: 404 });
    expect(await getMovedRegionVisits({ caller: admin })).toEqual([]);
    expect(await ticks()).toEqual(['Denmark | asked']);
  });

  it('is answered by ticking a region the moved tick was offered', async () => {
    const two = await view(TWO, [
      ['Denmark', null, []], ['Sjælland', 'Denmark', [D.SJAELLAND]], ['Fyn', 'Denmark', [D.FYN]],
      ['Jylland', 'Denmark', [D.JYLLAND]],
    ]);
    const three = await view(THREE, [['Great Belt shores', null, [D.SJAELLAND, D.FYN]]]);
    await tick(three['Great Belt shores']);
    await deleteWorldView({ params: { worldViewId: THREE } });

    await tick(two.Fyn);

    expect(await ticks()).toEqual(['Denmark | as it was', 'Fyn | as it was']);
  });

  it('moves Wikivoyage\'s Oceania to the Administrative Oceania, asking between the regions on its ground', async () => {
    const one = await view(ONE, [
      ['Oceania', null, []], ['Australia', 'Oceania', [D.AUSTRALIA]], ['New Zealand', 'Oceania', [D.NEW_ZEALAND]],
      ['Fiji', 'Oceania', [D.FIJI]],
    ]);
    const two = await view(TWO, [['Oceania', null, [D.NEW_ZEALAND, D.FIJI]]]);
    await tick(two.Oceania, 'Milford Sound');

    await deleteWorldView({ params: { worldViewId: TWO } });

    const [moved] = await getMovedRegionVisits({ caller: traveller() });
    expect(moved).toMatchObject({ regionId: one.Oceania, formerRegionName: 'Oceania', notes: 'Milford Sound' });
    expect(moved.offers.map((offer) => offer.name)).toEqual(['Fiji', 'New Zealand']);
  });

  it('is refused while a tick has no other view\'s region to go to: Wikivoyage\'s Caucasus, across Europe and Asia', async () => {
    await view(ONE, [['Europe', null, [D.DAGESTAN]], ['Asia', null, [D.GEORGIA, D.ARMENIA]]]);
    const two = await view(TWO, [['Caucasus', null, [D.GEORGIA, D.ARMENIA, D.DAGESTAN]]]);
    await tick(two.Caucasus, 'Tbilisi');

    expect(await getDeleteImpact({ params: { worldViewId: TWO } }))
      .toMatchObject({ userVisitCount: 1, visitsWithNowhereToGo: ['Caucasus'] });
    await expect(deleteWorldView({ params: { worldViewId: TWO } }))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('Caucasus') });

    expect(await ticks()).toEqual(['Caucasus | as it was | Tbilisi']);
    expect((await pool.query('SELECT 1 FROM world_views WHERE id = $1', [TWO])).rowCount).toBe(1);
  });

  it('keeps a hidden view out of the places a tick may go', async () => {
    await view(ONE, [['Asia', null, [D.GEORGIA, D.ARMENIA, D.DAGESTAN]]]);
    await pool.query('UPDATE world_views SET is_public = false WHERE id = $1', [ONE]);
    const two = await view(TWO, [['Caucasus', null, [D.GEORGIA, D.ARMENIA, D.DAGESTAN]]]);
    await tick(two.Caucasus);

    await expect(deleteWorldView({ params: { worldViewId: TWO } })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('goes through once nobody holds a tick on a region of it', async () => {
    await view(ONE, [['Europe', null, [D.DAGESTAN]], ['Asia', null, [D.GEORGIA, D.ARMENIA]]]);
    await view(TWO, [['Caucasus', null, [D.GEORGIA, D.ARMENIA, D.DAGESTAN]]]);

    await deleteWorldView({ params: { worldViewId: TWO } });

    expect((await pool.query('SELECT 1 FROM world_views WHERE id = $1', [TWO])).rowCount).toBe(0);
  });
});
