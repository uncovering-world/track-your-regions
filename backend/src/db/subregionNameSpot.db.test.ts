import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { getSubregions } from '../controllers/worldView/regionCrud.js';

/**
 * Where a region's name goes on a map, against PostgreSQL: inside its largest land, whatever the
 * middle of its frame falls on.
 *
 * Under Balkans (8351): Croatia (8352), two arms round a Bosnia left empty and an island off them,
 * so its frame's middle stands abroad; and Kosovo (8353), which holds no outline.
 */

const VIEW = 8350;
const BALKANS = 8351;
const CROATIA = 8352;
const KOSOVO = 8353;
const CROATIAS_LAND = `ST_Multi(ST_GeomFromText('MULTIPOLYGON(
  ((13.5 44, 13.5 46.5, 19 46.5, 19 45.2, 15 45.2, 15 44, 13.5 44)),
  ((16 42.7, 16 43, 17 43, 17 42.7, 16 42.7)))', 4326))`;

const clear = () => pool.query('DELETE FROM world_views WHERE id = $1', [VIEW]);

beforeEach(async () => {
  await clear();
  await pool.query("INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Name spots', false)", [VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id)
     VALUES ($2, $1, 'Balkans', NULL), ($3, $1, 'Croatia', $2), ($4, $1, 'Kosovo', $2)`,
    [VIEW, BALKANS, CROATIA, KOSOVO],
  );
  await pool.query(`UPDATE regions SET geom = ${CROATIAS_LAND} WHERE id = $1`, [CROATIA]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a subregion's name spot", () => {
  it('stands on the land, where the middle of the frame does not', async () => {
    const [croatia] = await getSubregions({ params: { regionId: BALKANS } });
    const { rows: [on] } = await pool.query<{ spot: boolean; anchor: boolean }>(
      `SELECT ST_Contains(geom, ST_SetSRID(ST_MakePoint($2, $3), 4326)) AS spot, ST_Contains(geom, anchor_point) AS anchor
         FROM regions WHERE id = $1`,
      [CROATIA, ...croatia.nameSpot!.point],
    );
    expect(on).toEqual({ spot: true, anchor: false });
    // On the mainland, not the island, level along the northern arm, which is wider than the other is tall.
    expect(croatia.nameSpot!.rows.map(({ text }) => text)).toEqual(['Croatia']);
    expect(new Set(croatia.nameSpot!.rows[0].line.map(([, lat]) => lat)).size).toBe(1);
    expect(croatia.nameSpot!.point[1]).toBeGreaterThan(45.2);
    expect(croatia.nameSpot!.size).toBeGreaterThan(20_000);
  });

  it('is null for a region with no outline, which is still listed', async () => {
    const listed = await getSubregions({ params: { regionId: BALKANS } });
    expect(listed.map(({ name, nameSpot }) => [name, nameSpot === null])).toEqual([['Croatia', false], ['Kosovo', true]]);
  });
});
