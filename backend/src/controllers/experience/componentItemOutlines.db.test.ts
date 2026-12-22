import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { outlinesSettled } from '../../services/sync/osm/outlinesAfterCommit.js';
import { readPlacesOutlines } from '../../services/sync/osm/placesOutlines.js';
import { answerComponentItemsUnderLock } from './componentItemController.js';

/**
 * The outline a curator's answer about a part's item asks for (#3293),
 * against PostgreSQL: read from the OpenStreetMap layer in place once the
 * answer has committed (`outlinesAfterCommit.ts`).
 *
 * Shaped on the answer that found it: on 2026-12-15 a curator confirmed
 * Q644490 for Britz's Hufeisensiedlung, a part of the Berlin Modernism Housing
 * Estates standing 4 m from the area OpenStreetMap tags with that item (way
 * 256541563), and the part held no outline until the layer's next build. Here
 * a site whose parts the run wrote from its list, one 4 m from a layer area
 * carrying the item a curator confirms; and the same candidate turned down,
 * which reads nothing. Everything is deleted before and after, the dependants
 * cascade, and the layer's tables are emptied as every spec with a layer of
 * its own does (`docs/tech/development-guide.md`).
 */

// The read itself, watched: which places the answer asks it for.
vi.mock('../../services/sync/osm/placesOutlines.js', async original => {
  const real = await original<typeof import('../../services/sync/osm/placesOutlines.js')>();
  return { ...real, readPlacesOutlines: vi.fn(real.readPlacesOutlines) };
});

const SITE = 97340;
const ITEM = 'Q97340003';
const AREA = 97340001;
const CURATOR = '00000000-0000-4000-8000-000000097340';
const AT = new Date('2026-12-14T00:00:00Z');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [SITE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A square polygon `metres` from its centre each way, as WKT. */
function square(lon: number, lat: number, metres: number): string {
  const dlat = metres / 111_320;
  const dlon = dlat / Math.cos(lat * Math.PI / 180);
  return `POLYGON((${lon - dlon} ${lat - dlat}, ${lon + dlon} ${lat - dlat}, ${lon + dlon} ${lat + dlat}, ${lon - dlon} ${lat + dlat}, ${lon - dlon} ${lat - dlat}))`;
}

let curatorId = 0;
let part = 0;
let record = 0;
let proposal = 0;

beforeEach(async () => {
  vi.mocked(readPlacesOutlines).mockClear();
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Housing estates fixture', ST_SetSRID(ST_MakePoint(13.45, 52.40), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [SITE, String(SITE)],
  );
  // Two lines, so each is a part of the site; the answered one's point 4 m
  // north of the area's edge, 300 m from its centre, the other 20 km off.
  await writeComponentLines(SITE, [
    { name: 'Weisse Stadt fixture', ref: '97340-001', lon: 13.30, lat: 52.57 },
    { name: 'Hufeisensiedlung fixture', ref: '97340-003', lon: 13.45, lat: 52.40 + 304 / 111_320 },
  ], { sourceId: 1, syncLogId: null });
  ({ part, record } = (await pool.query<{ part: number; record: number }>(
    `SELECT experience_id AS part, id AS record FROM source_records WHERE whole_id = $1 AND external_id = '97340-003'`, [SITE],
  )).rows[0]);
  proposal = (await pool.query<{ id: number }>(
    `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
     VALUES ($1, $2, 'Hufeisensiedlung', 4, 1, false, 'part_of') RETURNING id`, [record, ITEM],
  )).rows[0].id;

  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))',
    ['W', AREA, { landuse: 'residential', wikidata: ITEM }, ITEM, square(13.45, 52.40, 300)],
  );
  const build = (await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id",
  )).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261214.osm.pbf', $2::date, $2, 1, 0, NULL)`,
    [build, AT],
  );
});

afterAll(async () => {
  await outlinesSettled();
  await clear();
  await pool.end();
});

const outline = async () => (await pool.query<{ object_refs: string[]; tag_read: string | null }>(
  `SELECT object_refs, tag_read FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [part],
)).rows;

describe("the outline a curator's answer about a part's item asks for (#3293)", () => {
  it('outlines the part a curator gives its item, from the area 4 m off carrying it, once the answer is out', async () => {
    expect(await outline()).toEqual([]);

    const answered = await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId: record, item: ITEM, answer: 'accepted' }], new Map());
    expect(answered.result).toMatchObject({ accepted: 1, refused: 0 });
    await outlinesSettled();

    expect(readPlacesOutlines).toHaveBeenCalledWith([part], expect.anything());
    expect(await outline()).toEqual([{ object_refs: [`way/${AREA}`], tag_read: `wikidata=${ITEM}` }]);
  });

  it('reads nothing for an answer that turns the item down', async () => {
    const answered = await answerComponentItemsUnderLock(SITE, curatorId, null, [{ recordId: record, item: ITEM, answer: 'refused' }], new Map());
    expect(answered.result).toMatchObject({ accepted: 0, refused: 1 });
    expect((await pool.query('SELECT answer FROM experience_component_item_proposals WHERE id = $1', [proposal])).rows[0].answer).toBe('refused');
    await outlinesSettled();

    expect(readPlacesOutlines).not.toHaveBeenCalled();
    expect(await outline()).toEqual([]);
  });
});
