import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { linedItems, placedByLines, writeLines } from './pathWriter.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';

/**
 * A place's line read from the OpenStreetMap layer (ADR-0212), against
 * PostgreSQL: which of the layer's objects carrying a bridge's item make its
 * line, held on the bridge's record (ADR-0232 decision 2), what a curator's
 * claim keeps, and where the line then places the bridge (ADR-0207).
 *
 * The fixture is a world view of its own: a root (9831) over two one-degree
 * leaves side by side, A (9832) and B (9833). A bridge (9834) stands at the
 * western end of a crossing from A into B, as the Øresund Bridge runs from
 * Denmark into Sweden; its item is carried by a motorway, the bridge's own
 * outline, a train route, a pipeline laid along the crossing into B's far
 * side, the lake behind it, a road of the same item 6.7 km away and a bridge
 * relation naming the river that passes under it; once it is a ruin
 * Archaeology also admits. A dam (9835) and a tunnel
 * (9836) waiting for a curator sit beside it, the tunnel refused. Fixture items,
 * not real ones. Everything is deleted before and after; the dependants
 * cascade.
 */

const WORLD_VIEW = 9830;
const ROOT = 9831;
const LEAF_A = 9832;
const LEAF_B = 9833;
const BRIDGE = 9834;
const DAM = 9835;
const TUNNEL = 9836;
const PLACES = [BRIDGE, DAM, TUNNEL];
const ITEM = (place: number) => `Q${place}001`;
const AT = new Date('2026-11-14T00:00:00Z');

/** The objects of the fixture's layer, ids 98340001 up. */
const OBJECTS: Array<[string, number, Record<string, string>, string]> = [
  ['W', 98340001, { highway: 'motorway' }, 'LINESTRING(10.44 50, 10.5 50)'],
  ['W', 98340002, { man_made: 'bridge' }, 'POLYGON((10.5 49.999, 10.56 49.999, 10.56 50.001, 10.5 50.001, 10.5 49.999))'],
  ['R', 98340003, { type: 'route', route: 'train' }, 'GEOMETRYCOLLECTION(LINESTRING(10.44 50.002, 10.56 50.002), POINT(10.45 50.002))'],
  ['W', 98340004, { man_made: 'pipeline' }, 'LINESTRING(10.44 50.003, 11.4 50.003)'],
  ['R', 98340005, { type: 'multipolygon', natural: 'water' }, 'MULTIPOLYGON(((10.3 50.01, 10.43 50.01, 10.43 50.03, 10.3 50.03, 10.3 50.01)))'],
  ['W', 98340006, { highway: 'primary' }, 'LINESTRING(10.45 50.06, 10.46 50.06)'],
  ['R', 98340007, { type: 'bridge' }, 'GEOMETRYCOLLECTION(LINESTRING(10.44 50, 10.5 50), LINESTRING(10.47 49.6, 10.47 50.4))'],
];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

let sourceId = 0;

/** A place of Bridges & engineering marvels standing at its coordinate, its record offered or waiting. */
async function bridge(id: number, lon: number, lat: number, state: 'auto' | 'pending'): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, `A crossing (line fixture ${id})`, lon, lat],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $3::text, CASE WHEN $3::text = 'auto' THEN NOW() END FROM experience_sources s WHERE s.id = $4`,
    [id, ITEM(id), state, sourceId],
  );
}

/** Lay the fixture's objects into the layer, every one carrying the item of `place`. */
async function layer(place: number, objects = OBJECTS): Promise<void> {
  for (const [type, id, tags, wkt] of objects) {
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))`,
      [type, id, { ...tags, wikidata: ITEM(place) }, ITEM(place), wkt],
    );
  }
}

interface Line { refs: string[] | null; at: Date | null; missing: boolean | null; metres: number | null }

/** The line the bridge's record holds (the objects, the layer it was read from, whether they are gone), and the one it shows. */
async function line(id: number): Promise<Line> {
  const result = await pool.query<Line>(
    `SELECT g.object_refs AS refs, g.read_at AS at, CASE WHEN g.id IS NOT NULL THEN g.missing_since IS NOT NULL END AS missing,
            round(ST_Length(e.path::geography))::int AS metres
       FROM experiences e
       LEFT JOIN (record_geometries g JOIN ${MEMBERSHIPS} r ON r.id = g.record_id AND r.source_id = $2)
              ON g.experience_id = e.id AND g.role = 'line'
      WHERE e.id = $1`,
    [id, sourceId],
  );
  return result.rows[0];
}

