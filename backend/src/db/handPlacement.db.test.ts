import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import {
  deleteRegions, inRegionTransaction, lockRegion, retireRegions, saveDrawnOutline, setRegionParent, shareViewTrees,
  type RegionTx,
} from './regionWriter.js';
import { assignExperienceToRegion } from '../controllers/experience/curationRegionController.js';
import { answerHandPlacement, queryHandPlacements } from '../controllers/experience/handPlacements.js';
import { flattenSubregion } from '../controllers/worldView/regionMemberOperations.js';
import { deleteRegion, updateRegion } from '../controllers/worldView/regionCrud.js';
import { dismissChildren, mergeChildIntoParent, removeRegionFromImport } from '../controllers/admin/wvImportTreeOpsController.js';
import { smartFlatten } from '../controllers/admin/wvImportFlattenController.js';
import { undoLastOperation } from '../controllers/admin/wvImportHierarchyController.js';

/**
 * A placement made by a person moves with its region (#2652, ADR-0219
 * decisions 4, 6 and 7), against PostgreSQL: which region of another view
 * holds a region's bricks (`covering_region()`), what a hand placement lists
 * in every other view (basis named), and what each region edit does to the
 * manual row on a region it deletes.
 *
 * Two views of the same divisions, as the Administrative and the Wikivoyage
 * views are. The divisions: Africa over Senegal, The Gambia and Mali, Mali over
 * Bamako and the rest of Mali; Italy over Toscana, Toscana over the provinces
 * Firenze and Siena. The Administrative view (8200) holds Africa > Senegal,
 * The Gambia, Mali, and Italy > Toscana, each region the division of its name.
 * The Wikivoyage view (8210) holds Africa > West Africa > Senegambia (The
 * Gambia's division) > Senegal (Senegal's) > Casamance (nothing yet); Africa >
 * Mali > Mali's regions (the rest of Mali, Bamako left out, as the import
 * left it); Italy > Tuscany (Firenze and Siena) > Chianti (drawn by hand, no
 * division). Dev holds no manual row, so this is where the rule is checked.
 * Everything is deleted before and after; the dependants cascade.
 */

const ADMIN = 8200;
const VOYAGE = 8210;
const D = {
  AFRICA: 99820, SENEGAL: 99821, GAMBIA: 99822, MALI: 99823, BAMAKO: 99824, MALI_REST: 99825,
  ITALY: 99826, TOSCANA: 99827, FIRENZE: 99828, SIENA: 99829,
};
const A = { AFRICA: 8201, SENEGAL: 8202, GAMBIA: 8203, MALI: 8204, ITALY: 8205, TOSCANA: 8206 };
const V = {
  AFRICA: 8211, WEST: 8212, SENEGAMBIA: 8213, SENEGAL: 8214, CASAMANCE: 8215, MALI: 8216, MALI_REGIONS: 8217,
  ITALY: 8218, TUSCANY: 8219, CHIANTI: 8220,
};
const THIEBOUDIENNE = 8230;
const KORA = 8231;
const CHIANTI_WINE = 8232;
const PLACES = [THIEBOUDIENNE, KORA, CHIANTI_WINE];
const CURATOR = '00000000-0000-4000-8000-000000008200';
const REGIONAL = '00000000-0000-4000-8000-000000008201';
let caller: Express.User;

const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[REGIONAL, CURATOR]]);
}

async function regions(view: number, rows: Array<[number, string, number | null, number[]]>): Promise<void> {
  for (const [id, name, parent, members] of rows) {
    await pool.query(
      'INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, $4, false)',
      [id, view, name, parent],
    );
    for (const division of members) {
      await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [id, division]);
    }
  }
}

