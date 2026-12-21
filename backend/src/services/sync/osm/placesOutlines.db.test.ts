import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { readPartOutlines } from './partOutlines.js';
import { readPlacesOutlines } from './placesOutlines.js';

/**
 * The outlines of the places a run moved, read from the OpenStreetMap layer in
 * place as a step after the run (#3293), against PostgreSQL.
 *
 * Shaped on the case that found it: Britz's Hufeisensiedlung, a part of the
 * Berlin Modernism Housing Estates whose own area the layer holds by its item
 * (way 256541563, Q644490) 4 m from its point, and which held no outline
 * until the layer's next build. Beside it in its site, Weiße Stadt in an area
 * tagged with the site's number. Another serial site's part beside an area
 * carrying its item, and two sites that are not serial, each in an area
 * tagged with its number, of which the run moved one; and two streets whose
 * carriageways carry their items, of which the run admitted one. Fixture numbers, items
 * and coordinates near the real ones; everything is deleted before and after,
 * the dependants cascade.
 */

const BERLIN = 97300;
const BRITZ = 97301;
const WEISSE = 97302;
const OTHER_SITE = 97310;
const OTHER_PART = 97311;
const MOVED_SITE = 97320;
const STILL_SITE = 97330;
const NEW_STREET = 97340;
const STILL_STREET = 97341;
const PLACES = [BERLIN, BRITZ, WEISSE, OTHER_SITE, OTHER_PART, MOVED_SITE, STILL_SITE, NEW_STREET, STILL_STREET];
const AT = new Date('2026-12-14T00:00:00Z');

/** The layer's tables emptied, as every spec with a layer of its own starts and ends (`docs/tech/development-guide.md`). */
async function clear(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

const at = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

/** A site on the list under its own number. */
async function site(id: number, lon: number, lat: number): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at(lon, lat)})`, [id, `Site fixture ${id}`]);
  await pool.query(
    `WITH r AS (
       INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1
       RETURNING id)
     INSERT INTO record_heritage_inscriptions (record_id, area_ha) SELECT id, 100 FROM r`,
    [id, String(id)],
  );
}

/** A part of `whole` the list places at `lon`, `lat` under `reference`, carrying `item` where given. */
async function part(id: number, whole: number, reference: string, lon: number, lat: number, item?: string): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at(lon, lat)})`, [id, `Part fixture ${id}`]);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, reported_name, reported_location)
     VALUES ($1, $2, 10, $3, $4, $5, ${at(lon, lat)})`,
    [id, whole, reference, item ? [item] : null, `Part fixture ${id}`],
  );
}

/** The list moves the part to `lon`, `lat`, as a World Heritage run writes its line and the part follows it. */
async function moveOnTheList(id: number, lon: number, lat: number): Promise<void> {
  await pool.query(`UPDATE source_records SET reported_location = ${at(lon, lat)} WHERE experience_id = $1 AND source_id = 10`, [id]);
  await pool.query(`UPDATE experiences SET location = ${at(lon, lat)} WHERE id = $1`, [id]);
}

/** A street Squares & streets admits under `item`, standing at `lon`, `lat`. */
async function street(id: number, item: string, lon: number, lat: number): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at(lon, lat)})`, [id, `Street fixture ${id}`]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $2, 'street', 'auto', NOW(), ${at(lon, lat)} FROM experience_sources s WHERE s.id = 9`,
    [id, item],
  );
}

/** The places whose records hold a line. */
const linedBy = async () => (await pool.query<{ experience_id: number }>(
  `SELECT experience_id FROM record_geometries WHERE experience_id = ANY($1::int[]) AND role = 'line' ORDER BY experience_id`, [PLACES],
)).rows.map(row => row.experience_id);

async function object(id: number, tags: Record<string, string>, wkt: string): Promise<void> {
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))',
    ['W', id, tags, tags.wikidata ?? null, wkt],
  );
}

/** A square polygon `metres` from its centre each way, as WKT. */
function square(lon: number, lat: number, metres: number): string {
  const dlat = metres / 111_320;
  const dlon = dlat / Math.cos(lat * Math.PI / 180);
  return `POLYGON((${lon - dlon} ${lat - dlat}, ${lon + dlon} ${lat - dlat}, ${lon + dlon} ${lat + dlat}, ${lon - dlon} ${lat + dlat}, ${lon - dlon} ${lat - dlat}))`;
}

/** The layer swapped in, current to `AT`. */
async function swappedIn(): Promise<void> {
  const build = (await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id",
  )).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261214.osm.pbf', $2::date, $2, 6, 0, NULL)`,
    [build, AT],
  );
}

/** The outline each fixture place's records hold: the objects it was read from, the tag that made it count, and when. */
const outlines = async () => (await pool.query<{ experience_id: number; object_refs: string[]; tag_read: string | null; read_at: Date }>(
  `SELECT experience_id, object_refs, tag_read, read_at FROM record_geometries
    WHERE experience_id = ANY($1::int[]) AND role = 'outline' ORDER BY experience_id`, [PLACES],
)).rows;

const heldBy = async () => (await outlines()).map(row => row.experience_id);

