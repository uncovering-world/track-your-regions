import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { ruinsTaggedInLayer } from './ruinsTagged.js';

/**
 * The items an OpenStreetMap object tags a ruin (#3135, ADR-0267 decision 4),
 * against PostgreSQL, on the tags the layer holds for real places: St.
 * Nicholas Church in Hamburg (Q425622), `historic=church` with `ruins=yes`;
 * the Genbaku Dome (Q231140), `building=ruins`; Fountains Abbey (Q540237),
 * `historic=ruins`; the Church of Our Lady in Dresden (Q157229), a church; and
 * constructed objects for `ruins=no` and a `ruins:*` key. The layer's tables
 * are emptied before and after, and hold the spec's objects and build alone.
 */

const ST_NICHOLAS = 'Q425622';
const GENBAKU = 'Q231140';
const FOUNTAINS = 'Q540237';
const DRESDEN = 'Q157229';
const SAID_NOT = 'Q100000101';
const LIFECYCLE = 'Q100000102';
const IDS = [9_100_000_101, 9_100_000_102, 9_100_000_103, 9_100_000_104, 9_100_000_105, 9_100_000_106];
let build = 0;

const object = (id: number, qid: string, tags: Record<string, string>) => pool.query(
  "INSERT INTO osm_objects VALUES ('W', $1, $2, $3, NULL, ST_GeomFromText('POINT(10 53.5)', 4326))", [id, { ...tags, wikidata: qid }, qid],
);

async function wipeBuild(): Promise<void> {
  if (!build) return;
  await pool.query('DELETE FROM osm_layer_builds WHERE build_id = $1', [build]);
  await pool.query('DELETE FROM dump_builds WHERE id = $1', [build]);
  build = 0;
}

/** The layer emptied whole, as every spec that asks what is read with no layer in place starts (development-guide.md § Tests that need a database). */
async function wipe(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  build = 0;
}

async function buildLayer(): Promise<void> {
  build = (await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id")).rows[0].id;
  await pool.query(
    "INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn) VALUES ($1, 'planet-261102.osm.pbf', now()::date, now(), 6, 0, NULL)",
    [build],
  );
}

beforeAll(async () => {
  await wipe();
  await object(IDS[0], ST_NICHOLAS, { historic: 'church', ruins: 'yes' });
  await object(IDS[1], GENBAKU, { building: 'ruins' });
  await object(IDS[2], FOUNTAINS, { historic: 'ruins' });
  await object(IDS[3], DRESDEN, { historic: 'church', building: 'church' });
  // A mapper saying the opposite, and OpenStreetMap's lifecycle prefix for what a feature was before it fell.
  await object(IDS[4], SAID_NOT, { historic: 'castle', ruins: 'no' });
  await object(IDS[5], LIFECYCLE, { 'ruins:building': 'church' });
  await buildLayer();
});

afterAll(async () => {
  await wipe();
  await pool.end();
});

describe('the items an OpenStreetMap object tags a ruin (#3135)', () => {
  it('reads historic=ruins, building=ruins, ruins other than no and a ruins: key, and nothing else', async () => {
    const asked = [ST_NICHOLAS, GENBAKU, FOUNTAINS, DRESDEN, SAID_NOT, LIFECYCLE, 'Q1', 'not an item'];
    expect(await ruinsTaggedInLayer(asked)).toEqual(new Set([ST_NICHOLAS, GENBAKU, FOUNTAINS, LIFECYCLE]));
  });

  it('reads nothing where no layer is in place, so a run reports no view of the places\' ruins', async () => {
    await wipeBuild();
    try {
      expect(await ruinsTaggedInLayer([ST_NICHOLAS])).toBeNull();
    } finally {
      await buildLayer();
    }
  });
});
