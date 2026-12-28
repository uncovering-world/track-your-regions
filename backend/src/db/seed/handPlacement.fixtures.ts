import { expect } from 'vitest';
import { pool } from '../index.js';
import { inRegionTransaction, saveDrawnOutline } from '../regionWriter.js';
import { assignExperienceToRegion, unassignExperienceFromRegion } from '../../controllers/experience/curationRegionController.js';
import { updateRegion } from '../../controllers/worldView/regionCrud.js';

/**
 * What the specs of a hand placement share (`handPlacement.db.test.ts`,
 * `handPlacementListings.db.test.ts`).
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

export const ADMIN = 8200;
export const VOYAGE = 8210;
export const D = {
  AFRICA: 99820, SENEGAL: 99821, GAMBIA: 99822, MALI: 99823, BAMAKO: 99824, MALI_REST: 99825,
  ITALY: 99826, TOSCANA: 99827, FIRENZE: 99828, SIENA: 99829,
};
export const A = { AFRICA: 8201, SENEGAL: 8202, GAMBIA: 8203, MALI: 8204, ITALY: 8205, TOSCANA: 8206 };
export const V = {
  AFRICA: 8211, WEST: 8212, SENEGAMBIA: 8213, SENEGAL: 8214, CASAMANCE: 8215, MALI: 8216, MALI_REGIONS: 8217,
  ITALY: 8218, TUSCANY: 8219, CHIANTI: 8220,
};
export const THIEBOUDIENNE = 8230;
export const KORA = 8231;
export const CHIANTI_WINE = 8232;
/** Thieboudienne under its other name, the place a merge folds. */
export const CEEBU_JEN = 8233;
export const PLACES = [THIEBOUDIENNE, KORA, CHIANTI_WINE, CEEBU_JEN];
export const CURATOR = '00000000-0000-4000-8000-000000008200';
export const REGIONAL = '00000000-0000-4000-8000-000000008201';
export let caller: Express.User;

