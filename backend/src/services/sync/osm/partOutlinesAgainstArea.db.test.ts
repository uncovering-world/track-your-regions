import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { PART_OUTLINES_HELD_SQL, readPartOutlines } from './partOutlines.js';

/**
 * What no tier gives a part of a serial World Heritage site (ADR-0288),
 * against PostgreSQL: an object far wider than the part's own inscribed area,
 * a stretch of country, an item two parts carry.
 *
 * The fixture is shaped on the real cases. A pile dwelling of a fifth of a
 * hectare under a lake that carries its item, as the Keutschacher See is, on a
 * site whose areas add up and on one whose do not. Marmolada, whose ids are on a
 * `place=region`. Dzordzor's chapel and village, which the list puts at one
 * point under one item. Everything is deleted before and after.
 */

const PILE_DWELLINGS = 96640;
const LAKE = 96641;
const OTHER_LAKE = 96642;
const DOLOMITES = 96650;
const MARMOLADA = 96651;
const ARMENIA = 96660;
const DZORDZOR = 96661;
const BARAN = 96662;
const PLACES = [PILE_DWELLINGS, LAKE, OTHER_LAKE, DOLOMITES, MARMOLADA, ARMENIA, DZORDZOR, BARAN];
const AT = new Date('2026-12-22T00:00:00Z');

/** Take the fixture's objects and places away; the dependants cascade. */
async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 96500001 AND 96509999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/** A point, as SQL. */
const at = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

/** A site on the list under its own number, inscribed with `hectares`. */
async function site(id: number, lon: number, lat: number, hectares: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at(lon, lat)})`,
    [id, `Serial site fixture ${id}`],
  );
  await pool.query(
    `WITH r AS (
       INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1
       RETURNING id)
     INSERT INTO record_heritage_inscriptions (record_id, area_ha) SELECT id, $3 FROM r`,
    [id, String(id), hectares],
  );
}

/**
 * A part of `whole` the list places at `lon`, `lat` under `reference`, carrying `item` where given: a place
 * standing at the line, and its record in the whole holding the line (`componentLineWriter.ts`).
 */
async function part(id: number, whole: number, reference: string, lon: number, lat: number, item?: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at(lon, lat)})`,
    [id, `Part fixture ${id}`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, reported_name, reported_location)
     VALUES ($1, $2, 10, $3, $4, $5, ${at(lon, lat)})`,
    [id, whole, reference, item ? [item] : null, `Part fixture ${id}`],
  );
}

/** An object of the layer, a member of `siteRelations` where given. */
async function object(type: 'W' | 'R', id: number, tags: Record<string, string>, wkt: string, siteRelations?: string[]): Promise<void> {
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom, site_relations) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326), $6)',
    [type, id, tags, tags.wikidata ?? null, wkt, siteRelations ?? null],
  );
}

/** A square ring `metres` from its centre each way, as WKT. */
function ring(lon: number, lat: number, metres: number): string {
  const dlat = metres / 111_320;
  const dlon = dlat / Math.cos(lat * Math.PI / 180);
  return `(${lon - dlon} ${lat - dlat}, ${lon + dlon} ${lat - dlat}, ${lon + dlon} ${lat + dlat}, ${lon - dlon} ${lat + dlat}, ${lon - dlon} ${lat - dlat})`;
}
/** That ring as an area. */
const square = (lon: number, lat: number, metres: number) => `POLYGON(${ring(lon, lat, metres)})`;
/** That ring as a closed line. */
const loop = (lon: number, lat: number, metres: number) => `LINESTRING${ring(lon, lat, metres)}`;

/** The outline the place's record holds: the objects it was read from and the tags that made it count. */
const outlineOf = async (id: number) => (await pool.query<{ experience_id: number; object_refs: string[]; tag_read: string | null }>(
  `SELECT experience_id, object_refs, tag_read FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [id],
)).rows[0];

/** What is held for a person of the part. */
const heldOf = async (id: number) => (await pool.query<{ ref: string; why: string }>(
  `SELECT ref, why FROM (${PART_OUTLINES_HELD_SQL}) h WHERE part_id = $1 ORDER BY ref`, [id],
)).rows;

/** The part `id` is inscribed with `hectares` of its own (#2811). */
async function inscribed(id: number, hectares: number): Promise<void> {
  await pool.query(
    `INSERT INTO record_heritage_inscriptions (record_id, area_ha)
     SELECT id, $2 FROM source_records WHERE experience_id = $1 AND source_id = 10`, [id, hectares],
  );
}

