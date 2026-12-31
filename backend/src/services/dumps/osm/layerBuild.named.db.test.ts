import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { updateLayer } from './layerBuild.js';
import { CURRENT_PLANET } from './planetCurrent.js';

/** This machine's own free room says nothing about the build under test (#3873). */
vi.mock('../localCopies.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../localCopies.js')>(),
  diskOf: async () => ({ device: 1, blocks: 1, bsize: 1, free: 500 * 1024 ** 3 }),
}));

/**
 * The outline of a place mapped away from its point (ADR-0357), from a planet
 * to the place's record: the real osmium and osm2pgsql cut and load the layer
 * through the flex style, and the build's own step reads it. The planet is
 * three places drawn by hand, each with a temple under its item and name about
 * 1.9 km north of the point its source gives. One item is also on a path from
 * the point, one on a group with a gate at the point, as Pura Lempuyang
 * Luhur's is: the layer holds both as a bare point far off, and the place
 * stays. The third has the temple alone and takes it.
 */

const PATH = 9327;
const GROUP = 9328;
const ALONE = 9329;
const PLACES = [PATH, GROUP, ALONE];
const ITEM = (id: number) => `Q${id}001`;
const NAME = 'Kloster Arnsburg';
const LAT = 47.2;
/** Where the place stands, each a tenth of a degree east of the last. */
const lonOf = (id: number) => 26 + (id - PATH) / 10;

const run = promisify(execFile);
let dumpsDir = '';

/** The planet in osmium's line format: a node, a way or a relation a line, in that order. */
function planet(): string {
  const at = 'v1 dV c1 t2026-12-01T00:00:00Z i1 ufixture';
  const nodes: string[] = [];
  const ways: string[] = [];
  const relations: string[] = [];
  const node = (lon: number, lat: number) => {
    nodes.push(`n${nodes.length + 1} ${at} T x${lon.toFixed(7)} y${lat.toFixed(7)}`);
    return `n${nodes.length}`;
  };
  const way = (tags: string, refs: string[]) => {
    ways.push(`w${ways.length + 1} ${at} T${tags} N${refs.join(',')}`);
    return `w${ways.length}`;
  };
  /** A building of some 40 m whose south-west corner is there. */
  const building = (tags: string, lon: number, lat: number) => {
    const corners = [node(lon, lat), node(lon + 0.0005, lat), node(lon + 0.0005, lat + 0.0004), node(lon, lat + 0.0004)];
    return way(tags, [...corners, corners[0]]);
  };
  for (const id of PLACES) {
    const item = `wikidata=${ITEM(id)},name=${NAME.replace(' ', '%20%')}`;
    const temple = building(`${item},amenity=place_of_worship`, lonOf(id), LAT + 0.0175);
    if (id === PATH) way(`${item},highway=path`, [node(lonOf(id), LAT), node(lonOf(id), LAT + 0.0153)]);
    if (id === GROUP) {
      const gate = building('amenity=place_of_worship,name=Gate', lonOf(id), LAT);
      relations.push(`r1 ${at} T${item},type=site M${temple}@,${gate}@`);
    }
  }
  return `${[...nodes, ...ways, ...relations].join('\n')}\n`;
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query('DROP TABLE IF EXISTS workbench.osm_objects_next, workbench.osm2pgsql_properties');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

beforeAll(async () => {
  await clear();
  for (const id of PLACES) {
    await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, NAME, lonOf(id), LAT]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                   reported_name, accepted_name, reported_location, accepted_location)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3, $3, p, p
         FROM experience_sources s, ST_SetSRID(ST_MakePoint($4, $5), 4326) p WHERE s.id = 4`,
      [id, ITEM(id), NAME, lonOf(id), LAT],
    );
  }
  dumpsDir = await mkdtemp(join(tmpdir(), 'osm-named-'));
  await writeFile(join(dumpsDir, 'drawn.opl'), planet());
  await run('osmium', ['cat', join(dumpsDir, 'drawn.opl'), '-o', join(dumpsDir, CURRENT_PLANET)]);
  await writeFile(join(dumpsDir, 'planet-current.state.json'),
    JSON.stringify({ sequence: 5205, timestamp: '2026-12-13T00:00:00.000Z', base: 'planet-261019.osm.pbf' }));
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('the outline of a place mapped away from its point, from the planet (ADR-0357)', () => {
  it('takes the temple that stands alone, and none where a path or a group of the item may reach the point', async () => {
    const buildId = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'running') RETURNING id`,
    )).rows[0].id;
    await updateLayer({
      buildId, dumpsDir, asKept: true, signal: new AbortController().signal, onPhase: () => undefined, onNote: () => undefined,
    });

    // The layer keeps each temple whole, and the path and the group as a point far from where they start.
    const objects = await pool.query(
      `SELECT o.wikidata, o.osm_type, GeometryType(o.geom) AS shape,
              ST_Distance(o.geom::geography, r.reported_location::geography) > 250 AS away
         FROM osm_objects o JOIN source_records r ON r.external_id = o.wikidata
        WHERE r.experience_id = ANY($1::int[]) ORDER BY o.wikidata, shape`, [PLACES]);
    expect(objects.rows).toEqual([
      { wikidata: ITEM(PATH), osm_type: 'W', shape: 'POINT', away: true },
      { wikidata: ITEM(PATH), osm_type: 'W', shape: 'POLYGON', away: true },
      { wikidata: ITEM(GROUP), osm_type: 'R', shape: 'POINT', away: true },
      { wikidata: ITEM(GROUP), osm_type: 'W', shape: 'POLYGON', away: true },
      { wikidata: ITEM(ALONE), osm_type: 'W', shape: 'POLYGON', away: true },
    ]);

    const held = await pool.query<{ experience_id: number }>(
      `SELECT experience_id FROM record_geometries WHERE experience_id = ANY($1::int[]) AND role = 'outline'`, [PLACES]);
    expect(held.rows.map(row => row.experience_id)).toEqual([ALONE]);
  });
});
