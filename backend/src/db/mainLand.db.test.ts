import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';

/** Which box the map opens a region on: the main land's, where far islands would push the map away (#3697). */

let client: PoolClient;
beforeAll(async () => { client = await pool.connect(); await client.query('BEGIN'); });
afterAll(async () => { await client.query('ROLLBACK'); client.release(); await pool.end(); });

type Box = [number, number, number, number];
const envelope = (box: Box) => `ST_MakeEnvelope(${box.join(',')}, 4326)`;
const shape = (...boxes: Box[]) => `ST_Multi(ST_Union(ARRAY[${boxes.map(envelope).join(',')}]))`;
const LAND: Box = [138, 35, 140, 36];

/** The stored box of a region with this outline, rounded: what the trigger wrote, not what the function says. */
async function boxOf(geom: string): Promise<number[] | null> {
  const { rows: [view] } = await client.query<{ id: number }>("INSERT INTO world_views (name) VALUES ('Main land') RETURNING id");
  const { rows: [region] } = await client.query<{ land_bbox: number[] | null }>(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Testland', ${geom}) RETURNING land_bbox`, [view.id]);
  return region.land_bbox?.map(Math.round) ?? null;
}

describe("the box of a region's main land", () => {
  it('leaves out a small island far away, as Portugal opens without the Azores', async () => {
    expect(await boxOf(shape(LAND, [142, 27, 142.1, 27.1]))).toEqual(LAND);
  });

  it('keeps an island that lies near', async () => {
    expect(await boxOf(shape(LAND, [140.3, 34.6, 140.5, 34.8]))).toBeNull();
  });

  it('is none where the far land is a real share of the region, or there is one piece', async () => {
    expect(await boxOf(shape(LAND, [142, 27, 143, 27.5]))).toBeNull();
    expect(await boxOf(shape(LAND))).toBeNull();
  });

  it('is none for a region across the 180th meridian', async () => {
    // The part past the line is a small one, as Chukotka's is to Russia: a real share would be none by itself.
    expect(await boxOf(shape([170, 60, 180, 65], [-180, 64, -178, 65]))).toBeNull();
  });

  it('is filled with no tile made again and no region marked as changed, as migration 376 fills it', async () => {
    const { rows: [view] } = await client.query<{ id: number }>("INSERT INTO world_views (name) VALUES ('Filled') RETURNING id");
    await client.query(`INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Testland', ${shape(LAND)})`, [view.id]);
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    await client.query("SELECT set_config('tyr.tile_version_bumped', '', true)");
    const state = async () => (await client.query(
      `SELECT (SELECT tile_version FROM world_views WHERE id = $1) AS version,
              (SELECT count(*)::int FROM region_change_marks WHERE world_view_id = $1) AS marks`, [view.id])).rows[0];
    const before = await state();
    await client.query('UPDATE regions SET land_bbox = ARRAY[1, 2, 3, 4]::double precision[] WHERE world_view_id = $1', [view.id]);
    expect(await state()).toEqual(before);
  });
});