beforeEach(clear);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("an object far wider than the part's own inscribed area is not the part's (ADR-0288)", () => {
  const north = (metres: number) => 46.587 + metres / 111_320;
  const lakeRef = 'way/96500151';
  /** The lake, 100 ha around the list's point, by the tags given. */
  const lake = (tags: Record<string, string>, relations?: string[]) =>
    object('W', 96500151, { natural: 'water', ...tags }, square(14.159, 46.587, 500), relations);

  beforeEach(async () => {
    await site(PILE_DWELLINGS, 14.2, 46.6, 274);
    await part(LAKE, PILE_DWELLINGS, '96640-057', 14.159, 46.587, 'Q96641');
    await part(OTHER_LAKE, PILE_DWELLINGS, '96640-058', 14.5, 46.7);
  });

  it.each([
    ['its reference and its item', { 'ref:whc': '96640-057', wikidata: 'Q96641' }],
    ['its reference', { 'ref:whc': '96640-057' }],
    ["the site's number and its item", { 'ref:whc': '96640', wikidata: 'Q96641' }],
    ["the site's number", { 'ref:whc': '96640' }],
    ['its item', { wikidata: 'Q96641' }],
  ])('refuses the lake named by %s, and holds it for a person as wide', async (_by, tags) => {
    await lake(tags);
    await readPartOutlines(AT);
    // Nothing measures the part yet, so the lake is its outline.
    expect((await outlineOf(LAKE))?.object_refs).toEqual([lakeRef]);
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect(await outlineOf(LAKE)).toBeUndefined();
    expect(await heldOf(LAKE)).toEqual([{ ref: lakeRef, why: 'wide' }]);
  });

  it("refuses a ring of the site's relation as wide too", async () => {
    await object('R', 96500152, { type: 'site', 'ref:whc': '96640' }, `GEOMETRYCOLLECTION(${loop(14.159, 46.587, 500)})`);
    await lake({}, ['relation/96500152']);
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect(await outlineOf(LAKE)).toBeUndefined();
    expect(await heldOf(LAKE)).toEqual([{ ref: 'relation/96500152', why: 'wide' }]);
  });

  it("keeps an object 12 times the part's area, the monument the ruins stand in", async () => {
    await lake({ wikidata: 'Q96641' });
    await inscribed(LAKE, 100 / 12);
    await readPartOutlines(AT);
    expect((await outlineOf(LAKE))?.object_refs).toEqual([lakeRef]);
  });

  it('leaves the part what a lower tier gives it, and asks nobody', async () => {
    // Eridu: its reference is on the buffer zone, its item on the city.
    await lake({ 'ref:whc': '96640-057' });
    await object('W', 96500153, { wikidata: 'Q96641', historic: 'archaeological_site' }, square(14.159, 46.587, 20));
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect(await outlineOf(LAKE)).toEqual({ experience_id: LAKE, object_refs: ['way/96500153'], tag_read: 'wikidata=Q96641' });
    expect(await heldOf(LAKE)).toEqual([]);
  });

  it('judges each object by itself: the wide one goes, and the one beside it at the same tier stays', async () => {
    await lake({ wikidata: 'Q96641' });
    await object('W', 96500153, { wikidata: 'Q96641', historic: 'archaeological_site' }, square(14.159, 46.587, 20));
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect((await outlineOf(LAKE))?.object_refs).toEqual(['way/96500153']);
  });

  it("joins nothing to a wide object both ids name: what lies beside it is judged by its own distance", async () => {
    // The lake 5 km from the list's point, and a jetty on its shore that carries the item alone.
    await object('W', 96500151, { 'ref:whc': '96640', wikidata: 'Q96641' }, square(14.159, north(5000), 500));
    await object('W', 96500153, { wikidata: 'Q96641', man_made: 'pier' }, square(14.159, north(5000), 20));
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect(await outlineOf(LAKE)).toBeUndefined();
  });

  it("leaves a part the object its reference names, though a wide one carrying its item lies nearer", async () => {
    await lake({ wikidata: 'Q96641' });
    await object('W', 96500153, { 'ref:whc': '96640-057', historic: 'archaeological_site' }, square(14.159, north(700), 20));
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect((await outlineOf(LAKE))?.object_refs).toEqual(['way/96500153']);
  });

  it("measures a piece beside the pin by no wide object that carries the part's item", async () => {
    // The dwelling itself, 5 m from the pin, by the site's number alone.
    await lake({ wikidata: 'Q96641' });
    await object('W', 96500153, { 'ref:whc': '96640', historic: 'archaeological_site' }, square(14.159, north(25), 20));
    await inscribed(LAKE, 0.21);
    await readPartOutlines(AT);
    expect((await outlineOf(LAKE))?.object_refs).toEqual(['way/96500153']);
  });

  it("measures nothing by a site whose areas do not add up, so a slip in the figure takes no outline away", async () => {
    await lake({ wikidata: 'Q96641' });
    await inscribed(LAKE, 0.21);
    // Larger than the whole property of 274 ha.
    await inscribed(OTHER_LAKE, 400);
    await readPartOutlines(AT);
    expect((await outlineOf(LAKE))?.object_refs).toEqual([lakeRef]);
    expect(await heldOf(LAKE)).toEqual([]);
  });
});

