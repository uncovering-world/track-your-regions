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

const ZOOMS = Array.from({ length: 11 }, (_, z) => z);

/** Covers the tile north-east of 0, 0 at every zoom. */
const DRAWN = 'ST_Multi(ST_MakeEnvelope(1000, 1000, 8000000, 8000000, 3857))';
/** On both sides of the world and nowhere on it: its box meets every tile, its shape none. */
const NOWHERE = `ST_Collect(ST_MakeEnvelope(-40000000, -30000000, -30000000, 30000000, 3857),
                            ST_MakeEnvelope(30000000, -30000000, 40000000, 30000000, 3857))`;

interface Layer {
  table: 'regions' | 'administrative_divisions';
  /** The trigger functions that make the outlines, and say at which tolerance. */
  makers: string[];
  /** The stored outlines the layer may be drawn from, the simplest first; the real one is `geom_3857`. */
  outlines: string[];
  hull?: boolean;
  params: (ids: { worldView: number; parent: number }) => Record<string, number>;
  /** Whether the layer draws the parent itself or what is inside it. */
  draws: 'parent' | 'child';
}

const REGION = {
  table: 'regions' as const,
  makers: ['update_regions_geom_3857', 'regions_fine_outline'],
  outlines: ['geom_overview', 'geom_simplified_coarse', 'geom_simplified_low', 'geom_simplified_medium', 'geom_simplified_fine'],
};
const DIVISION = {
  table: 'administrative_divisions' as const,
  makers: ['update_admin_div_geom_3857', 'divisions_fine_outline'],
  outlines: ['geom_overview_3857', 'geom_simplified_coarse_3857', 'geom_simplified_low_3857', 'geom_simplified_medium_3857', 'geom_simplified_fine_3857'],
};

const LAYERS: Record<string, Layer> = {
  tile_world_view_root_regions: { ...REGION, draws: 'parent', params: ids => ({ world_view_id: ids.worldView }) },
  tile_region_subregions: { ...REGION, draws: 'child', params: ids => ({ parent_id: ids.parent }) },
  tile_world_view_all_leaf_regions: { ...REGION, draws: 'child', params: ids => ({ world_view_id: ids.worldView }) },
  tile_region_islands: {
    ...REGION, draws: 'child', hull: true,
    outlines: ['geom_simplified_low_real', 'geom_simplified_medium_real', 'geom_simplified_fine_real'],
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
  const { rows } = await client.query<{ body: string }>(
    "SELECT string_agg(prosrc, E'\\n') AS body FROM pg_proc WHERE proname = ANY($1)", [layer.makers]);
  const made = new Map<string, number>([['geom_3857', 0]]);
  for (const [, column, metres] of rows[0].body.matchAll(/NEW\.(\w+) := simplify_for_\w+\([^;]*?,\s*(\d+)(?:, 0, 0)?\);/g)) {
    // A stored outline read as exact would pass at every zoom, however rough it is.
    expect(Number(metres), `the tolerance of ${column}`).toBeGreaterThan(0);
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
  // The real outline and the 5 km one first: writing either makes a trigger rewrite what is made from it.
  const source = (column: string) => column === 'geom_3857' || column.includes('_low');
  const inOrder = [...columns].sort((x, y) => Number(source(y)) - Number(source(x)));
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
      expect(metres, `${layer.makers.join()} says how ${outlines[0]} is made`).toBeDefined();
      const error = (metres ?? 0) / metresPerPixel(z + 1);
      expect(error, `zoom ${z}, ${outlines[0]}`).toBeLessThanOrEqual(LIMIT_PX);
    }
  });

  it.each(Object.entries(LAYERS).filter(([, layer]) => !layer.hull))(
    '%s draws the simplest outline where a world view opens, and no closer', async (name, layer) => {
      const served = await servedOutlines(name, layer);
      expect(ZOOMS.filter(z => served.get(z)?.includes(layer.outlines[0]))).toEqual([0, 1]);
    });

  it.each(Object.entries(LAYERS))('%s draws the 1 km outline where the 250 m one is not computed yet', async (name, layer) => {
    const ids = await seed(layer);
    const fine = layer.outlines[layer.outlines.length - 1];
    const medium = layer.outlines[layer.outlines.length - 2];
    await client.query(`UPDATE ${layer.table} SET geom_3857 = ${NOWHERE} WHERE id = $1`, [ids.drawn]);
    await client.query(`UPDATE ${layer.table} SET ${medium} = ${DRAWN}, ${fine} = NULL WHERE id = $1`, [ids.drawn]);
    expect(await holdsSomething(name, 8, layer.params(ids))).toBe(true);
  });
});

