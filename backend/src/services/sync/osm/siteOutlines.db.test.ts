import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { placedByOutlines, surfacedItems, writeSiteOutlines } from './siteOutlines.js';

/**
 * A World Heritage site's and a square's own outline, read from the
 * OpenStreetMap layer onto their records (ADR-0232 decision 2), against
 * PostgreSQL.
 *
 * The fixture is shaped on the real cases: a site whose area carries its
 * number (the Qutb complex's way, `ref:whc=233`) and whose component's area
 * carries the component's reference; a site whose number only a site relation
 * carries (Bremen's Town Hall and Roland's, its two buildings as members);
 * and a square drawn as a multipolygon carrying its item (Naqsh-e Jahan Square's), beside an area of
 * the same item in another city; and two squares waiting for a curator, one
 * of them refused, once with Archaeology admitting its place and once with no
 * kind admitting it. Fixture numbers and items, not real ones;
 * everything is deleted before and after, the dependants cascade.
 */

const SITE = 9850;
const GROUPED = 9851;
const SQUARE = 9852;
const WAITING = 9853;
const REFUSED = 9854;
const PLACES = [SITE, GROUPED, SQUARE, WAITING, REFUSED];
const WORLD_VIEW = 9850;
const REGION = 985001;
const AT = new Date('2026-11-30T00:00:00Z');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98500001 AND 98509999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