describe('a stretch of country is no part\'s outline (ADR-0288)', () => {
  const RELATION = 96500162;

  it.each([
    ['its reference and its item', { 'ref:whc': '96650-002', wikidata: 'Q96651' }, []],
    ["the site's number", { 'ref:whc': '96650' }, []],
    ['its item', { wikidata: 'Q96651' }, []],
    ["the site's relation", {}, [`relation/${RELATION}`]],
  ])('refuses a place=region named by %s, and asks nobody about it', async (_by, tags, relations) => {
    await site(DOLOMITES, 11.9, 46.5, 141_903);
    await part(MARMOLADA, DOLOMITES, '96650-002', 11.856, 46.432, 'Q96651');
    await object('R', RELATION, { type: 'site', 'ref:whc': '96650' }, 'GEOMETRYCOLLECTION(POINT(11.8 46.4))');
    await object('R', 96500161, { type: 'boundary', place: 'massif', ...tags },
      `MULTIPOLYGON((${ring(11.856, 46.432, 5000)}))`, relations);
    await readPartOutlines(AT);
    expect(await outlineOf(MARMOLADA)).toBeDefined();
    await pool.query(`UPDATE osm_objects SET tags = tags || '{"place": "region"}' WHERE osm_id = 96500161`);
    await readPartOutlines(AT);
    expect(await outlineOf(MARMOLADA)).toBeUndefined();
    expect(await heldOf(MARMOLADA)).toEqual([]);
  });
});

describe('an item two parts of one site carry names neither (ADR-0288)', () => {
  beforeEach(async () => {
    await site(ARMENIA, 44.5, 39.2, 129);
    await part(DZORDZOR, ARMENIA, '96660-007', 44.476, 39.188, 'Q96661');
    await part(BARAN, ARMENIA, '96660-008', 44.476, 39.188, 'Q96661');
    // The chapel, 23 m from the point the list gives both.
    await object('W', 96500171, { wikidata: 'Q96661', building: 'chapel' }, square(44.476, 39.188 + 33 / 111_320, 10));
  });

  it('gives the chapel to neither, and the next build changes nothing', async () => {
    const first = await readPartOutlines(AT);
    expect(await outlineOf(DZORDZOR)).toBeUndefined();
    expect(await outlineOf(BARAN)).toBeUndefined();
    expect(first.changed.filter(id => id === DZORDZOR || id === BARAN)).toEqual([]);
    expect((await readPartOutlines(AT)).changed).toEqual([]);
  });

  it('gives it to the one part that carries it', async () => {
    await pool.query('UPDATE source_records SET wikidata_items = NULL WHERE experience_id = $1', [BARAN]);
    await readPartOutlines(AT);
    expect((await outlineOf(DZORDZOR))?.object_refs).toEqual(['way/96500171']);
  });

  it("leaves a part the object its reference names, though the item two parts share lies nearer", async () => {
    await object('W', 96500172, { 'ref:whc': '96660-007', building: 'chapel' }, square(44.476, 39.188 + 300 / 111_320, 10));
    await readPartOutlines(AT);
    expect((await outlineOf(DZORDZOR))?.object_refs).toEqual(['way/96500172']);
  });
});

describe('an item two parts share measures neither (ADR-0288)', () => {
  it('leaves a piece beside the pin to be judged by its distance', async () => {
    await site(ARMENIA, 44.5, 39.2, 129);
    await part(DZORDZOR, ARMENIA, '96660-007', 44.476, 39.188, 'Q96661');
    await part(BARAN, ARMENIA, '96660-008', 44.476, 39.215, 'Q96661');
    // The valley both stand in, by the item, and a ruin 5 m from the first one's pin, by the site's number.
    await object('W', 96500173, { wikidata: 'Q96661', natural: 'valley' }, square(44.476, 39.2, 2000));
    await object('W', 96500174, { 'ref:whc': '96660', historic: 'archaeological_site' }, square(44.476, 39.188 + 25 / 111_320, 20));
    await readPartOutlines(AT);
    expect((await outlineOf(DZORDZOR))?.object_refs).toEqual(['way/96500174']);
  });
});
