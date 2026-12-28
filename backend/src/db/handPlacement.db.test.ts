import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { deleteRegions, inRegionTransaction, retireRegions } from './regionWriter.js';
import { answerHandPlacement, queryHandPlacements } from '../controllers/experience/handPlacements.js';
import { flattenSubregion } from '../controllers/worldView/regionMemberOperations.js';
import { deleteRegion } from '../controllers/worldView/regionCrud.js';
import { mergeChildIntoParent, removeRegionFromImport } from '../controllers/admin/wvImportTreeOpsController.js';
import { smartFlatten } from '../controllers/admin/wvImportFlattenController.js';
import {
  ADMIN, VOYAGE, D, A, V, THIEBOUDIENNE, KORA, CHIANTI_WINE, REGIONAL, caller, box, clear, regions, seed,
  expectListedAsRuled, everyRow, place, redrawChianti, reparent, shares, covering, rowsIn, regionIds, lastChange,
} from './seed/handPlacement.fixtures.js';

/**
 * A placement made by a person moves with its region (#2652, ADR-0219
 * decisions 4, 6 and 7), against PostgreSQL: which region of another view
 * holds a region's bricks (`covering_regions()`), what a hand placement lists
 * in every other view (basis named), and what each region edit does to the
 * manual row on a region it deletes. The two views and the places are
 * `seed/handPlacement.fixtures.ts`; what the listings follow is
 * `handPlacementListings.db.test.ts`.
 */

beforeEach(seed);
afterEach(expectListedAsRuled);
afterAll(async () => {
  await clear();
  await pool.end();
});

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

  it('lists it in the regions above Chianti too: whoever opens Italy finds the cellar', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    expect(await regionIds(CHIANTI_WINE, VOYAGE)).toEqual([V.ITALY, V.TUSCANY, V.CHIANTI]);

    // Moved under Italy itself, Chianti takes its cellar out of Tuscany's list.
    await reparent(V.CHIANTI, V.ITALY);
    expect(await regionIds(CHIANTI_WINE, VOYAGE)).toEqual([V.ITALY, V.CHIANTI]);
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

  it('says a place left out of Tuscany is still found there while it stands in Chianti by hand', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    await place(CHIANTI_WINE, V.TUSCANY);
    await pool.query(
      `UPDATE experience_regions SET former_region_name = 'Siena', offered_region_ids = $3
        WHERE experience_id = $1 AND region_id = $2`, [CHIANTI_WINE, V.TUSCANY, [V.ITALY]],
    );
    // A place readers are shown: only then is it found anywhere by them.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q8232', 'verified', NOW() FROM experience_sources s WHERE s.kind_id IS NOT NULL AND s.id_scheme = 'wikidata' ORDER BY s.id LIMIT 1`,
      [CHIANTI_WINE],
    );
    expect(await answerHandPlacement({
      params: { id: CHIANTI_WINE }, body: { regionId: V.TUSCANY, answer: 'leave_out' }, caller,
    })).toEqual({ experienceId: CHIANTI_WINE, regionId: V.TUSCANY });
    expect(await regionIds(CHIANTI_WINE, VOYAGE)).toEqual([V.ITALY, V.TUSCANY, V.CHIANTI]);
  });

  it('asks about a placement in a hand-drawn region when an admin redraws it, keeping the region', async () => {
    await place(CHIANTI_WINE, V.CHIANTI);
    await redrawChianti();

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
        act: 'flattened', landHanded: true, decidedBy: caller.id,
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