beforeEach(async () => {
  await clear();
  await site(BERLIN, 13.40, 52.50);
  // Britz first stands 3 km from its own area, past the kilometre an item's area may lie from its part.
  await part(BRITZ, BERLIN, '97300-003', 13.45, 52.42, 'Q97301001');
  await part(WEISSE, BERLIN, '97300-001', 13.30, 52.57);
  await object(97300001, { landuse: 'residential', wikidata: 'Q97301001' }, square(13.4501, 52.45, 300));
  await object(97300002, { 'ref:whc': '97300', landuse: 'residential' }, square(13.30, 52.57, 150));

  await site(OTHER_SITE, 6.64, 49.75);
  await part(OTHER_PART, OTHER_SITE, '97310-001', 6.64, 49.75, 'Q97311001');
  await object(97300011, { building: 'church', wikidata: 'Q97311001' }, square(6.6401, 49.75, 30));

  await site(MOVED_SITE, 77.185, 28.5245);
  await object(97300021, { 'ref:whc': '97320', historic: 'yes' }, square(77.185, 28.5245, 200));
  await site(STILL_SITE, 2.29, 48.86);
  await object(97300031, { 'ref:whc': '97330', historic: 'yes' }, square(2.29, 48.86, 200));

  await swappedIn();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the outlines of the places a run moved, read after the run (#3293)', () => {
  it("outlines a part the run moved beside its own area, and its site's other parts with it", async () => {
    expect(await readPlacesOutlines([BRITZ])).toEqual({ sites: [], parts: [WEISSE], lines: [], placed: [WEISSE] });
    expect(await heldBy()).toEqual([WEISSE]);

    // The list's point moves 4 m from the area carrying Britz's item: the next run's read gives it that area.
    await moveOnTheList(BRITZ, 13.4501, 52.4527);
    const read = await readPlacesOutlines([BRITZ]);
    expect(read).toEqual({ sites: [], parts: [BRITZ], lines: [], placed: [BRITZ] });
    expect((await outlines()).find(row => row.experience_id === BRITZ))
      .toEqual({ experience_id: BRITZ, object_refs: ['way/97300001'], tag_read: 'wikidata=Q97301001', read_at: AT });
  });

  it('reads nothing where no layer was swapped in, whatever objects its table holds', async () => {
    await pool.query('TRUNCATE osm_layer_builds');
    await moveOnTheList(BRITZ, 13.4501, 52.4527);
    expect(await readPlacesOutlines([BRITZ, MOVED_SITE])).toBeNull();
    expect(await heldBy()).toEqual([]);
  });

  it('outlines a site that is not serial among the places, and no other', async () => {
    expect(await readPlacesOutlines([MOVED_SITE])).toEqual({ sites: [MOVED_SITE], parts: [], lines: [], placed: [MOVED_SITE] });
    expect(await heldBy()).toEqual([MOVED_SITE]);
  });

  it('reads no place the run did not move: its outline stays the one the layer build read', async () => {
    await readPartOutlines(AT);
    expect(await heldBy()).toContain(OTHER_PART);
    // The layer loses the other site's object: only that site's own read would take its outline away.
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 97300011');

    await moveOnTheList(BRITZ, 13.4501, 52.4527);
    const read = await readPlacesOutlines([BRITZ]);

    expect(read?.parts).not.toContain(OTHER_PART);
    expect(read?.placed).not.toContain(OTHER_PART);
    expect(await heldBy()).toEqual([BRITZ, WEISSE, OTHER_PART]);
    expect(await heldBy()).not.toContain(STILL_SITE);

    // Asked about the other part itself, the read takes its outline away.
    expect((await readPlacesOutlines([OTHER_PART]))?.parts).toEqual([OTHER_PART]);
    expect(await heldBy()).not.toContain(OTHER_PART);
  });

  it('lines a street the run admitted, by the rules the layer was cut by, and reads no untouched street', async () => {
    // Two streets whose carriageways the layer keeps whole, each carrying its item.
    await street(NEW_STREET, 'Q97340001', 13.39, 52.52);
    await object(97300041, { highway: 'residential', wikidata: 'Q97340001' }, 'LINESTRING(13.388 52.52, 13.392 52.52)');
    await street(STILL_STREET, 'Q97341001', 13.41, 52.52);
    await object(97300042, { highway: 'residential', wikidata: 'Q97341001' }, 'LINESTRING(13.408 52.52, 13.412 52.52)');

    const read = await readPlacesOutlines([NEW_STREET]);
    expect(read).toEqual({ sites: [], parts: [], lines: [NEW_STREET], placed: [NEW_STREET] });
    expect(await linedBy()).toEqual([NEW_STREET]);
    const shown = await pool.query<{ shape: string; refs: string[] }>(
      `SELECT e.shape, g.object_refs AS refs FROM experiences e JOIN record_geometries g ON g.experience_id = e.id AND g.role = 'line'
        WHERE e.id = $1`, [NEW_STREET],
    );
    expect(shown.rows).toEqual([{ shape: 'line', refs: ['way/97300041'] }]);
  });
});
