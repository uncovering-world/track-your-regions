/**
 * Cutting what lies near some points: the polygon `osmium extract -p` reads,
 * and the extract itself. The polygon is whole cells of a grid, so no two of
 * its rings overlap. osmium tells inside from outside by how many rings it
 * crosses, and would read the ground two boxes share as a hole.
 */

import { writeFile } from 'node:fs/promises';
import { OSMIUM, OSMIUM_OUTPUT, runTool } from './tools.js';

/** A point, and how far from it the area reaches, in metres. */
export interface Reach {
  lat: number;
  lon: number;
  reachM: number;
}

const METRES_PER_DEGREE = 111_000;

/** The cells within the reach of each point, by row: the row's index, then its cells' indexes, in `cell` degrees. */
function cellsByRow(points: readonly Reach[], cell: number): Map<number, Set<number>> {
  const rows = new Map<number, Set<number>>();
  for (const { lat, lon, reachM } of points) {
    const dLat = reachM / METRES_PER_DEGREE;
    const dLon = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
    for (let j = Math.floor((lat - dLat) / cell); j <= Math.floor((lat + dLat) / cell); j++) {
      const row = rows.get(j) ?? new Set<number>();
      for (let i = Math.floor((lon - dLon) / cell); i <= Math.floor((lon + dLon) / cell); i++) row.add(i);
      rows.set(j, row);
    }
  }
  return rows;
}

/** The rectangles of row `j`: one for each run of cells that touch, as a polygon's one ring. */
function rowRectangles(j: number, cells: readonly number[], cell: number): number[][][][] {
  const at = (index: number) => Math.round(index * cell * 1e5) / 1e5;
  const rectangle = (first: number, last: number) => {
    const west = at(first), east = at(last + 1), south = at(j), north = at(j + 1);
    return [[[west, south], [east, south], [east, north], [west, north], [west, south]]];
  };
  const out: number[][][][] = [];
  let first = cells[0];
  for (let k = 1; k < cells.length; k++) {
    if (cells[k] === cells[k - 1] + 1) continue;
    out.push(rectangle(first, cells[k - 1]));
    first = cells[k];
  }
  out.push(rectangle(first, cells[cells.length - 1]));
  return out;
}

/**
 * Every cell of `cell` degrees within the reach of a point, the cells of a row
 * joined into one rectangle where they touch: a GeoJSON MultiPolygon, as
 * `osmium extract -p` reads it, or null where there is no point.
 */
export function areaNear(points: readonly Reach[], cell: number): object | null {
  const rows = cellsByRow(points, cell);
  if (rows.size === 0) return null;
  const polygons = [...rows.keys()].sort((a, b) => a - b)
    .flatMap(j => rowRectangles(j, [...rows.get(j)!].sort((a, b) => a - b), cell));
  return { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } };
}

/**
 * Cut `area` out of the file `from` into `<to>.osm.pbf`, and answer that file.
 * The strategy `smart` reads `from` three times, and keeps whole a way that runs
 * past the area and a multipolygon that reaches into it.
 */
export async function extractArea(from: string, area: object, to: string, options: { strategy: string; signal: AbortSignal }): Promise<string> {
  await writeFile(`${to}.geojson`, JSON.stringify(area));
  const cut = `${to}.osm.pbf`;
  await runTool(OSMIUM, ['extract', '-p', `${to}.geojson`, '-s', options.strategy, from, '-o', cut, OSMIUM_OUTPUT, '--overwrite'], { signal: options.signal });
  return cut;
}
