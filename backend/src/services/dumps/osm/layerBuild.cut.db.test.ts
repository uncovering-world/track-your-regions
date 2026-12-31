import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
 * The OpenStreetMap layer's build on a cut of the real planet (#2077): the
 * current planet as kept on 2026-12-13, cut with `osmium getid -r` to five
 * objects and every node and member they are drawn from (`cuts/README.md`).
 * The real osmium cuts the layer from it and the real osm2pgsql loads it
 * through the flex style; nothing is stood in, and the host is asked nothing,
 * since the planet is taken as it is kept (`asKept`).
 *
 * The catalogue names the five, as a curator's link does
 * (`metadata.osm.object`): Cologne Cathedral (a way), the Roman Baths in Bath
 * (a relation, with the way of the King's and Queen's Baths), the Arles
 * Amphitheatre (a relation) and the Ancient City of Aleppo (a node).
 */

const CUT = join(import.meta.dirname, '..', 'cuts', 'osm', 'planet-current-20261213.osm.pbf');
const EXPECTED = join(import.meta.dirname, '..', 'cuts', 'osm-layer.expected.json');

/** The places that name the cut's objects, deleted before and after. */
const NAMED: Array<{ id: number; name: string; object: string; lon: number; lat: number }> = [
  { id: 9240, name: 'Cologne Cathedral', object: 'way/4532022', lon: 6.9581, lat: 50.9413 },
  { id: 9241, name: 'Roman Baths', object: 'relation/2617911', lon: -2.3596, lat: 51.3810 },
  { id: 9242, name: "King's and Queen's Baths", object: 'way/500279537', lon: -2.3594, lat: 51.3812 },
  { id: 9243, name: 'Arles Amphitheatre', object: 'relation/3371341', lon: 4.6312, lat: 43.6778 },
  { id: 9244, name: 'Ancient City of Aleppo', object: 'node/13342469527', lon: 37.1631, lat: 36.1995 },
];

/** The directory the build keeps its planet in: never the committed cut. */
let dumpsDir = '';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [NAMED.map(place => place.id)]);
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query('DROP TABLE IF EXISTS workbench.osm_objects_next, workbench.osm2pgsql_properties');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

beforeAll(async () => {
  await clear();
  for (const place of NAMED) {
    await pool.query(
      `INSERT INTO experiences (id, name, location, metadata)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326), jsonb_build_object('osm', jsonb_build_object('object', $5::text)))`,
      [place.id, place.name, place.lon, place.lat, place.object],
    );
  }
  dumpsDir = await mkdtemp(join(tmpdir(), 'osm-cut-'));
  await copyFile(CUT, join(dumpsDir, CURRENT_PLANET));
  await writeFile(join(dumpsDir, 'planet-current.state.json'),
    JSON.stringify({ sequence: 5205, timestamp: '2026-12-13T00:00:00.000Z', base: 'planet-261019.osm.pbf' }));
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('updateLayer on a cut of the real planet (#2077)', () => {
  it('keeps every object the catalogue names, drawn whole from the nodes and members it carries', async () => {
    const buildId = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'running') RETURNING id`,
    )).rows[0].id;
    const notes: string[] = [];
    await updateLayer({
      buildId, dumpsDir, asKept: true, signal: new AbortController().signal,
      onPhase: () => undefined, onNote: note => notes.push(note),
    });

    const expected = JSON.parse(await readFile(EXPECTED, 'utf8'));
    // What a traveller would check on the ground: the object, its item and
    // name, its shape, a point on it and how much ground it covers.
    const objects = await pool.query(
      `SELECT o.osm_type, o.osm_id::text AS osm_id, o.wikidata, o.tags ->> 'name' AS name, GeometryType(o.geom) AS shape,
              round(ST_X(ST_PointOnSurface(o.geom))::numeric, 4)::float8 AS lon,
              round(ST_Y(ST_PointOnSurface(o.geom))::numeric, 4)::float8 AS lat,
              round(ST_Area(o.geom::geography))::int AS area_m2
         FROM osm_objects o ORDER BY o.osm_type, o.osm_id`,
    );
    expect(objects.rows).toEqual(expected.objects);
    expect(notes).toEqual(expected.notes);
  });
});
