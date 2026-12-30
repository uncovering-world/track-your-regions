import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';

/**
 * The map carries a fill from the edge of the flat map to the pole by itself. A tile there that held land on both
 * sides of that edge had its fill laid on the pole twice, inside a ring (#3816).
 */

afterAll(async () => {
  await pool.end();
});

interface Shape { type: string; atPole: boolean | null; north: number; south: number; alongTheEdge: number }

/** What a tile of zoom 3 holds of land between two rows of its own, counted from its north in 4096ths. */
async function shapes(y: number, from: number, to: number): Promise<Shape[]> {
  const { rows } = await pool.query<Shape>(
    `WITH tile AS (SELECT ST_TileEnvelope(3, 2, $1) AS bounds),
          land AS (SELECT bounds, ST_MakeEnvelope(ST_XMin(bounds) - 1e6, ST_YMax(bounds) - $3 / 4096.0 * (ST_YMax(bounds) - ST_YMin(bounds)),
                                                  ST_XMax(bounds) + 1e6, ST_YMax(bounds) - $2 / 4096.0 * (ST_YMax(bounds) - ST_YMin(bounds)), 3857) AS outline FROM tile)
     SELECT GeometryType(ST_GeometryN(s.geom, 1)) AS type, s.at_pole AS "atPole", ST_YMin(s.geom)::float8 AS north, ST_YMax(s.geom)::float8 AS south,
            COALESCE((SELECT sum(ST_Length(e.geom)) FROM ST_DumpSegments(CASE WHEN ST_Dimension(s.geom) = 2 THEN ST_Boundary(s.geom) ELSE s.geom END) e
                       WHERE ST_YMin(e.geom) = ST_YMax(e.geom) AND ST_YMin(e.geom) IN (0, 4096)), 0)::float8 AS "alongTheEdge"
       FROM land, tile_shapes(outline, bounds) s`,
    [y, from, to]);
  return rows;
}

describe('land that reaches the edge of the flat map', () => {
  it.each([['south', 7, 1000, 5000, 1000, 4096], ['north', 0, -900, 3000, 0, 3000]] as const)(
    'in the %s ends on the edge, with its border beside it as a line that leaves the edge out', async (_pole, y, from, to, top, bottom) => {
      const [land, border, ...more] = await shapes(y, from, to);
      expect(more).toEqual([]);
      expect(land).toMatchObject({ type: 'POLYGON', atPole: true, north: top, south: bottom });
      expect(land.alongTheEdge).toBeGreaterThan(4000);
      expect(border).toMatchObject({ type: 'LINESTRING', atPole: null, alongTheEdge: 0 });
    });

  it('is one shape in its margin and all where it ends before the edge, or in another row', async () => {
    expect(await shapes(7, 1000, 4000)).toMatchObject([{ type: 'POLYGON', atPole: null, north: 1000, south: 4000 }]);
    expect(await shapes(6, 1000, 5000)).toMatchObject([{ type: 'POLYGON', atPole: null, north: 1000, south: 4160 }]);
  });

  it('leaves no row of an outline the tile does not hold', async () => {
    const { rows } = await pool.query(
      `SELECT geom FROM tile_shapes(ST_TileEnvelope(3, 5, 2), ST_TileEnvelope(3, 2, 7)) WHERE geom IS NOT NULL`);
    expect(rows).toEqual([]);
  });
});
