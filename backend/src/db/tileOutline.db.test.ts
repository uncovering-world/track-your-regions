import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';

/**
 * How far a drawn outline may be from the real one on the screen (ADR-0325, #3630), asked of the tile
 * functions themselves. A tile of zoom z is drawn until the map reaches zoom z + 1, so that is where the
 * error is counted, and not at the start of the zoom, where it is half as large.
 *
 * Which outline a tile is drawn from is read off its answer: one stored outline covers the tile and every
 * other lies outside the world, so the tile holds something only where that one is served. What the outline
 * is worth is read out of the trigger that makes it. A changed zoom, a changed tolerance and a function that
 * stops asking the rule all fail here.
 */

/** The pixels of the screen an outline may be out by: two, and what 10 km at zoom 3 comes to (2.04). */
const LIMIT_PX = 2.05;

/** A map tile is 512 pixels wide, and the world is one tile at zoom 0. */
const metresPerPixel = (mapZoom: number) => 2 * 20037508.342789244 / 512 / 2 ** mapZoom;

/**
 * The zooms still over the limit, and the outline they are drawn from: nothing is stored between 1 km and the
 * real outline (#3630). Gone when one is, and asserted to be over so that the entry cannot outlive it.
 */
const STILL_OVER = [7, 8];

const ZOOMS = Array.from({ length: 11 }, (_, z) => z);

/** Covers the tile north-east of 0, 0 at every zoom. */
const DRAWN = 'ST_Multi(ST_MakeEnvelope(1000, 1000, 8000000, 8000000, 3857))';
/** On both sides of the world and nowhere on it: its box meets every tile, its shape none. */
const NOWHERE = `ST_Collect(ST_MakeEnvelope(-40000000, -30000000, -30000000, 30000000, 3857),
                            ST_MakeEnvelope(30000000, -30000000, 40000000, 30000000, 3857))`;

interface Layer {
  table: 'regions' | 'administrative_divisions';
  /** The trigger function that makes the outlines, and says at which tolerance. */
  maker: string;
  /** The stored outlines the layer may be drawn from, the simplest first; the real one is `geom_3857`. */
  outlines: string[];
  hull?: boolean;
  params: (ids: { worldView: number; parent: number }) => Record<string, number>;
  /** Whether the layer draws the parent itself or what is inside it. */
  draws: 'parent' | 'child';
}

const REGION = {
  table: 'regions' as const,
  maker: 'update_regions_geom_3857',
  outlines: ['geom_overview', 'geom_simplified_coarse', 'geom_simplified_low', 'geom_simplified_medium'],
};
const DIVISION = {
  table: 'administrative_divisions' as const,
  maker: 'update_admin_div_geom_3857',
  outlines: ['geom_overview_3857', 'geom_simplified_coarse_3857', 'geom_simplified_low_3857', 'geom_simplified_medium_3857'],
};

const LAYERS: Record<string, Layer> = {
  tile_world_view_root_regions: { ...REGION, draws: 'parent', params: ids => ({ world_view_id: ids.worldView }) },
  tile_region_subregions: { ...REGION, draws: 'child', params: ids => ({ parent_id: ids.parent }) },
  tile_world_view_all_leaf_regions: { ...REGION, draws: 'child', params: ids => ({ world_view_id: ids.worldView }) },
  tile_region_islands: {
    ...REGION, draws: 'child', hull: true,
    outlines: ['geom_simplified_low_real', 'geom_simplified_medium_real'],
    params: ids => ({ world_view_id: ids.worldView }),
  },
  tile_root_divisions: { ...DIVISION, draws: 'parent', params: () => ({}) },
  tile_division_subdivisions: { ...DIVISION, draws: 'child', params: ids => ({ parent_id: ids.parent }) },
};

let client: PoolClient;

beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
});
afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});
afterAll(async () => {
  await pool.end();
});

async function insertId(sql: string, values: unknown[]): Promise<number> {
  const result = await client.query<{ id: number }>(`${sql} RETURNING id`, values);
  return result.rows[0].id;
}