beforeEach(async () => {
  await clear();
  const user = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  );
  caller = { id: user.rows[0].id, role: 'admin' } as Express.User;
  // Bamako is 0.02 % of Mali, as the capital district is of the country.
  await pool.query(`
    INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
      (${D.AFRICA}, 'Africa', NULL, ${box(-20, 10, 10, 20)}),
      (${D.SENEGAL}, 'Senegal', ${D.AFRICA}, ${box(-20, 12, -15, 16)}),
      (${D.GAMBIA}, 'The Gambia', ${D.AFRICA}, ${box(-17, 13, -15, 13.5)}),
      (${D.MALI}, 'Mali', ${D.AFRICA}, ${box(-10, 10, 0, 20)}),
      (${D.BAMAKO}, 'Bamako', ${D.MALI}, ${box(-5, 15, -4.86, 15.14)}),
      (${D.MALI_REST}, 'Mali''s regions', ${D.MALI},
        ST_Multi(ST_Difference(ST_MakeEnvelope(-10, 10, 0, 20, 4326), ST_MakeEnvelope(-5, 15, -4.86, 15.14, 4326)))),
      (${D.ITALY}, 'Italy', NULL, ${box(10, 40, 15, 45)}),
      (${D.TOSCANA}, 'Toscana', ${D.ITALY}, ${box(10, 43, 12, 44)}),
      (${D.FIRENZE}, 'Firenze', ${D.TOSCANA}, ${box(10, 43.5, 12, 44)}),
      (${D.SIENA}, 'Siena', ${D.TOSCANA}, ${box(10, 43, 12, 43.5)})
  `);
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Administrative fixture', false), ($2, 'Wikivoyage fixture', false)`,
    [ADMIN, VOYAGE],
  );
  await regions(ADMIN, [
    [A.AFRICA, 'Africa', null, []], [A.SENEGAL, 'Senegal', A.AFRICA, [D.SENEGAL]],
    [A.GAMBIA, 'The Gambia', A.AFRICA, [D.GAMBIA]], [A.MALI, 'Mali', A.AFRICA, [D.MALI]],
    [A.ITALY, 'Italy', null, []], [A.TOSCANA, 'Toscana', A.ITALY, [D.TOSCANA]],
  ]);
  await regions(VOYAGE, [
    [V.AFRICA, 'Africa', null, []], [V.WEST, 'West Africa', V.AFRICA, []],
    [V.SENEGAMBIA, 'Senegambia', V.WEST, [D.GAMBIA]], [V.SENEGAL, 'Senegal', V.SENEGAMBIA, [D.SENEGAL]],
    [V.CASAMANCE, 'Casamance', V.SENEGAL, []],
    [V.MALI, 'Mali', V.AFRICA, []], [V.MALI_REGIONS, "Mali's regions", V.MALI, [D.MALI_REST]],
    [V.ITALY, 'Italy', null, []], [V.TUSCANY, 'Tuscany', V.ITALY, [D.FIRENZE, D.SIENA]],
    [V.CHIANTI, 'Chianti', V.TUSCANY, []],
  ]);
  await pool.query(`UPDATE regions SET geom = ${box(11, 43.3, 11.5, 43.7)}, is_custom_boundary = true WHERE id = $1`, [V.CHIANTI]);
  await pool.query(
    "INSERT INTO experiences (id, name) VALUES ($1, 'Thieboudienne'), ($2, 'A kora maker'), ($3, 'A Chianti cellar')",
    [THIEBOUDIENNE, KORA, CHIANTI_WINE],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** The cards an admin is shown: every asked row. */
const everyRow = { userId: 0, isAdmin: true };

const place = (id: number, regionId: number) => assignExperienceToRegion({
  params: { id }, body: { regionId, reasonCode: 'missing-from-rule' }, caller,
});

/** The World View Editor's move of a region under another parent. */
const reparent = (regionId: number, parentRegionId: number | null) => updateRegion({
  params: { regionId }, body: { parentRegionId }, caller,
});

/** How much of each brick of `region` the region `holder` holds: 1 where whole. */
async function shares(region: number, view: number, holder: number): Promise<number[]> {
  const result = await pool.query<{ share: number }>(`
    SELECT CASE WHEN s.whole THEN 1 ELSE s.km2 / s.brick_km2 END AS share
      FROM region_brick_shares(ARRAY[$1::int], $2) s WHERE s.holder = $3 ORDER BY s.brick`, [region, view, holder]);
  return result.rows.map((row) => Number(row.share));
}

const covering = async (region: number, view: number) => (await pool.query<{ region_id: number }>(
  'SELECT region_id FROM covering_region($1, $2) ORDER BY 1', [region, view],
)).rows.map((row) => row.region_id);

/** A place's rows in a view: region, whether by hand, and the row's question if any. */
async function rowsIn(placeId: number, view: number): Promise<Array<[number, string, string | null, number[] | null]>> {
  const result = await pool.query<{
    region_id: number; assignment_type: string; former_region_name: string | null; offered_region_ids: number[] | null;
  }>(`
    SELECT er.region_id, er.assignment_type, er.former_region_name, er.offered_region_ids
      FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.world_view_id = $2
     WHERE er.experience_id = $1 ORDER BY er.region_id`, [placeId, view]);
  return result.rows.map((row) => [row.region_id, row.assignment_type, row.former_region_name, row.offered_region_ids]);
}

const regionIds = async (placeId: number, view: number) => (await rowsIn(placeId, view)).map(([id]) => id);

const lastChange = async (regionName: string) => (await pool.query<{
  act: string; successor_region_id: number | null; division_ids: number[];
}>(
  'SELECT act, successor_region_id, division_ids FROM region_changes WHERE world_view_id = $1 AND region_name = $2 ORDER BY id DESC LIMIT 1',
  [VOYAGE, regionName],
)).rows[0];

describe('which region of another view holds a region (ADR-0219 decision 4)', () => {
  it('holds Tuscany each way, 1.0000, whether matched to the region or to its provinces', async () => {
    expect(await shares(V.TUSCANY, ADMIN, A.TOSCANA)).toEqual([1, 1]);
    const back = await shares(A.TOSCANA, VOYAGE, V.TUSCANY);
    expect(back).toHaveLength(1);
    expect(back[0]).toBeCloseTo(1, 4);
    expect(await covering(V.TUSCANY, ADMIN)).toEqual([A.TOSCANA]);
    expect(await covering(A.TOSCANA, VOYAGE)).toEqual([V.TUSCANY]);
  });

  it('holds Mali the import left Bamako out of, 0.9998, inside the allowance', async () => {
    const [share] = await shares(A.MALI, VOYAGE, V.MALI);
    expect(share).toBeGreaterThan(0.9997);
    expect(share).toBeLessThan(0.9999);
    expect(await covering(A.MALI, VOYAGE)).toEqual([V.MALI_REGIONS]);
    expect((await pool.query('SELECT regions_hold_same_bricks($1, $2) AS same', [A.MALI, V.MALI])).rows[0].same).toBe(true);
  });

  it('finds no covering region for a region drawn by hand, which holds no division', async () => {
    expect(await covering(V.CHIANTI, ADMIN)).toEqual([]);
  });

  it('measures the ground of cuts once: two that overlap, and a cut of a division held whole', async () => {
    const cut = (region: number, division: number, east: number, south = 43) => pool.query(
      `INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${box(10, south, east, 44)})`,
      [region, division],
    );
    // A coast cut from Toscana twice: three fifths of it, and inside a cut of seven tenths.
    await regions(VOYAGE, [[8221, 'Tuscan coast', V.ITALY, []], [8222, 'Its north', 8221, []]]);
    await cut(8221, D.TOSCANA, 11.2);
    await cut(8222, D.TOSCANA, 11.4);
    // Firenze whole, half of Toscana, with a cut of Firenze beside it.
    await regions(VOYAGE, [[8223, 'Florence and beyond', V.ITALY, [D.FIRENZE]], [8224, 'Its west', 8223, []]]);
    await cut(8224, D.FIRENZE, 11, 43.5);

    const [coast] = await shares(A.TOSCANA, VOYAGE, 8221);
    expect(coast).toBeCloseTo(0.7, 1);
    const [florence] = await shares(A.TOSCANA, VOYAGE, 8223);
    expect(florence).toBeCloseTo(0.5, 1);
    // Toscana's western half cut, and Firenze, its northern half, whole: three quarters, not all of it.
    await regions(VOYAGE, [[8225, 'West and north', V.ITALY, []], [8226, 'The west', 8225, []],
      [8227, 'Firenze', 8225, [D.FIRENZE]]]);
    await cut(8226, D.TOSCANA, 11);
    const [westAndNorth] = await shares(A.TOSCANA, VOYAGE, 8225);
    expect(westAndNorth).toBeCloseTo(0.75, 1);
  });

  it('holds a cut of Toscana that lies in Firenze by a Tuscany that holds Firenze whole', async () => {
    await regions(ADMIN, [[8207, 'Florence hills', A.ITALY, []]]);
    await pool.query(
      `INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${box(10.5, 43.6, 11.5, 43.9)})`,
      [8207, D.TOSCANA],
    );
    const [held] = await shares(8207, VOYAGE, V.TUSCANY);
    expect(held).toBeCloseTo(1, 4);
    expect(await covering(8207, VOYAGE)).toEqual([V.TUSCANY]);
  });
});

describe('a hand placement in every other view (basis named)', () => {
  it('lists Thieboudienne, placed in the Wikivoyage Senegal, in the Administrative Senegal and Africa', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAL, 'manual', null, null]);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);
  });

  it('lists a record placed in a hand-drawn Chianti in its own view only', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    expect(await rowsIn(CHIANTI_WINE, VOYAGE)).toContainEqual([V.CHIANTI, 'manual', null, null]);
    expect(await regionIds(CHIANTI_WINE, ADMIN)).toEqual([]);
  });

  it('refuses a placement on a region with no division and no outline, and writes nothing', async () => {
    await expect(place(THIEBOUDIENNE, V.CASAMANCE)).rejects.toMatchObject({
      statusCode: 409, message: 'Casamance holds no division and no outline yet. Choose a region that holds one.',
    });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([]);
  });
});