describe('a row too heavy to be read whole', () => {
  /** Over the display budget of 10 MB: 700,000 random points, which do not compress, with a box that meets every tile. */
  const HEAVY = `(SELECT ST_Collect(ARRAY[
        ST_MakePolygon(ST_AddPoint(line, ST_StartPoint(line))),
        ST_MakeEnvelope(-40000000, -30000000, -30000000, 30000000, 3857),
        ST_MakeEnvelope(30000000, -30000000, 40000000, 30000000, 3857)])
      FROM (SELECT ST_SetSRID(ST_MakeLine(ST_MakePoint(-9000000 + cos(a) * r, -9000000 + sin(a) * r) ORDER BY a), 3857) AS line
              FROM (SELECT 2 * pi() * i / 700000 AS a, 900000 + 90000 * random() AS r FROM generate_series(0, 699999) i) points) lines)`;

  it.each(['tile_region_subregions', 'tile_division_subdivisions'] as const)('%s draws it from the 250 m outline, or the 1 km one, close up', async (name) => {
    const layer = LAYERS[name];
    const ids = await seed(layer);
    const [medium, fine] = layer.outlines.slice(-2);
    // The row's triggers would simplify all of it, which takes seconds and is not what is asked here.
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(`UPDATE ${layer.table} SET geom_3857 = ${HEAVY} WHERE id = $1`, [ids.drawn]);
    const { rows } = await client.query<{ heavy: boolean }>(`SELECT pg_column_size(geom_3857) > 10485760 AS heavy FROM ${layer.table} WHERE id = $1`, [ids.drawn]);
    expect(rows[0].heavy).toBe(true);
    await client.query(`UPDATE ${layer.table} SET ${fine} = ${DRAWN}, ${medium} = ${NOWHERE} WHERE id = $1`, [ids.drawn]);
    expect(await holdsSomething(name, 9, layer.params(ids))).toBe(true);
    await client.query(`UPDATE ${layer.table} SET ${fine} = NULL, ${medium} = ${DRAWN} WHERE id = $1`, [ids.drawn]);
    expect(await holdsSomething(name, 9, layer.params(ids))).toBe(true);
  }, 20_000);
});

describe('the 250 m outline', () => {
  /** A square with a notch 100 m deep, which 250 m takes out, and nothing else on the row. */
  const OUTLINE = `ST_Multi(ST_GeomFromText('POLYGON((0 0, 20000 0, 20000 9950, 19900 10000, 20000 10050, 20000 20000, 0 20000, 0 0))', 3857))`;

  it('follows the outline it is made from, and goes when that is cleared', async () => {
    const ids = await seed(LAYERS.tile_region_subregions);
    const points = async () => (await client.query<{ n: number | null; full: number | null }>(
      'SELECT ST_NPoints(geom_simplified_fine) AS n, ST_NPoints(geom_3857) AS full FROM regions WHERE id = $1', [ids.drawn])).rows[0];
    await client.query(`UPDATE regions SET geom = ST_Multi(ST_Transform(${OUTLINE}, 4326)) WHERE id = $1`, [ids.drawn]);
    expect(await points()).toEqual({ n: 5, full: 8 });
    await client.query('UPDATE regions SET geom = NULL, geom_3857 = NULL WHERE id = $1', [ids.drawn]);
    expect(await points()).toEqual({ n: null, full: null });
  });

  it("is a hull region's hull, with its coasts beside it, and follows the flag alone", async () => {
    const ids = await seed(LAYERS.tile_region_subregions);
    const read = async () => (await client.query<{ hull: boolean; coasts: boolean | null }>(
      `SELECT geom_simplified_fine && ST_Transform(ST_MakeEnvelope(50, 50, 51, 51, 4326), 3857) AS hull,
              geom_simplified_fine_real IS NOT NULL AS coasts FROM regions WHERE id = $1`, [ids.drawn])).rows[0];
    await client.query(
      `UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(1, 1, 2, 2, 4326)),
              hull_geom = ST_Multi(ST_MakeEnvelope(1, 1, 60, 60, 4326)), uses_hull = false WHERE id = $1`, [ids.drawn]);
    expect(await read()).toEqual({ hull: false, coasts: false });
    await client.query('UPDATE regions SET uses_hull = true WHERE id = $1', [ids.drawn]);
    expect(await read()).toEqual({ hull: true, coasts: true });
  });

  it('keeps a border siblings share the same on both sides, where each simplified alone leaves gaps', async () => {
    const worldView = await insertId('INSERT INTO world_views (name) VALUES ($1)', ['Outlines']);
    const parent = await insertId('INSERT INTO regions (name, world_view_id) VALUES ($1, $2)', ['Parent', worldView]);
    // One zigzag border, its teeth up to 80 m deep. The two in the east meet halfway along it: a point each of them
    // keeps, being its corner, and the west alone does not.
    const border = Array.from({ length: 60 }, (_, i) => [((i * 7) % 5) * 20, i * 300]);
    const ring = (x: number, side: number[][]) => {
      const text = [...side, [x, side[side.length - 1][1]], [x, side[0][1]], side[0]].map(point => point.join(' ')).join(', ');
      return `ST_Multi(ST_Transform(ST_GeomFromText('POLYGON((${text}))', 3857), 4326))`;
    };
    for (const [name, x, side] of [
      ['West', -30000, border], ['South-east', 30000, border.slice(0, 31)], ['North-east', 30000, border.slice(30)],
    ] as const) {
      await insertId(
        `INSERT INTO regions (name, world_view_id, parent_region_id, geom) VALUES ($1, $2, $3, ${ring(x, side)})`, [name, worldView, parent]);
    }
    /** The ground no region covers and the ground two do, in square metres, and whether the outlines are simplified. */
    const drawn = async () => (await client.query<{ apart: number; twice: number; fewer: boolean }>(
      `SELECT ST_Area(ST_SymDifference(ST_Union(geom_simplified_fine), ST_Envelope(ST_Union(geom_simplified_fine)))) AS apart,
              sum(ST_Area(geom_simplified_fine)) - ST_Area(ST_Union(geom_simplified_fine)) AS twice,
              sum(ST_NPoints(geom_simplified_fine)) < sum(ST_NPoints(geom_3857)) AS fewer
         FROM regions WHERE parent_region_id = $1`, [parent])).rows[0];
    const alone = await drawn();
    expect(alone.apart).toBeGreaterThan(100_000);
    expect(alone.twice).toBeGreaterThan(100_000);
    await client.query('SELECT simplify_coverage_regions($1)', [parent]);
    const together = await drawn();
    expect(together.fewer).toBe(true);
    expect(together.apart).toBeLessThan(1);
    expect(together.twice).toBeLessThan(1);
  });
});