export const box = (w: number, s: number, e: number, n: number) => `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

export async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(D)]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[REGIONAL, CURATOR]]);
}

export async function regions(view: number, rows: Array<[number, string, number | null, number[]]>): Promise<void> {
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

/** Both views, the divisions, the curator and the places, written afresh. */
export async function seed(): Promise<void> {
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
    "INSERT INTO experiences (id, name) VALUES ($1, 'Thieboudienne'), ($2, 'A kora maker'), ($3, 'A Chianti cellar'), ($4, 'Ceebu jen')",
    [THIEBOUDIENNE, KORA, CHIANTI_WINE, CEEBU_JEN],
  );
}

/**
 * Whatever a spec wrote, its commits left every hand placement listing what
 * the trees as they stand give it, and every place where its placements list it
 * and in the regions above them.
 */
export async function expectListedAsRuled(): Promise<void> {
  const placed = await pool.query<{ id: number }>(
    "SELECT DISTINCT experience_id AS id FROM experience_regions WHERE assignment_type = 'manual' AND experience_id = ANY($1::int[])", [PLACES],
  );
  const ruled = await pool.query(`
    SELECT l.placement_id, l.region_ids, er.listed_region_ids AS held
      FROM hand_placement_listings($1::int[]) l JOIN experience_regions er ON er.id = l.placement_id`,
  [placed.rows.map((row) => row.id)]);
  for (const row of ruled.rows) expect(row.held).toEqual(row.region_ids);
  const pairs = `SELECT er.experience_id, r.id FROM experience_regions er JOIN regions r ON r.id = ANY(er.listed_region_ids) AND NOT r.ended
                  WHERE er.experience_id = ANY($1::int[])
                 UNION
                 SELECT er.experience_id, above.id
                   FROM experience_regions er JOIN regions own ON own.id = er.region_id AND NOT own.ended
                  CROSS JOIN LATERAL (
                    WITH RECURSIVE up AS (
                      SELECT own.parent_region_id AS id UNION SELECT r.parent_region_id FROM up JOIN regions r ON r.id = up.id)
                    SELECT up.id FROM up JOIN regions r ON r.id = up.id AND NOT r.ended) above
                  WHERE er.assignment_type = 'manual' AND er.experience_id = ANY($1::int[])`;
  const named = "SELECT experience_id, region_id FROM experience_shape_regions WHERE basis = 'named' AND experience_id = ANY($1::int[])";
  expect((await pool.query(`((${pairs}) EXCEPT ${named}) UNION ALL (${named} EXCEPT (${pairs}))`, [PLACES])).rows).toEqual([]);
}

/** The cards an admin is shown: every asked row. */
export const everyRow = { userId: 0, isAdmin: true };

export const place = (id: number, regionId: number) => assignExperienceToRegion({
  params: { id }, body: { regionId, reasonCode: 'missing-from-rule' }, caller,
});

/** A curator takes back a placement of theirs. */
export const withdraw = (id: number, regionId: number) => unassignExperienceFromRegion({ params: { id, regionId }, query: {}, caller });

/** An admin redraws the hand-drawn Chianti, which asks about every placement on it. */
export const redrawChianti = () => inRegionTransaction((tx) => saveDrawnOutline(tx, V.CHIANTI, {
  geometryJson: JSON.stringify({ type: 'Polygon', coordinates: [[[11, 43.3], [11.6, 43.3], [11.6, 43.8], [11, 43.8], [11, 43.3]]] }),
  isCustomBoundary: true,
}));

/** The World View Editor's move of a region under another parent. */
export const reparent = (regionId: number, parentRegionId: number | null) => updateRegion({
  params: { regionId }, body: { parentRegionId }, caller,
});

/** How much of each brick of `region` the region `holder` holds: 1 where whole. */
export async function shares(region: number, view: number, holder: number): Promise<number[]> {
  const result = await pool.query<{ share: number }>(`
    SELECT CASE WHEN s.whole THEN 1 ELSE s.km2 / s.brick_km2 END AS share
      FROM region_brick_shares(ARRAY[$1::int], $2) s WHERE s.holder = $3 ORDER BY s.brick`, [region, view, holder]);
  return result.rows.map((row) => Number(row.share));
}

export const covering = async (region: number, view: number) => (await pool.query<{ cover: number }>(
  'SELECT cover FROM covering_regions(ARRAY[$1::int], $2) ORDER BY 1', [region, view],
)).rows.map((row) => row.cover);

/** A place's rows in a view: region, whether by hand, and the row's question if any. */
export async function rowsIn(placeId: number, view: number): Promise<Array<[number, string, string | null, number[] | null]>> {
  const result = await pool.query<{
    region_id: number; assignment_type: string; former_region_name: string | null; offered_region_ids: number[] | null;
  }>(`
    SELECT er.region_id, er.assignment_type, er.former_region_name, er.offered_region_ids
      FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.world_view_id = $2
     WHERE er.experience_id = $1 ORDER BY er.region_id`, [placeId, view]);
  return result.rows.map((row) => [row.region_id, row.assignment_type, row.former_region_name, row.offered_region_ids]);
}

export const regionIds = async (placeId: number, view: number) => (await rowsIn(placeId, view)).map(([id]) => id);

export const lastChange = async (regionName: string) => (await pool.query<{
  act: string; successor_region_id: number | null; division_ids: number[];
}>(
  'SELECT act, successor_region_id, division_ids FROM region_changes WHERE world_view_id = $1 AND region_name = $2 ORDER BY id DESC LIMIT 1',
  [VOYAGE, regionName],
)).rows[0];

/** Whether `work` settles within `ms`: a writer waiting for a lock does not. */
export async function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  return Promise.race([work.then(() => true, () => true), new Promise<boolean>((done) => setTimeout(() => done(false), ms))]);
}