/** A parent and one child in the layer's table, in a world view of their own. */
async function seed(layer: Layer): Promise<{ worldView: number; parent: number; drawn: number }> {
  const worldView = await insertId('INSERT INTO world_views (name) VALUES ($1)', ['Outlines']);
  if (layer.table === 'administrative_divisions') {
    const parent = await insertId('INSERT INTO administrative_divisions (name) VALUES ($1)', ['Parent']);
    const child = await insertId('INSERT INTO administrative_divisions (name, parent_id) VALUES ($1, $2)', ['Child', parent]);
    return { worldView, parent, drawn: layer.draws === 'parent' ? parent : child };
  }
  const parent = await insertId('INSERT INTO regions (name, world_view_id) VALUES ($1, $2)', ['Parent', worldView]);
  const child = await insertId(
    'INSERT INTO regions (name, world_view_id, parent_region_id) VALUES ($1, $2, $3)', ['Child', worldView, parent]);
  const drawn = layer.draws === 'parent' ? parent : child;
  if (layer.hull) {
    await client.query('UPDATE regions SET uses_hull = true, hull_geom = ST_Multi(ST_MakeEnvelope(1, 1, 60, 60, 4326)) WHERE id = $1', [drawn]);
  }
  return { worldView, parent, drawn };
}

/** The tolerance in metres each stored outline is made at, as its trigger writes it. */
async function tolerances(layer: Layer): Promise<Map<string, number>> {
  const { rows } = await client.query<{ body: string }>('SELECT prosrc AS body FROM pg_proc WHERE proname = $1', [layer.maker]);
  const made = new Map<string, number>([['geom_3857', 0]]);
  for (const [, column, metres] of rows[0].body.matchAll(/NEW\.(\w+) := simplify_for_\w+\([\w.]+, (\d+)/g)) {
    // The trigger makes some outlines in two branches, and one of them is what a row happens to hold.
    expect(made.get(column) ?? Number(metres), `${column} is made at one tolerance in every branch`).toBe(Number(metres));
    made.set(column, Number(metres));
  }
  return made;
}

/** Whether the tile north-east of 0, 0 holds anything at this zoom. The name is one of LAYERS, never input. */
async function holdsSomething(name: string, z: number, params: Record<string, number>): Promise<boolean> {
  const [x, y] = z === 0 ? [0, 0] : [2 ** (z - 1), 2 ** (z - 1) - 1];
  const { rows } = await client.query<{ drawn: boolean }>(
    `SELECT length(${name}($1, $2, $3, $4::json)) > 0 AS drawn`, [z, x, y, JSON.stringify(params)]);
  return rows[0].drawn;
}

/** The outline each tile zoom is drawn from. */
async function servedOutlines(name: string, layer: Layer): Promise<Map<number, string[]>> {
  const ids = await seed(layer);
  const served = new Map<number, string[]>(ZOOMS.map(z => [z, []]));
  const columns = [...layer.outlines, 'geom_3857'];
  // The 5 km outline first and on its own: writing it makes the trigger rewrite the two simpler ones.
  const inOrder = [...columns].sort((a, b) => Number(b.includes('_low')) - Number(a.includes('_low')));
  for (const shown of columns) {
    for (const column of inOrder) {
      await client.query(
        `UPDATE ${layer.table} SET ${column} = ${column === shown ? DRAWN : NOWHERE} WHERE id = $1`, [ids.drawn]);
    }
    for (const z of ZOOMS) {
      if (await holdsSomething(name, z, layer.params(ids))) served.get(z)?.push(shown);
    }
  }
  return served;
}

describe('an outline on the screen just before the next tile zoom replaces it', () => {
  it.each(Object.entries(LAYERS))('%s keeps it within the limit', async (name, layer) => {
    const made = await tolerances(layer);
    const served = await servedOutlines(name, layer);
    for (const z of ZOOMS) {
      const outlines = served.get(z) ?? [];
      expect(outlines, `zoom ${z} is drawn from one outline`).toHaveLength(1);
      const metres = made.get(outlines[0]);
      expect(metres, `${layer.maker} says how ${outlines[0]} is made`).toBeDefined();
      const error = (metres ?? 0) / metresPerPixel(z + 1);
      if (STILL_OVER.includes(z)) expect(error, `zoom ${z} is still over`).toBeGreaterThan(LIMIT_PX);
      else expect(error, `zoom ${z}, ${outlines[0]}`).toBeLessThanOrEqual(LIMIT_PX);
    }
  });

  it.each(Object.entries(LAYERS).filter(([, layer]) => !layer.hull))(
    '%s draws the simplest outline only where the whole world is on the screen', async (name, layer) => {
      const served = await servedOutlines(name, layer);
      expect(ZOOMS.filter(z => served.get(z)?.includes(layer.outlines[0]))).toEqual([0]);
    });
});