async function place(
  id: number, source: number, ref: string, type: string | null, lon: number, lat: number, state: 'auto' | 'pending' = 'auto',
): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, source, ref, `Outline fixture ${id}`, lon, lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $3, $5::text, CASE WHEN $5::text = 'auto' THEN NOW() END FROM experience_sources s WHERE s.id = $4`,
    [id, ref, type, source, state],
  );
}

async function object(type: string, id: number, tags: Record<string, string>, wkt: string): Promise<void> {
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))',
    [type, id, tags, tags.wikidata ?? null, wkt],
  );
}

/** The outline each fixture place's records hold: the objects it was read from and the tag that made it count. */
const outlines = async () => (await pool.query<{ experience_id: number; object_refs: string[]; tag_read: string | null }>(
  `SELECT experience_id, object_refs, tag_read FROM record_geometries
    WHERE experience_id = ANY($1::int[]) AND role = 'outline' ORDER BY experience_id`, [PLACES],
)).rows;

const square = (lon: number, lat: number, d: number) =>
  `POLYGON((${lon} ${lat}, ${lon + d} ${lat}, ${lon + d} ${lat + d}, ${lon} ${lat + d}, ${lon} ${lat}))`;

beforeEach(async () => {
  await clear();
  await place(SITE, 1, '9850', null, 77.185, 28.5245);
  await place(GROUPED, 1, '9851', null, 13.398, 52.5205);
  await place(SQUARE, 9, 'Q985200', 'square', 51.6776, 32.6575);
  await object('W', 98500001, { 'ref:whc': '9850', historic: 'yes' }, square(77.183, 28.523, 0.004));
  await object('W', 98500002, { 'ref:whc': '9850rev' }, square(77.19, 28.523, 0.002));
  await object('W', 98500003, { 'ref:whc': '9850-001' }, square(77.3, 28.6, 0.01));
  await object('R', 98500004, { type: 'site', 'ref:whc': '9851' }, 'GEOMETRYCOLLECTION(LINESTRING(13.39 52.52, 13.4 52.52, 13.4 52.522, 13.39 52.52))');
  await object('R', 98500005, { type: 'multipolygon', place: 'square', wikidata: 'Q985200' }, `MULTIPOLYGON(((51.676 32.654, 51.679 32.654, 51.679 32.661, 51.676 32.661, 51.676 32.654)))`);
  await object('W', 98500006, { amenity: 'parking', wikidata: 'Q985200' }, square(51.4, 32.4, 0.002));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a site's and a square's outline from the layer (ADR-0232 decision 2)", () => {
  it("reads a site's areas tagged with its number and an extension's, never a component's or a site relation", async () => {
    const written = await writeSiteOutlines(AT);
    expect(written.changed.filter(id => PLACES.includes(id))).toEqual([SITE, SQUARE]);
    expect(await outlines()).toEqual([
      { experience_id: SITE, object_refs: ['way/98500001', 'way/98500002'], tag_read: 'ref:whc=9850' },
      { experience_id: SQUARE, object_refs: ['relation/98500005'], tag_read: null },
    ]);
  });

  it("reads a square's own area near its point, not an area of its item in another city", async () => {
    await writeSiteOutlines(AT);
    const kept = await pool.query<{ near: boolean }>(
      `SELECT ST_DWithin(boundary::geography, ST_SetSRID(ST_MakePoint(51.6776, 32.6575), 4326)::geography, 10) AS near
         FROM experiences WHERE id = $1`, [SQUARE],
    );
    expect(kept.rows).toEqual([{ near: true }]);
    expect(await surfacedItems()).toContain('Q985200');
  });

  it("reads a square's area drawn as its line though it carries no item, as Nuremberg's Hauptmarkt (ADR-0233 decision 1)", async () => {
    // place=square, area=yes, found by its name within 1 km of the item's point (ADR-0194).
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, street_item, geom) VALUES ('W', 98500007, $1, 'Q985200', ST_GeomFromText($2, 4326))`,
      [{ place: 'square', area: 'yes' }, square(51.6765, 32.6565, 0.001)],
    );
    await writeSiteOutlines(AT);
    expect((await outlines()).find(row => row.experience_id === SQUARE)?.object_refs)
      .toEqual(['relation/98500005', 'way/98500007']);
  });

  it('answers a change only once, takes an outline away with its objects, and names every place holding one for placement', async () => {
    await writeSiteOutlines(AT);
    expect((await writeSiteOutlines(AT)).changed.filter(id => PLACES.includes(id))).toEqual([]);
    // Unchanged, and placed again all the same: a build stopped before placing them leaves them to the next.
    expect((await placedByOutlines()).filter(id => PLACES.includes(id))).toEqual([SITE, SQUARE]);

    await pool.query('DELETE FROM osm_objects WHERE osm_id IN (98500001, 98500002)');
    expect((await writeSiteOutlines(AT)).changed.filter(id => PLACES.includes(id))).toEqual([SITE]);
    expect((await outlines()).map(row => row.experience_id)).toEqual([SQUARE]);
    expect((await placedByOutlines()).filter(id => PLACES.includes(id))).toEqual([SQUARE]);
  });

  it("names a place that loses the list's outline and falls back to another source's, though it holds no layer outline", async () => {
    // Mount Carmel's shape: the list's caves shown ahead of Archaeology's park.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q985000', 'auto', NOW() FROM experience_sources s WHERE s.id = 5`,
      [SITE],
    );
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, $1, 'outline', ST_Multi(ST_GeomFromText($2, 4326)), '{way/98500099}', 'local', now()
         FROM source_records r WHERE r.experience_id = $1 AND r.source_id = 5`,
      [SITE, square(77.17, 28.51, 0.05)],
    );
    await writeSiteOutlines(AT);
    await pool.query('DELETE FROM osm_objects WHERE osm_id IN (98500001, 98500002)');
    const written = await writeSiteOutlines(AT);
    expect(written.changed).toContain(SITE);
    const shown = await pool.query<{ source_id: number }>(
      `SELECT r.source_id FROM experiences e JOIN record_geometries g ON g.id = e.boundary_view_id
         JOIN source_records r ON r.id = g.record_id WHERE e.id = $1`, [SITE],
    );
    expect(shown.rows).toEqual([{ source_id: 5 }]);
    // Named though it holds no layer outline and no outline placed it yet.
    expect(await placedByOutlines()).toContain(SITE);

    // Archaeology's outline gone too, the caves' regions still its own: named until a build places it.
    await pool.query(`INSERT INTO world_views (id, name, is_default, tile_version) VALUES ($1, 'Outline fixture', false, 0)`, [WORLD_VIEW]);
    await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Outline fixture region')`, [REGION, WORLD_VIEW]);
    await pool.query(`INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'area')`, [SITE, REGION]);
    await pool.query(`DELETE FROM record_geometries WHERE experience_id = $1`, [SITE]);
    expect((await pool.query('SELECT boundary FROM experiences WHERE id = $1', [SITE])).rows).toEqual([{ boundary: null }]);
    expect(await placedByOutlines()).toContain(SITE);
  });
});

