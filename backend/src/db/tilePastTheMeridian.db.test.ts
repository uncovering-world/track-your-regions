import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';

/**
 * A region on both sides of the 180th meridian is stored cut there, and the cut is no border (#3771). The
 * tiles at the edge of the world carry its land past the cut, so what they draw is asked here: an edge on the
 * tile's own side is a line on the map, and one in the margin is not.
 */

const EDGE = 20037508.342789244;
/** Two tiles at zoom 6, the last column and the first, in the latitude of Chukotka. */
const EAST = { z: 6, x: 63, y: 14 };
const WEST = { z: 6, x: 0, y: 14 };

let client: PoolClient;

beforeEach(async () => {
  client = await pool.connect();
});
afterEach(() => {
  client.release();
});
afterAll(async () => {
  await pool.end();
});

interface Drawn {
  onTheMeridian: number;
  area: number;
  points: number;
}

/** What a tile draws of an outline given in metres from the meridian and from the tile's southern side. */
async function drawn(tile: typeof EAST, rings: [number, number][][], carried = true): Promise<Drawn> {
  const side = tile.x === 0 ? -1 : 1;
  const point = ([inland, north]: [number, number]) => `${side * (EDGE - inland)} ${north}`;
  const polygons = rings.map(ring => `((${ring.map(point).join(',')}))`);
  const { rows } = await client.query<Drawn>(
    `WITH tile AS (SELECT ST_TileEnvelope($1, $2, $3) AS bounds),
          land AS (SELECT ST_Translate(ST_GeomFromText($4, 3857), 0, ST_YMin(bounds)) AS outline, bounds FROM tile),
          mvt AS (SELECT ST_AsMVTGeom(CASE WHEN $5 THEN tile_past_the_meridian(outline, bounds) ELSE outline END,
                                      bounds, 4096, 64, true) AS geom FROM land)
     SELECT COALESCE((SELECT sum(ST_Length(s.geom)) FROM ST_DumpSegments(ST_Boundary(geom)) s
                       WHERE ST_XMin(s.geom) = ST_XMax(s.geom) AND ST_XMin(s.geom) = $6), 0)::float8 AS "onTheMeridian",
            ST_Area(ST_ClipByBox2D(geom, ST_MakeEnvelope(0, 0, 4096, 4096)))::float8 AS area,
            ST_NPoints(geom) AS points
       FROM mvt`,
    [tile.z, tile.x, tile.y, `MULTIPOLYGON(${polygons.join(',')})`, carried, tile.x === 0 ? 0 : 4096]);
  return rows[0];
}

/** Land 200 km deep that ends on the meridian over 300 km of it. */
const CUT: [number, number][] = [[200000, 100000], [0, 100000], [0, 400000], [200000, 400000], [200000, 100000]];
/** The same land as the provider cuts it, up to 233 m short of the meridian. */
const CUT_SHORT: [number, number][] = [[200000, 100000], [0, 100000], [232.7, 400000], [200000, 400000], [200000, 100000]];

describe('an outline cut on the 180th meridian', () => {
  it.each([['east', EAST], ['west', WEST]] as const)('has no line there in the tile %s of it', async (_side, tile) => {
    expect((await drawn(tile, [CUT], false)).onTheMeridian).toBeGreaterThan(1000);
    expect((await drawn(tile, [CUT])).onTheMeridian).toBe(0);
    expect((await drawn(tile, [CUT_SHORT])).onTheMeridian).toBe(0);
  });

  it('keeps the land of the tile as it was', async () => {
    const before = await drawn(EAST, [CUT], false);
    const after = await drawn(EAST, [CUT]);
    expect(Math.abs(after.area - before.area) / before.area).toBeLessThan(0.001);
  });

  it('leaves a coast near the meridian and one that only touches it', async () => {
    const near: [number, number][] = [[200000, 100000], [5000, 100000], [5000, 400000], [200000, 400000], [200000, 100000]];
    const touching: [number, number][] = [[200000, 100000], [0, 250000], [200000, 400000], [200000, 100000]];
    for (const coast of [near, touching]) {
      expect(await drawn(EAST, [coast])).toEqual(await drawn(EAST, [coast], false));
    }
  });

  it('gives a tile elsewhere its outline untouched', async () => {
    const { rows } = await client.query<{ same: boolean }>(
      `SELECT tile_past_the_meridian(outline, ST_TileEnvelope(6, 40, 14)) = outline AS same
         FROM (SELECT ST_TileEnvelope(4, 10, 3) AS outline) land`);
    expect(rows[0].same).toBe(true);
  });

  it('is asked by every tile source that draws an outline, with the rule for the poles', async () => {
    const { rows } = await client.query<{ name: string }>(
      `SELECT proname AS name FROM pg_proc
        WHERE proname LIKE 'tile\\_%' AND prosrc LIKE '%ST_AsMVT(%'
          AND NOT (prosrc LIKE '%tile_shapes(%' AND prosrc LIKE '%shape.at_pole%')`);
    expect(rows.map(row => row.name)).toEqual([]);
    const { rows: shapes } = await client.query<{ asks: boolean }>(
      `SELECT prosrc LIKE '%tile_past_the_meridian(%' AS asks FROM pg_proc WHERE proname = 'tile_shapes'`);
    expect(shapes).toEqual([{ asks: true }]);
  });
});