const NO_LINE: Line = { refs: null, at: null, missing: null, metres: null };

/** The bridge's regions in the fixture's world view. */
const regions = async () => (await pool.query<{ region_id: number }>(
  `SELECT er.region_id FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.world_view_id = $2
    WHERE er.experience_id = $1 ORDER BY er.region_id`, [BRIDGE, WORLD_VIEW],
)).rows.map(row => row.region_id);

const written = async () => {
  const lines = await writeLines(sourceId, AT);
  return lines.changed.filter(id => PLACES.includes(id));
};

beforeEach(async () => {
  await clear();
  const source = await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Bridges & engineering marvels'`);
  expect(source.rowCount).toBe(1);
  sourceId = source.rows[0].id;
  await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Line fixture', false)`, [WORLD_VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
       ($1, $4, 'Root', NULL, false, NULL),
       ($2, $4, 'Leaf A', $1, true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326))),
       ($3, $4, 'Leaf B', $1, true, ST_Multi(ST_MakeEnvelope(10.5, 49.5, 11.5, 50.5, 4326)))`,
    [ROOT, LEAF_A, LEAF_B, WORLD_VIEW],
  );
  await bridge(BRIDGE, 10.45, 50.0, 'auto');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a bridge's line from the OpenStreetMap layer (ADR-0212)", () => {
  it("draws the line from the objects that are the structure, near its point, an area by its outer ring", async () => {
    await layer(BRIDGE);

    expect(await written()).toEqual([BRIDGE]);
    // The motorway (4.3 km), the bridge's outline (2 x 4.3 km and its two
    // ends) and the route (8.6 km); not the pipeline, the lake, the far road
    // or the bridge relation's river.
    expect(await line(BRIDGE)).toEqual({
      refs: ['relation/98340003', 'way/98340001', 'way/98340002'], at: AT, missing: false, metres: 21953,
    });
  });

  it('places the bridge in every leaf its line crosses, as the Øresund Bridge is in Denmark and Sweden', async () => {
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);
    expect(await regions()).toEqual([ROOT, LEAF_A]);

    await layer(BRIDGE);
    await written();
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);

    expect(await regions()).toEqual([ROOT, LEAF_A, LEAF_B]);
  });

  it('names for placement every place a line decides, and one whose line is gone until it is placed again', async () => {
    await layer(BRIDGE);
    await written();
    expect(await placedByLines()).toContain(BRIDGE);
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);
    expect(await regions()).toEqual([ROOT, LEAF_A, LEAF_B]);

    // The objects go: the line goes, and its regions stay until the place is placed again.
    await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');
    await written();
    expect(await placedByLines()).toContain(BRIDGE);
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);
    expect(await regions()).toEqual([ROOT, LEAF_A]);
    expect(await placedByLines()).not.toContain(BRIDGE);
  });

  it('names a place a line put only in its nearest leaf, once the line is gone, until it is placed again', async () => {
    // As the Hong Kong–Zhuhai–Macau Bridge, in Hong Kong only by an end's nearest leaf.
    await pool.query(
      `INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'nearest')`, [BRIDGE, LEAF_B],
    );
    expect(await placedByLines()).toContain(BRIDGE);
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);
    expect(await regions()).toEqual([ROOT, LEAF_A]);
    expect(await placedByLines()).not.toContain(BRIDGE);
  });

  it('answers a line only when it changed, and stamps the layer it was read from', async () => {
    await layer(BRIDGE);
    await written();

    const later = new Date('2026-11-15T00:00:00Z');
    const again = await writeLines(sourceId, later);
    expect(again.changed.filter(id => PLACES.includes(id))).toEqual([]);
    expect((await line(BRIDGE)).at).toEqual(later);
  });

  it('takes the line away from a place whose objects are gone, or that its kind refuses', async () => {
    await layer(BRIDGE);
    await written();
    await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');

    expect(await written()).toEqual([BRIDGE]);
    expect(await line(BRIDGE)).toEqual(NO_LINE);

    await layer(BRIDGE);
    await written();
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1`, [BRIDGE]);
    expect(await written()).toEqual([BRIDGE]);
    expect(await line(BRIDGE)).toEqual(NO_LINE);
  });

  it('draws the line of a place waiting for a curator, so its card shows the crossing (ADR-0235)', async () => {
    await bridge(DAM, 10.45, 50.0, 'pending');
    await layer(DAM, OBJECTS.slice(0, 1).map(([t, id, tags, wkt]) => [t, id + 100, tags, wkt]));

    expect(await written()).toEqual([DAM]);
    expect(await line(DAM)).toMatchObject({ refs: ['way/98340101'], missing: false });
    expect(await linedItems(sourceId)).toEqual(expect.arrayContaining([ITEM(DAM), ITEM(BRIDGE)]));
  });

  it('draws no line for a waiting place its kind refuses, and keeps none of its objects whole', async () => {
    await bridge(TUNNEL, 10.45, 50.0, 'pending');
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1`, [TUNNEL]);
    await layer(TUNNEL, OBJECTS.slice(0, 1).map(([t, id, tags, wkt]) => [t, id + 200, tags, wkt]));

    expect(await written()).toEqual([]);
    expect(await line(TUNNEL)).toEqual(NO_LINE);
    expect(await linedItems(sourceId)).not.toContain(ITEM(TUNNEL));
    expect(await linedItems(sourceId)).toContain(ITEM(BRIDGE));
  });

  it('keeps the line of a refused bridge while another kind admits its place, and loses it once none does (ADR-0236)', async () => {
    // Pons Cestius' shape: a crossing Archaeology also admits.
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9834002', 'site', 'auto', NOW() FROM experience_sources s WHERE s.id = 5`,
      [BRIDGE],
    );
    await layer(BRIDGE);
    await written();
    const read = await line(BRIDGE);

    // Refused as a bridge: read for no line and kept whole for none, its line kept as last read.
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1 AND source_id = $2`, [BRIDGE, sourceId]);
    await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');
    expect(await written()).toEqual([]);
    expect(await line(BRIDGE)).toEqual(read);
    expect(await linedItems(sourceId)).not.toContain(ITEM(BRIDGE));

    // Archaeology refuses it too: no kind admits the place, and the line goes.
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1 AND source_id = 5`, [BRIDGE]);
    expect(await written()).toEqual([BRIDGE]);
    expect(await line(BRIDGE)).toEqual(NO_LINE);
  });

  it("keeps the line a place shows under a curator's claim once its objects are gone, marked missing (ADR-0146 decision 4)", async () => {
    await layer(BRIDGE);
    await written();
    await pool.query(`UPDATE experiences SET curated_fields = '{path}' WHERE id = $1`, [BRIDGE]);
    await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');

    // Nothing the place shows changed, so nothing is placed again.
    expect(await written()).toEqual([]);
    expect(await line(BRIDGE)).toEqual({
      refs: ['relation/98340003', 'way/98340001', 'way/98340002'], at: AT, missing: true, metres: 21953,
    });

    // The objects come back: the line is no longer missing, and stays the one the curator kept.
    await layer(BRIDGE, OBJECTS.slice(0, 1));
    expect(await written()).toEqual([]);
    expect(await line(BRIDGE)).toMatchObject({ missing: false, metres: 21953 });
  });
});