describe("a square waiting for a curator, outlined for its card (ADR-0235)", () => {
  /** A waiting square and its area beside the fixture's, both carrying the waiting square's item. */
  const waiting = async (id: number, item: string, osmId: number) => {
    await place(id, 9, item, 'square', 13.3777, 52.5163, 'pending');
    await object('W', osmId, { place: 'square', wikidata: item }, square(13.3772, 52.5158, 0.001));
  };

  it("reads the outline of a square its kind admits though no curator has passed it, and keeps its item's objects whole", async () => {
    await waiting(WAITING, 'Q985300', 98500010);
    const written = await writeSiteOutlines(AT);
    expect(written.changed.filter(id => PLACES.includes(id))).toEqual([SITE, SQUARE, WAITING]);
    expect((await outlines()).find(row => row.experience_id === WAITING)?.object_refs).toEqual(['way/98500010']);
    expect((await pool.query('SELECT boundary IS NOT NULL AS outlined FROM experiences WHERE id = $1', [WAITING])).rows)
      .toEqual([{ outlined: true }]);
    expect(await surfacedItems()).toEqual(expect.arrayContaining(['Q985200', 'Q985300']));
  });

  it('reads none for a waiting square its kind refuses, and takes it away once a curator says no', async () => {
    await waiting(REFUSED, 'Q985400', 98500011);
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [REFUSED]);
    await writeSiteOutlines(AT);
    expect((await outlines()).map(row => row.experience_id)).not.toContain(REFUSED);
    expect(await surfacedItems()).not.toContain('Q985400');

    // Admitted and outlined while it waits; a curator's no is written as the rule's refusal is.
    await pool.query(`UPDATE source_records SET admission = 'admitted' WHERE experience_id = $1`, [REFUSED]);
    await writeSiteOutlines(AT);
    expect((await outlines()).map(row => row.experience_id)).toContain(REFUSED);
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [REFUSED]);
    expect((await writeSiteOutlines(AT)).changed).toContain(REFUSED);
    expect((await outlines()).map(row => row.experience_id)).not.toContain(REFUSED);
  });
});

describe('a refused square whose place another kind admits (ADR-0236)', () => {
  it('keeps the outline already read while that kind admits the place, and loses it once none does', async () => {
    // The Roman Agora of Athens' shape: a square Squares & streets refuses, a dig Archaeology admits.
    await place(REFUSED, 9, 'Q985400', 'square', 13.3777, 52.5163, 'pending');
    await object('W', 98500011, { place: 'square', wikidata: 'Q985400' }, square(13.3772, 52.5158, 0.001));
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state)
       SELECT $1, s.kind_id, s.id, 'Q985401', 'site', 'pending' FROM experience_sources s WHERE s.id = 5`,
      [REFUSED],
    );
    await writeSiteOutlines(AT);
    expect((await outlines()).find(row => row.experience_id === REFUSED)?.object_refs).toEqual(['way/98500011']);

    // Refused as a square: read for no outline and kept whole for none, its outline kept as last read.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND source_id = 9`, [REFUSED]);
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 98500011');
    expect((await writeSiteOutlines(AT)).changed).not.toContain(REFUSED);
    expect((await outlines()).find(row => row.experience_id === REFUSED)?.object_refs).toEqual(['way/98500011']);
    expect(await surfacedItems()).not.toContain('Q985400');
    expect((await pool.query('SELECT boundary IS NOT NULL AS outlined FROM experiences WHERE id = $1', [REFUSED])).rows)
      .toEqual([{ outlined: true }]);

    // Archaeology refuses it too: no kind admits the place, and the outline goes.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND source_id = 5`, [REFUSED]);
    expect((await writeSiteOutlines(AT)).changed).toContain(REFUSED);
    expect((await outlines()).map(row => row.experience_id)).not.toContain(REFUSED);
  });
});