describe('a region edit moves the hand placement on the region it deletes (ADR-0219 decisions 6 and 7)', () => {
  it('moves a placement plainly when the region it goes into holds the same bricks: no question', async () => {
    await place(KORA, V.MALI_REGIONS);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.MALI }, caller });

    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([V.MALI, 'manual', null, null]);
    expect(await lastChange("Mali's regions")).toEqual({
      act: 'merged', successor_region_id: V.MALI, division_ids: [D.MALI_REST],
    });
    expect((await queryHandPlacements([KORA], everyRow)).rows).toEqual([]);
    expect(await regionIds(KORA, ADMIN)).toEqual([A.AFRICA, A.MALI]);
  });

  it('asks where Thieboudienne goes when Senegal is merged into Senegambia, and the Administrative view keeps it', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });

    // Casamance came up to Senegambia with the merge, and holds no ground to offer.
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', 'Senegal', [V.WEST, V.AFRICA]]);
    expect(await lastChange('Senegal')).toEqual({
      act: 'merged', successor_region_id: V.SENEGAMBIA, division_ids: [D.SENEGAL],
    });
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);

    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement).toMatchObject({
      regionId: V.SENEGAMBIA, regionName: 'Senegambia', worldViewName: 'Wikivoyage fixture', formerRegionName: 'Senegal',
      change: { act: 'merged' },
      formerHolds: { names: ['Senegal'], ids: [D.SENEGAL], total: 1 },
      nowHolds: { names: ['Senegal', 'The Gambia'], ids: [D.SENEGAL, D.GAMBIA], total: 2, added: [D.GAMBIA] },
      offers: [
        { id: V.WEST, name: 'West Africa', holds: { names: ['Senegambia'], ids: [V.SENEGAMBIA], total: 1 } },
        { id: V.AFRICA, name: 'Africa', holds: { names: ['Mali', 'West Africa'], ids: [V.MALI, V.WEST], total: 2 } },
      ],
      otherViews: [{ worldViewName: 'Administrative fixture', regionId: A.SENEGAL, regionName: 'Senegal' }],
    });

    // The curator puts it in West Africa: the question closes, and the
    // Administrative view lists it where West Africa's ground is, Africa.
    await answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'move', toRegionId: V.WEST }, caller,
    });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.WEST, 'manual', null, null]);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA]);
    expect((await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows).toEqual([]);
    // A move empties the change the question kept (#2832).
    const moved = await pool.query(
      'SELECT former_change_id FROM experience_regions WHERE experience_id = $1 AND region_id = $2', [THIEBOUDIENNE, V.WEST],
    );
    expect(moved.rows).toEqual([{ former_change_id: null }]);
  });

  it('keeps it in Senegambia, or leaves it out, as the curator answers, and refuses a region not offered', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });

    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'move', toRegionId: V.MALI }, caller,
    })).rejects.toMatchObject({ statusCode: 409 });

    await answerHandPlacement({ params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'keep' }, caller });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', null, null]);
    // Senegambia's ground is Senegal and The Gambia: the Administrative Africa holds both.
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA]);
    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'leave_out' }, caller,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses a move into a region the curator does not curate, and moves nothing', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const regional = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A regional curator', 'curator') RETURNING id`, [REGIONAL],
    );
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, region_id, assigned_by) VALUES ($1, 'region', $2, $3)`,
      [regional.rows[0].id, V.SENEGAMBIA, caller.id],
    );
    const senegambiaOnly = { id: regional.rows[0].id, role: 'curator' } as Express.User;

    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'move', toRegionId: V.WEST }, caller: senegambiaOnly,
    })).rejects.toMatchObject({ statusCode: 403 });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', 'Senegal', expect.anything()]);
  });

  it('asks again after a flatten that hands Senegal to a Senegambia holding more', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await flattenSubregion({ params: { parentRegionId: V.SENEGAMBIA, subregionId: V.SENEGAL }, caller });

    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', 'Senegal', [V.WEST, V.AFRICA]]);
    expect((await lastChange('Senegal'))?.act).toBe('flattened');
    expect((await lastChange('Casamance'))?.successor_region_id).toBe(V.SENEGAMBIA);
  });

  it('leaves a record out of the view when the curator says so', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await flattenSubregion({ params: { parentRegionId: V.SENEGAMBIA, subregionId: V.SENEGAL }, caller });
    await answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'leave_out' }, caller,
    });
    expect((await rowsIn(THIEBOUDIENNE, VOYAGE)).filter(([, type]) => type === 'manual')).toEqual([]);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([]);
  });

  it('asks about a placement in a hand-drawn region when an admin redraws it, keeping the region', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    await inRegionTransaction((tx) => saveDrawnOutline(tx, V.CHIANTI, {
      geometryJson: JSON.stringify({ type: 'Polygon', coordinates: [[[11, 43.3], [11.6, 43.3], [11.6, 43.8], [11, 43.8], [11, 43.3]]] }),
      isCustomBoundary: true,
    }));

    expect(await rowsIn(CHIANTI_WINE, VOYAGE)).toContainEqual([V.CHIANTI, 'manual', 'Chianti', [V.TUSCANY, V.ITALY]]);
    const [card] = (await queryHandPlacements([CHIANTI_WINE], everyRow)).rows;
    expect(card.hand_placement).toMatchObject({ regionName: 'Chianti', change: null, formerHolds: { total: 0 } });
  });

  it('asks about a placement in a hand-drawn region the admin deletes, moving it to the region above', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    await deleteRegion({ params: { regionId: V.CHIANTI }, query: { moveChildrenToParent: 'true' }, caller });

    expect(await rowsIn(CHIANTI_WINE, VOYAGE)).toContainEqual([V.TUSCANY, 'manual', 'Chianti', [V.ITALY]]);
    expect(await lastChange('Chianti')).toEqual({ act: 'deleted', successor_region_id: V.TUSCANY, division_ids: [] });
  });

  it('keeps the question when the asked region is then merged plainly, and never offers the region it is in', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // Senegambia is West Africa's one child: the land and the bricks are the same.
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.WEST }, caller });

    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.WEST, 'manual', 'Senegal', [V.AFRICA]]);
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement).toMatchObject({ regionName: 'West Africa', formerHolds: { names: ['Senegal'] } });
    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.WEST, answer: 'move', toRegionId: V.WEST }, caller,
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.WEST, 'manual', 'Senegal', [V.AFRICA]]);
  });

  it('lists a record placed in another view again when a region it was listed in is deleted', async () => {
    await place(THIEBOUDIENNE, A.SENEGAL);
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.WEST, V.SENEGAMBIA, V.SENEGAL]);
    // Senegal goes with its land and Casamance: no region of Wikivoyage holds
    // the Administrative Senegal now, and the regions above stop listing it.
    await deleteRegion({ params: { regionId: V.SENEGAL }, query: { moveChildrenToParent: 'false' }, caller });

    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([]);
    expect(await rowsIn(THIEBOUDIENNE, ADMIN)).toContainEqual([A.SENEGAL, 'manual', null, null]);
  });

  it('lists a record placed in another view again when a region it is listed in moves under another parent', async () => {
    await place(THIEBOUDIENNE, A.SENEGAL);
    await reparent(V.SENEGAMBIA, V.AFRICA);
    // West Africa holds nothing of Senegal now.
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('lists a record placed by hand in a region again when a region under it moves away', async () => {
    await place(THIEBOUDIENNE, V.WEST);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA]);
    await reparent(V.SENEGAMBIA, V.AFRICA);
    // West Africa holds no division now: no region of the Administrative view covers it.
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([]);
  });

  it('shows a curator only the rows they may answer', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const regional = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A regional curator', 'curator') RETURNING id`, [REGIONAL],
    );
    const assign = (region: number) => pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, region_id, assigned_by) VALUES ($1, 'region', $2, $3)`,
      [regional.rows[0].id, region, caller.id],
    );
    const shown = async (view: number, isPublic = true) => pool.query(
      'UPDATE world_views SET is_public = $2 WHERE id = $1', [view, isPublic],
    );
    const curator = { userId: regional.rows[0].id, isAdmin: false };
    const asCurator = { id: regional.rows[0].id, role: 'curator' } as Express.User;
    const keep = () => answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'keep' }, caller: asCurator,
    });
    // Both views public: a curator of another view's Senegal is not asked, by scope alone.
    await assign(A.SENEGAL);
    await shown(ADMIN);
    await shown(VOYAGE);
    expect((await queryHandPlacements([THIEBOUDIENNE], curator)).rows).toEqual([]);
    await expect(keep()).rejects.toMatchObject({ statusCode: 403 });
    // In scope, in a world view only an admin sees: asked about to no curator, and answered by none.
    await assign(V.WEST);
    await shown(VOYAGE, false);
    expect((await queryHandPlacements([THIEBOUDIENNE], curator)).rows).toEqual([]);
    await expect(keep()).rejects.toMatchObject({ statusCode: 403 });
    // And another view only an admin sees is named to none.
    await shown(ADMIN, false);
    await shown(VOYAGE);
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], curator)).rows;
    expect(card.hand_placement.otherViews).toEqual([]);
    await shown(ADMIN);
    const [named] = (await queryHandPlacements([THIEBOUDIENNE], curator)).rows;
    expect(named.hand_placement.otherViews).toEqual([
      { worldViewName: 'Administrative fixture', regionId: A.SENEGAL, regionName: 'Senegal' },
    ]);
    await keep();
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', null, null]);
  });

  it('keeps it only in a region that still holds ground, and clears a refusal of the region it is put in', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    await pool.query(
      `INSERT INTO experience_rejections (experience_id, region_id, rejected_by, reason) VALUES ($1, $2, $3, 'not here')`,
      [THIEBOUDIENNE, V.AFRICA, caller.id],
    );
    // Senegambia's divisions go, and West Africa's with them: Africa still holds Mali.
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [V.SENEGAMBIA]);

    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'keep' }, caller,
    })).rejects.toMatchObject({ statusCode: 409 });
    await answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'move', toRegionId: V.AFRICA }, caller,
    });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.AFRICA, 'manual', null, null]);
    expect((await pool.query('SELECT 1 FROM experience_rejections WHERE experience_id = $1', [THIEBOUDIENNE])).rowCount).toBe(0);
  });

  it('refuses to delete a root a record is placed in by hand, and changes nothing', async () => {
    await place(THIEBOUDIENNE, V.AFRICA);
    await expect(deleteRegion({ params: { regionId: V.AFRICA }, query: { moveChildrenToParent: 'false' }, caller }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.AFRICA, 'manual', null, null]);
    expect((await pool.query('SELECT 1 FROM regions WHERE id = $1', [V.WEST])).rowCount).toBe(1);
  });

  it("lists a record placed in another view again once the editor has moved a region's namesake division with it", async () => {
    await place(KORA, A.GAMBIA);
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.AFRICA, V.WEST, V.SENEGAMBIA]);
    // An empty The Gambia under Senegambia, as "Also create as subregion" leaves
    // one: moved under Mali, it takes The Gambia's division from Senegambia.
    await regions(VOYAGE, [[8228, 'The Gambia', V.SENEGAMBIA, []]]);
    await reparent(8228, V.MALI);
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.AFRICA, V.MALI]);
  });

  it('lists a record placed in another view in a region that comes to hold all of its ground', async () => {
    await place(KORA, A.AFRICA);
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.AFRICA]);
    await reparent(V.MALI, null);
    // No region of Wikivoyage holds both Senegal and Mali now.
    expect(await regionIds(KORA, VOYAGE)).toEqual([]);
    await reparent(V.MALI, V.AFRICA);
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.AFRICA]);
  });

  it('stops listing a record placed in another view in a region above one that goes with its land', async () => {
    await place(KORA, A.AFRICA);
    await deleteRegion({ params: { regionId: V.MALI }, query: { moveChildrenToParent: 'false' }, caller });
    expect(await regionIds(KORA, VOYAGE)).toEqual([]);
  });

  it('lists a record placed by hand in a region again when a region under it goes with its land', async () => {
    await place(THIEBOUDIENNE, V.WEST);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA]);
    await deleteRegion({ params: { regionId: V.SENEGAMBIA }, query: { moveChildrenToParent: 'false' }, caller });
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([]);
  });

  it("moves a placement plainly when an import's leaf is removed and its divisions go to its parent", async () => {
    await place(KORA, V.MALI_REGIONS);
    await removeRegionFromImport({
      params: { worldViewId: VOYAGE }, body: { regionId: V.MALI_REGIONS, reparentChildren: false, reparentDivisions: true }, caller,
    });
    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([V.MALI, 'manual', null, null]);
  });

  it('asks, rather than moving it plainly, into a region a curator refused the record in, and Keep clears the refusal', async () => {
    await place(KORA, V.MALI_REGIONS);
    await pool.query(
      `INSERT INTO experience_rejections (experience_id, region_id, rejected_by, reason) VALUES ($1, $2, $3, 'not here')`,
      [KORA, V.MALI, caller.id],
    );
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.MALI }, caller });
    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([V.MALI, 'manual', "Mali's regions", [V.AFRICA]]);

    const asked = await pool.query(
      'SELECT former_change_id FROM experience_regions WHERE experience_id = $1 AND region_id = $2', [KORA, V.MALI],
    );
    expect(asked.rows[0].former_change_id).not.toBeNull();
    await answerHandPlacement({ params: { id: KORA }, body: { regionId: V.MALI, answer: 'keep' }, caller });
    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([V.MALI, 'manual', null, null]);
    expect((await pool.query('SELECT 1 FROM experience_rejections WHERE experience_id = $1', [KORA])).rowCount).toBe(0);
    // Keep empties the change the question kept (#2832).
    const kept = await pool.query(
      'SELECT former_change_id FROM experience_regions WHERE experience_id = $1 AND region_id = $2', [KORA, V.MALI],
    );
    expect(kept.rows).toEqual([{ former_change_id: null }]);
  });

  it('says where its own ground keeps a record left out, and not where a curator refused it', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await place(KORA, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // Both records' kind records stand in Senegambia, which lists them to readers there.
    for (const id of [THIEBOUDIENNE, KORA]) {
      await pool.query(
        `INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'record')`, [id, V.SENEGAMBIA],
      );
    }
    await pool.query(
      `INSERT INTO experience_rejections (experience_id, region_id, rejected_by, reason) VALUES ($1, $2, $3, 'not here')`,
      [KORA, V.SENEGAMBIA, caller.id],
    );
    const leaveOut = (id: number) => answerHandPlacement({
      params: { id }, body: { regionId: V.SENEGAMBIA, answer: 'leave_out' }, caller,
    });
    expect(await leaveOut(THIEBOUDIENNE)).toEqual({ experienceId: THIEBOUDIENNE, regionId: V.SENEGAMBIA });
    expect(await leaveOut(KORA)).toEqual({ experienceId: KORA, regionId: null });
  });
});

describe('what a region edit reads again around a hand placement (#2652, review round 5)', () => {
  it('ends the walk over the bricks when a parent link loops', async () => {
    await pool.query('UPDATE regions SET parent_region_id = $1 WHERE id = $2', [V.CHIANTI, V.ITALY]);
    const client = await pool.connect();
    try {
      await client.query("SET statement_timeout = '10s'");
      const bricks = await client.query<{ division_id: number }>(
        'SELECT DISTINCT division_id FROM region_bricks(ARRAY[$1::int]) ORDER BY 1', [V.ITALY],
      );
      expect(bricks.rows.map((row) => row.division_id)).toEqual([D.FIRENZE, D.SIENA]);
    } finally {
      await client.query('RESET statement_timeout');
      client.release();
    }
  });

  it('lists a record placed by hand in a region above both parents again when a cut moves up whole with its namesake', async () => {
    // Tuscany holds Siena and the northern half of Firenze; so does an
    // Administrative region under Toscana, which covers Italy's ground.
    const north = 'ST_Multi(ST_MakeEnvelope(10, 43.75, 12, 44, 4326))';
    await pool.query(`UPDATE region_members SET custom_geom = ${north} WHERE region_id = $1 AND division_id = $2`, [V.TUSCANY, D.FIRENZE]);
    await regions(ADMIN, [[8242, 'Tuscany north', A.TOSCANA, [D.SIENA]]]);
    await pool.query(`INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${north})`, [8242, D.FIRENZE]);
    await regions(VOYAGE, [[8240, 'Central Italy', V.ITALY, []], [8241, 'Firenze', V.TUSCANY, []]]);
    await place(KORA, V.ITALY);
    expect(await regionIds(KORA, ADMIN)).toEqual([A.ITALY, A.TOSCANA, 8242]);
    // The empty Firenze moves under Central Italy and takes Firenze with it,
    // whole: Italy holds all of Firenze now, which Tuscany north does not.
    await reparent(8241, 8240);
    expect(await regionIds(KORA, ADMIN)).toEqual([A.ITALY, A.TOSCANA]);
  });

  it('lists a record placed in another view again when a flatten gives the region kept a division none going held', async () => {
    await pool.query('DELETE FROM region_members WHERE region_id = $1 AND division_id = $2', [V.TUSCANY, D.SIENA]);
    await place(KORA, A.TOSCANA);
    expect(await regionIds(KORA, VOYAGE)).toEqual([]);
    // The import's flatten matches Siena to Chianti, which held none, and gives it to Tuscany.
    await inRegionTransaction(async (tx) => {
      await tx.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [V.TUSCANY, D.SIENA]);
      const retiring = await retireRegions(tx, [V.CHIANTI], {
        act: 'flattened', landHanded: true, gainedDivisions: [D.SIENA], decidedBy: caller.id,
      });
      await deleteRegions(tx, retiring);
    });
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.ITALY, V.TUSCANY]);
  });

  it('moves a record placed in two regions a flatten deletes plainly, whichever is read first', async () => {
    // Dakar, read before Senegambia by its id (`retireRegions` reads them in
    // that order), holds Senegal alone; Senegambia holds what West Africa
    // holds. Moved in the order read, Dakar's row would be asked about.
    await regions(VOYAGE, [[8209, 'Dakar', V.SENEGAMBIA, [D.SENEGAL]]]);
    await place(THIEBOUDIENNE, 8209);
    await place(THIEBOUDIENNE, V.SENEGAMBIA);
    await flattenSubregion({ params: { parentRegionId: V.WEST, subregionId: V.SENEGAMBIA }, caller });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.WEST, 'manual', null, null]);
    expect((await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows).toEqual([]);
  });

  it('offers no region that held ground only through the region deleted', async () => {
    await regions(VOYAGE, [[8243, 'Sahel', null, []], [8244, 'Mali north', 8243, []], [8245, 'Timbuktu', 8244, [D.BAMAKO]]]);
    await place(KORA, 8245);
    await deleteRegion({ params: { regionId: 8245 }, query: { moveChildrenToParent: 'false' }, caller });
    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([8244, 'manual', 'Timbuktu', []]);
  });

  it("moves a placement plainly when an import's region that holds nothing of its own is removed and its children move up", async () => {
    await regions(VOYAGE, [[8246, 'Central Italy', V.ITALY, []]]);
    await pool.query('UPDATE regions SET parent_region_id = $1 WHERE id = $2', [8246, V.TUSCANY]);
    await place(KORA, 8246);
    await removeRegionFromImport({
      params: { worldViewId: VOYAGE }, body: { regionId: 8246, reparentChildren: true, reparentDivisions: false }, caller,
    });
    expect(await rowsIn(KORA, VOYAGE)).toContainEqual([V.ITALY, 'manual', null, null]);
  });

  it('names no region of another view a curator removed the record from', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // As "Remove from region" does: the row goes, and no refusal is written.
    await pool.query('DELETE FROM experience_regions WHERE experience_id = $1 AND region_id = $2', [THIEBOUDIENNE, A.SENEGAL]);
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement.otherViews).toEqual([
      { worldViewName: 'Administrative fixture', regionId: A.AFRICA, regionName: 'Africa' },
    ]);
  });

  it('names no region of another view the record was refused in', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await pool.query(
      `INSERT INTO experience_rejections (experience_id, region_id, rejected_by, reason) VALUES ($1, $2, $3, 'not here')`,
      [THIEBOUDIENNE, A.SENEGAL, caller.id],
    );
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement.otherViews).toEqual([
      { worldViewName: 'Administrative fixture', regionId: A.AFRICA, regionName: 'Africa' },
    ]);
  });

  it("says where a whole left out is still found by its leaves' ground", async () => {
    await place(KORA, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // The kora maker is a whole whose one leaf, shown to readers, stands in Senegambia.
    await pool.query('INSERT INTO whole_leaves (whole_id, leaf_id, offered) VALUES ($1, $2, true)', [KORA, THIEBOUDIENNE]);
    await pool.query(
      `INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'point')`, [THIEBOUDIENNE, V.SENEGAMBIA],
    );
    expect(await answerHandPlacement({
      params: { id: KORA }, body: { regionId: V.SENEGAMBIA, answer: 'leave_out' }, caller,
    })).toEqual({ experienceId: KORA, regionId: V.SENEGAMBIA });
  });
});

describe('what the question shows and who may answer it (#2652, review round 8)', () => {
  /** The cards a curator of `region` alone is shown, in both views made public. */
  async function curatorOf(region: number): Promise<{ userId: number; isAdmin: boolean }> {
    const user = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A regional curator', 'curator') RETURNING id`, [REGIONAL],
    );
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, region_id, assigned_by) VALUES ($1, 'region', $2, $3)`,
      [user.rows[0].id, region, caller.id],
    );
    await pool.query('UPDATE world_views SET is_public = true WHERE id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
    return { userId: user.rows[0].id, isAdmin: false };
  }

  it("names no region of the card's own view among the other views", async () => {
    // Placed in both views: the Administrative placement lists it in Senegambia too.
    await place(THIEBOUDIENNE, A.SENEGAL);
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement.otherViews).toEqual([
      { worldViewName: 'Administrative fixture', regionId: A.SENEGAL, regionName: 'Senegal' },
    ]);
  });

  it('offers a curator only the regions they may put it in', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // A curator of West Africa may not put it in Africa, and is not offered it.
    const [shown] = (await queryHandPlacements([THIEBOUDIENNE], await curatorOf(V.WEST))).rows;
    expect(shown.hand_placement.offers.map((offer: { id: number }) => offer.id)).toEqual([V.WEST]);
    const [all] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(all.hand_placement.offers.map((offer: { id: number }) => offer.id)).toEqual([V.WEST, V.AFRICA]);
  });

  it('offers no region that has lost its ground since the edit', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // Senegambia's divisions go, and West Africa's with them: Africa still holds Mali.
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [V.SENEGAMBIA]);
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement.offers.map((offer: { id: number }) => offer.id)).toEqual([V.AFRICA]);
  });

  it('offers no region whose outline the same delete clears, once it holds no division', async () => {
    // Sahel and Mali north are drawn from Timbuktu alone, their outlines computed.
    await regions(VOYAGE, [[8243, 'Sahel', null, []], [8244, 'Mali north', 8243, []], [8245, 'Timbuktu', 8244, [D.BAMAKO]]]);
    await pool.query(`UPDATE regions SET geom = ${box(-5, 15, -4.86, 15.14)} WHERE id = ANY($1::int[])`, [[8243, 8244]]);
    await place(KORA, 8245);
    await deleteRegion({ params: { regionId: 8245 }, query: { moveChildrenToParent: 'false' }, caller });
    const [card] = (await queryHandPlacements([KORA], everyRow)).rows;
    expect(card.hand_placement.offers).toEqual([]);
  });

  it('asks nothing about a place folded into another until the merge is undone', async () => {
    await place(KORA, V.SENEGAMBIA);
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    // As a merge leaves it where the survivor is placed by hand in Senegambia already: the asked row stays on the folded place.
    await pool.query('UPDATE experiences SET merged_into_id = $1 WHERE id = $2', [KORA, THIEBOUDIENNE]);
    expect((await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows).toEqual([]);
    await expect(answerHandPlacement({
      params: { id: THIEBOUDIENNE }, body: { regionId: V.SENEGAMBIA, answer: 'keep' }, caller,
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(await rowsIn(THIEBOUDIENNE, VOYAGE)).toContainEqual([V.SENEGAMBIA, 'manual', 'Senegal', [V.WEST, V.AFRICA]]);
    await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = $1', [THIEBOUDIENNE]);
    expect((await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows).toHaveLength(1);
  });

  it('refuses to delete a region stored as its own parent that a record is placed in, and ends', async () => {
    await place(KORA, V.MALI_REGIONS);
    await pool.query('UPDATE regions SET parent_region_id = id WHERE id = $1', [V.MALI_REGIONS]);
    await expect(inRegionTransaction(async (tx) => {
      await tx.query("SET LOCAL statement_timeout = '10s'");
      await retireRegions(tx, [V.MALI_REGIONS], { act: 'deleted', landHanded: true, decidedBy: caller.id });
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('dates the change after a placement committed while the edit began', async () => {
    await inRegionTransaction(async (tx) => {
      await tx.query('SELECT now()');
      // Placed on another connection after this edit's transaction began.
      await place(THIEBOUDIENNE, V.SENEGAL);
      const retiring = await retireRegions(tx, [V.SENEGAL], { act: 'deleted', landHanded: false, decidedBy: caller.id });
      await deleteRegions(tx, retiring);
    });
    const [card] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(card.hand_placement.change).toMatchObject({ act: 'deleted' });
  });

  it('reads the change that moved each placement, after the successor of one is deleted too (#2832)', async () => {
    // Two regions of one name under different parents, both deleted while neither placement is answered.
    await pool.query("UPDATE regions SET name = 'Upper Region' WHERE id = ANY($1::int[])", [[V.SENEGAL, V.MALI_REGIONS]]);
    await place(THIEBOUDIENNE, V.SENEGAL);
    await place(KORA, V.MALI_REGIONS);
    const remove = (id: number) => inRegionTransaction(async (tx) => {
      await deleteRegions(tx, await retireRegions(tx, [id], { act: 'deleted', landHanded: false, decidedBy: caller.id }));
    });
    await remove(V.SENEGAL);
    await remove(V.MALI_REGIONS);
    // The first one's successor goes too: its change's successor becomes NULL, and the row moves on.
    await remove(V.SENEGAMBIA);

    const [senegal] = (await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows;
    expect(senegal.hand_placement).toMatchObject({
      regionId: V.WEST, formerRegionName: 'Upper Region', change: { act: 'deleted' }, formerHolds: { ids: [D.SENEGAL] },
    });
    const [mali] = (await queryHandPlacements([KORA], everyRow)).rows;
    expect(mali.hand_placement).toMatchObject({ regionId: V.MALI, formerHolds: { ids: [D.MALI_REST] } });
  });

  it("lists a record placed in another view in a region a smart flatten gives a descendant's cut whole", async () => {
    // Central Italy's one child holds the northern half of Toscana; the import's flatten gives it all of Toscana.
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [V.TUSCANY]);
    await regions(VOYAGE, [[8250, 'Central Italy', V.ITALY, []], [8251, 'Toscana north', 8250, []]]);
    await pool.query(
      `INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${box(10, 43.5, 12, 44)})`, [8251, D.TOSCANA],
    );
    await place(KORA, A.TOSCANA);
    expect(await regionIds(KORA, VOYAGE)).toEqual([]);
    await smartFlatten({ params: { worldViewId: VOYAGE }, body: { regionId: 8250 }, caller });
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.ITALY, 8250]);
  });
});

/** Whether `work` settles within `ms`: a writer waiting for a lock does not. */
async function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  return Promise.race([work.then(() => true, () => true), new Promise<boolean>((done) => setTimeout(() => done(false), ms))]);
}

describe('a hand placement and a region edit of another view, at once (#2833)', () => {
  /** The editor's move of Senegambia from West Africa to Africa, locked and then moved with its relist, in `tx`. */
  async function moveSenegambia(tx: RegionTx): Promise<void> {
    await lockRegion(tx, V.SENEGAMBIA, 'id');
    await setRegionParent(tx, V.SENEGAMBIA, V.AFRICA);
  }

  it('lists a placement made while the edit is open by the tree the edit commits', async () => {
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await moveSenegambia(tx);
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        // The placement waits for the edit's tree.
        expect(await settlesWithin(placing, 300)).toBe(false);
      });
    } finally {
      // Settled whatever the edit did, so no write lands in a later spec.
      await placing.catch(() => undefined);
    }
    await placing;
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('lists again a placement committed while the edit waits to read the places', async () => {
    const placing = await pool.connect();
    let committed = false;
    let editing: Promise<unknown> = Promise.resolve();
    try {
      // A placement open on its own connection, as assignExperienceToRegion writes it.
      await placing.query('BEGIN');
      await shareViewTrees(placing);
      await placing.query(
        "INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, listing) VALUES ($1, $2, 'manual', $3, 'offered')",
        [THIEBOUDIENNE, A.SENEGAL, caller.id],
      );
      await placing.query('SELECT refresh_place_named_regions(ARRAY[$1::int])', [THIEBOUDIENNE]);
      editing = inRegionTransaction(moveSenegambia);
      // The edit waits for the placement before it locks the region and reads the places to list again.
      expect(await settlesWithin(editing, 300)).toBe(false);
      await placing.query('COMMIT');
      committed = true;
      await editing;
    } finally {
      // A failed expectation leaves the placement open, its keys held: roll it back so the edit and the next specs go on.
      if (!committed) {
        await placing.query('ROLLBACK');
        await editing.catch(() => undefined);
      }
      placing.release();
    }
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('orders a placement begun after the edit locked its region, with no deadlock', async () => {
    // The edit holds Senegambia before it moves it; the placement in the Administrative view writes rows
    // naming Senegambia, which wait for that lock, so the edit must not then wait for the placement.
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await lockRegion(tx, V.SENEGAMBIA, 'id');
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        expect(await settlesWithin(placing, 300)).toBe(false);
        await setRegionParent(tx, V.SENEGAMBIA, V.AFRICA);
      });
    } finally {
      await placing.catch(() => undefined);
    }
    await placing;
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('lists a placement made while a branch goes with its land by the tree the delete commits', async () => {
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await deleteRegions(tx, await retireRegions(tx, [V.SENEGAL, V.CASAMANCE], {
          act: 'deleted', landHanded: false, decidedBy: caller.id,
        }));
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        expect(await settlesWithin(placing, 300)).toBe(false);
      });
    } finally {
      await placing.catch(() => undefined);
    }
    await placing;
    // No Wikivoyage region holds the Administrative Senegal any more.
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([]);
  });
});

describe("an import's undo lists a hand-placed record again where the regions back put it (#2836)", () => {
  /** Where the admin panel's full placement lists the record in the Wikivoyage view, the regions as they stand. */
  async function afterFullPlacement(id: number): Promise<number[]> {
    await pool.query('SELECT refresh_place_named_regions(NULL)');
    return regionIds(id, VOYAGE);
  }

  it('lists a record placed in the Administrative Toscana as before a smart flatten undone', async () => {
    // Central Italy's one child holds the northern half of Toscana; the flatten gives it all of Toscana.
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [V.TUSCANY]);
    await regions(VOYAGE, [[8250, 'Central Italy', V.ITALY, []], [8251, 'Toscana north', 8250, []]]);
    await pool.query(
      `INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${box(10, 43.5, 12, 44)})`, [8251, D.TOSCANA],
    );
    await place(KORA, A.TOSCANA);
    await smartFlatten({ params: { worldViewId: VOYAGE }, body: { regionId: 8250 }, caller });
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.ITALY, 8250]);

    await undoLastOperation({ params: { worldViewId: VOYAGE } });
    expect(await regionIds(KORA, VOYAGE)).toEqual(await afterFullPlacement(KORA));
    expect(await regionIds(KORA, VOYAGE)).not.toEqual([V.ITALY, 8250]);
  });

  it('lists a record placed in the Administrative Senegal in the Wikivoyage Senegal again once its dismissal is undone', async () => {
    await place(THIEBOUDIENNE, A.SENEGAL);
    const before = await regionIds(THIEBOUDIENNE, VOYAGE);
    expect(before).toContain(V.SENEGAL);
    await dismissChildren({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).not.toContain(V.SENEGAL);

    await undoLastOperation({ params: { worldViewId: VOYAGE } });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual(before);
    expect(await afterFullPlacement(THIEBOUDIENNE)).toEqual(before);
  });

  it('waits for a placement open in another view before it lists again, so the placement counts the regions back', async () => {
    await dismissChildren({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const placing = await pool.connect();
    let committed = false;
    let undoing: Promise<unknown> = Promise.resolve();
    try {
      // A placement in the Administrative Senegal, open on its own connection, as assignExperienceToRegion writes it.
      await placing.query('BEGIN');
      await shareViewTrees(placing);
      await placing.query(
        "INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, listing) VALUES ($1, $2, 'manual', $3, 'offered')",
        [THIEBOUDIENNE, A.SENEGAL, caller.id],
      );
      await placing.query('SELECT refresh_place_named_regions(ARRAY[$1::int])', [THIEBOUDIENNE]);
      undoing = undoLastOperation({ params: { worldViewId: VOYAGE } });
      // The undo holds its view's tree before anything else, so it waits for the placement.
      expect(await settlesWithin(undoing, 300)).toBe(false);
      await placing.query('COMMIT');
      committed = true;
      await undoing;
    } finally {
      if (!committed) await placing.query('ROLLBACK').then(() => undoing.catch(() => undefined));
      placing.release();
    }
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toContain(V.SENEGAL);
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual(await afterFullPlacement(THIEBOUDIENNE));
  });
});