describe("a run's read of some places' lines (#3293)", () => {
  it('writes the line of the places named alone, as the build draws it, and reads no untouched crossing', async () => {
    await bridge(DAM, 10.45, 50.0, 'pending');
    await layer(BRIDGE);
    await layer(DAM, OBJECTS.slice(0, 1).map(([t, id, tags, wkt]) => [t, id + 100, tags, wkt]));

    const kept = await writeLines(sourceId, AT, [DAM]);
    expect(kept.changed).toEqual([DAM]);
    expect(await line(DAM)).toMatchObject({ refs: ['way/98340101'], missing: false });
    // The bridge's objects are in the layer, but the run did not touch it.
    expect(await line(BRIDGE)).toEqual(NO_LINE);
  });

  it('takes away no line of a place outside them, even one whose objects are gone', async () => {
    await bridge(DAM, 10.45, 50.0, 'pending');
    await layer(BRIDGE);
    await written();
    await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98340001 AND 98349999');

    expect((await writeLines(sourceId, AT, [DAM])).changed).toEqual([]);
    expect((await line(BRIDGE)).refs).toEqual(['relation/98340003', 'way/98340001', 'way/98340002']);
    expect((await writeLines(sourceId, AT, [BRIDGE])).changed).toEqual([BRIDGE]);
    expect(await line(BRIDGE)).toEqual(NO_LINE);
  });
});
