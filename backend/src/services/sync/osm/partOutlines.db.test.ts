import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { SHORT_MOVE_METERS } from '@tyr/shared/moves';
import { pool } from '../../../db/index.js';
import { PART_OUTLINES_HELD_SQL, PART_POINTS_HELD_SQL, followPartOutlines, partItems, readPartOutlines } from './partOutlines.js';
import { writeSiteOutlines } from './siteOutlines.js';

/**
 * Each part of a serial World Heritage site outlined as itself from the
 * OpenStreetMap layer (ADR-0242), against PostgreSQL.
 *
 * The fixture is shaped on the real cases. The Berlin Modernism Housing
 * Estates: Weiße Stadt in an area tagged with the site's number, Britz in an
 * area carrying only its item (way 256541563, Q644490) beside its district's
 * boundary carrying the same item, Siemensstadt in three pieces of one
 * relation, and an area tagged with the site's number 8,940 km away, as two
 * German mine buildings carry Mount Wuyi's. Trier's Cathedral and
 * Liebfrauenkirche in two areas that touch. A Thessaloniki church whose object
 * carries its reference and its item 1.4 km from the list's point, the same
 * reference copied onto a neighbour, and an area carrying the neighbour's
 * reference alone 2 km from it. Pompeii's area holding the Villa dei Misteri.
 * Dorrigo in the site's polygon and in its national park's larger area
 * carrying its item; Werrikimbe in a polygon of the site three times its
 * national park, as relation 361693 draws Werrikimbe with the parks beside it
 * (100,767 ha against the park's 35,066). Mount Wuyi's second part nearest a
 * 1.6 ha piece of the site 794 m from its point, and a chapel 25 m from its
 * own small piece. Chaco Culture's site relation, whose closed member ways
 * draw Kin Bineola alone, two great houses together, a ring around a house
 * the site's own area outlines, a ring around a pueblo far larger than the
 * area its item draws, and a ring 8,940 km away. Areas carrying the site's
 * number and a part's own item (ADR-0286): Binarowa's church 907 m from the
 * list's point, the rice terraces of Bangaan and Mayoyao, Bangaan's list point
 * lying on Mayoyao's, Avdat's ruins inside its national park, the Lutherhaus
 * beside the Augusteum, and Masoala's park, whose item its six parcels share.
 * Fixture numbers, items and
 * coordinates near the real ones; everything is deleted before and after,
 * the dependants cascade.
 */

const BERLIN = 96500;
const WEISSE = 96501;
const BRITZ = 96502;
const SIEMENS = 96503;
const TRIER = 96510;
const CATHEDRAL = 96511;
const LIEBFRAU = 96512;
const THESSALONIKI = 96520;
const CHALKEON = 96521;
const NEIGHBOUR = 96522;
const POMPEII_SITE = 96530;
const POMPEII = 96531;
const VILLA = 96532;
const GONDWANA = 96540;
const DORRIGO = 96541;
const FAR_PARK = 96542;
const WERRIKIMBE = 96543;
const WUYI = 96550;
const WUYI_ONE = 96551;
const WUYI_TWO = 96552;
const CHAPEL = 96553;
const TOWER = 96554;
const TIE_SITE = 96560;
const TIE_NEAR = 96561;
const TIE_FAR = 96562;
const CHACO = 96570;
const KIN_BINEOLA = 96571;
const PUEBLO_ALTO = 96572;
const NEW_ALTO = 96573;
const RINCONADA = 96574;
const KIN_NIZHONI = 96575;
const SUZHOU = 96580;
const GARDEN = 96581;
const FAR_GARDEN = 96582;
const POND = 96583;
const ZISA = 96584;
const ROTUNDA = 96585;
const ARCH = 96586;
const WOODEN = 96590;
const BINAROWA = 96591;
const LIPNICA = 96592;
const TERRACES = 96600;
const BANGAAN = 96601;
const MAYOYAO = 96602;
const NEGEV = 96610;
const AVDAT = 96611;
const CARAVANSERAI = 96612;
const WITTENBERG = 96620;
const LUTHER_HALL = 96621;
const RAINFORESTS = 96630;
const MASOALA_ONE = 96631;
const MASOALA_TWO = 96632;
const PLACES = [BERLIN, WEISSE, BRITZ, SIEMENS, TRIER, CATHEDRAL, LIEBFRAU, THESSALONIKI, CHALKEON, NEIGHBOUR,
  POMPEII_SITE, POMPEII, VILLA, GONDWANA, DORRIGO, FAR_PARK, WERRIKIMBE, WUYI, WUYI_ONE, WUYI_TWO, CHAPEL, TOWER,
  TIE_SITE, TIE_NEAR, TIE_FAR, CHACO, KIN_BINEOLA, PUEBLO_ALTO, NEW_ALTO, RINCONADA, KIN_NIZHONI, SUZHOU, GARDEN,
  FAR_GARDEN, POND, ZISA, ROTUNDA, ARCH, WOODEN, BINAROWA, LIPNICA, TERRACES, BANGAAN, MAYOYAO, NEGEV, AVDAT,
  CARAVANSERAI, WITTENBERG, LUTHER_HALL, RAINFORESTS, MASOALA_ONE, MASOALA_TWO];
const AT = new Date('2026-12-05T00:00:00Z');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 96500001 AND 96509999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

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
const square = (lon: number, lat: number, metres: number) => `POLYGON(${ring(lon, lat, metres)})`;
const loop = (lon: number, lat: number, metres: number) => `LINESTRING${ring(lon, lat, metres)}`;

/** The outline each fixture place's records hold: the objects it was read from and the tags that made it count. */
const outlines = async () => (await pool.query<{ experience_id: number; object_refs: string[]; tag_read: string | null }>(
  `SELECT experience_id, object_refs, tag_read FROM record_geometries
    WHERE experience_id = ANY($1::int[]) AND role = 'outline' ORDER BY experience_id`, [PLACES],
)).rows;

const outlineOf = async (id: number) => (await outlines()).find(row => row.experience_id === id);

/** The parts held for a person, of the fixture. */
const held = async () => (await pool.query<{ part_id: number; ref: string; why: string }>(
  `SELECT part_id, ref, why FROM (${PART_OUTLINES_HELD_SQL}) h WHERE part_id = ANY($1::int[]) ORDER BY part_id, ref`,
  [PLACES],
)).rows;

/** Whether the place stands at a point inside the object `osmId`. */
const standsOn = async (id: number, osmId: number) => (await pool.query<{ on: boolean }>(
  `SELECT ST_Covers(o.geom, e.pin) AS on FROM experiences e, osm_objects o WHERE e.id = $1 AND o.osm_id = $2`,
  [id, osmId],
)).rows[0]?.on;

beforeEach(async () => {
  await clear();

  await site(BERLIN, 13.40, 52.50, 88);
  await part(WEISSE, BERLIN, '96500-001', 13.30, 52.57);
  await part(BRITZ, BERLIN, '96500-002', 13.45, 52.45, 'Q96502');
  await part(SIEMENS, BERLIN, '96500-003', 13.27, 52.54);
  await object('W', 96500001, { 'ref:whc': '96500', landuse: 'residential' }, square(13.30, 52.57, 150));
  await object('W', 96500002, { landuse: 'residential', wikidata: 'Q96502' }, square(13.4501, 52.45, 300));
  await object('R', 96500003, { type: 'boundary', boundary: 'administrative', admin_level: '10', wikidata: 'Q96502' },
    `MULTIPOLYGON((${ring(13.45, 52.45, 400)}))`);
  await object('R', 96500004, { type: 'multipolygon', 'ref:whc': '96500' },
    `MULTIPOLYGON((${ring(13.27, 52.54, 100)}), (${ring(13.2745, 52.54, 60)}), (${ring(13.2775, 52.54, 60)}))`);
  await object('W', 96500005, { 'ref:whc': '96500', building: 'industrial' }, square(13.0, 50.6, 40));

  await site(TRIER, 6.64, 49.756, 10);
  await part(CATHEDRAL, TRIER, '96510-001', 6.6428, 49.7565);
  await part(LIEBFRAU, TRIER, '96510-002', 6.6428, 49.7559);
  await object('W', 96500011, { 'ref:whc': '96510', building: 'cathedral' },
    'POLYGON((6.6420 49.7562, 6.6436 49.7562, 6.6436 49.7568, 6.6420 49.7568, 6.6420 49.7562))');
  await object('W', 96500012, { 'ref:whc': '96510', building: 'church' },
    'POLYGON((6.6420 49.7556, 6.6436 49.7556, 6.6436 49.7562, 6.6420 49.7562, 6.6420 49.7556))');

  await site(THESSALONIKI, 22.95, 40.64, 10);
  await part(CHALKEON, THESSALONIKI, '96520-007', 22.94, 40.64, 'Q96521');
  await part(NEIGHBOUR, THESSALONIKI, '96520-008', 22.96, 40.64);
  // The church itself, 1.4 km from the list's point, carrying both ids.
  await object('W', 96500021, { 'ref:whc': '96520-007', wikidata: 'Q96521', building: 'church' }, square(22.95, 40.630, 15));
  // Its reference copied onto the neighbour, which it holds.
  await object('W', 96500022, { 'ref:whc': '96520-007', building: 'church' }, square(22.96, 40.64, 15));
  // The neighbour's reference alone on an area 2 km from it.
  await object('W', 96500023, { 'ref:whc': '96520-008', building: 'church' }, square(22.96, 40.622, 15));

  await site(POMPEII_SITE, 14.48, 40.75, 98);
  await part(POMPEII, POMPEII_SITE, '96530-001', 14.4850, 40.7490);
  await part(VILLA, POMPEII_SITE, '96530-002', 14.4780, 40.7535, 'Q96532');
  await object('W', 96500031, { 'ref:whc': '96530', historic: 'archaeological_site' },
    'POLYGON((14.4750 40.7450, 14.4920 40.7450, 14.4920 40.7560, 14.4750 40.7560, 14.4750 40.7450))');

  await site(GONDWANA, 152.73, -30.37, 370_000);
  await part(DORRIGO, GONDWANA, '96540-001', 152.73, -30.37, 'Q96541');
  await part(FAR_PARK, GONDWANA, '96540-002', 153.0, -28.5);
  await object('W', 96500041, { 'ref:whc': '96540', boundary: 'protected_area' }, square(152.73, -30.37, 500));
  await object('R', 96500042, { type: 'multipolygon', boundary: 'national_park', wikidata: 'Q96541' },
    `MULTIPOLYGON((${ring(152.73, -30.37, 800)}))`);
  await part(WERRIKIMBE, GONDWANA, '96540-013', 152.25, -31.17, 'Q96543');
  await object('W', 96500043, { 'ref:whc': '96540', boundary: 'protected_area' }, square(152.25, -31.17, 1600));
  await object('R', 96500044, { type: 'multipolygon', boundary: 'protected_area', wikidata: 'Q96543' },
    `MULTIPOLYGON((${ring(152.25, -31.17, 900)}))`);

  await site(WUYI, 117.68, 27.66, 108_000);
  await part(WUYI_ONE, WUYI, '96550-001', 117.68, 27.66);
  await part(WUYI_TWO, WUYI, '96550-002', 118.03, 27.76);
  await part(CHAPEL, WUYI, '96550-003', 117.90, 27.70);
  await object('W', 96500051, { 'ref:whc': '96550', boundary: 'protected_area' }, square(117.68, 27.66, 5000));
  // A 1.6 ha piece 794 m north of the second part's point: no ground of a large natural component.
  await object('W', 96500052, { 'ref:whc': '96550', building: 'yes' }, square(118.03, 27.7680, 63));
  // The chapel's own 0.1 ha piece, 25 m from the list's point.
  await object('W', 96500053, { 'ref:whc': '96550', building: 'chapel' }, square(117.90, 27.7004, 15));
  // A tower its object names by both ids, 700 m from the list's point: past the 500 m a part
  // stands on an object only one id names.
  await part(TOWER, WUYI, '96550-004', 117.80, 27.80, 'Q96554');
  await object('W', 96500054, { 'ref:whc': '96550-004', wikidata: 'Q96554', man_made: 'tower' }, square(117.80, 27.8063, 15));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a serial site holds no outline, each of its parts holds its own (ADR-0242)', () => {
  it("never outlines the site itself from the areas tagged with its number", async () => {
    await writeSiteOutlines(AT);
    expect((await outlines()).filter(row => [BERLIN, TRIER, POMPEII_SITE, GONDWANA].includes(row.experience_id))).toEqual([]);
  });

  it("outlines each of Berlin's estates: by the site's area, by its item alone, in three pieces, and drops the stray", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(WEISSE)).toEqual({ experience_id: WEISSE, object_refs: ['way/96500001'], tag_read: 'ref:whc=96500' });
    // Britz by its own area, never its district's boundary carrying the same item.
    expect(await outlineOf(BRITZ)).toEqual({ experience_id: BRITZ, object_refs: ['way/96500002'], tag_read: 'wikidata=Q96502' });
    expect(await outlineOf(SIEMENS)).toEqual({ experience_id: SIEMENS, object_refs: ['relation/96500004'], tag_read: 'ref:whc=96500' });
    const pieces = await pool.query<{ n: number }>(
      `SELECT ST_NumGeometries(geom) AS n FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [SIEMENS],
    );
    expect(pieces.rows).toEqual([{ n: 3 }]);
    // The building 8,940 km off is no estate's, and the site stays drawn by its parts.
    const stray = await pool.query(
      `SELECT 1 FROM record_geometries g, osm_objects o
        WHERE o.osm_id = 96500005 AND ST_Intersects(g.geom, o.geom) AND g.experience_id = ANY($1::int[])`, [PLACES],
    );
    expect(stray.rows).toEqual([]);
    const estates = await pool.query<{ id: number; shape: string }>(
      'SELECT id, shape FROM experiences WHERE id = ANY($1::int[]) ORDER BY id', [[BERLIN, WEISSE, BRITZ, SIEMENS]],
    );
    expect(estates.rows).toEqual([
      { id: BERLIN, shape: 'none' }, { id: WEISSE, shape: 'area' }, { id: BRITZ, shape: 'area' }, { id: SIEMENS, shape: 'area' },
    ]);
  });

  it("keeps Trier's Cathedral and Liebfrauenkirche apart, though their areas touch", async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(CATHEDRAL))?.object_refs).toEqual(['way/96500011']);
    expect((await outlineOf(LIEBFRAU))?.object_refs).toEqual(['way/96500012']);
  });

  it('leaves a part on its own outline while that relation is broken on OpenStreetMap, and not once the site is refused (#3875)', async () => {
    await pool.query("UPDATE osm_objects SET osm_type = 'R', tags = tags || '{\"type\": \"multipolygon\"}' WHERE osm_id = 96500001");
    await readPartOutlines(AT);
    const before = await outlineOf(WEISSE);
    expect(before?.object_refs).toEqual(['relation/96500001']);
    await pool.query('UPDATE osm_objects SET geom = NULL WHERE osm_id = 96500001');

    const broken = await readPartOutlines(AT);

    expect(broken.broken).toEqual([`Part fixture ${WEISSE} (${WEISSE})`]);
    expect(broken.changed).not.toContain(WEISSE);
    expect(await outlineOf(WEISSE)).toEqual(before);
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [BERLIN]);
    expect((await readPartOutlines(AT)).broken).toEqual([]);
    expect(await outlineOf(WEISSE)).toBeUndefined();
  });

  it('gives no part an outline over three times its site\'s inscribed area', async () => {
    await pool.query(
      `UPDATE record_heritage_inscriptions SET area_ha = 0.1
        WHERE record_id IN (SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 1)`, [TRIER],
    );
    await readPartOutlines(AT);
    expect(await outlineOf(CATHEDRAL)).toBeUndefined();
    expect(await outlineOf(LIEBFRAU)).toBeUndefined();
  });

  it('takes Dorrigo by the site\'s polygon, never the whole national park its item names', async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(DORRIGO)).toEqual({ experience_id: DORRIGO, object_refs: ['way/96500041'], tag_read: 'ref:whc=96540' });
  });

  it("takes Werrikimbe by its own park, never a polygon of the site over twice the park's area", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(WERRIKIMBE)).toEqual({
      experience_id: WERRIKIMBE, object_refs: ['relation/96500044'], tag_read: 'wikidata=Q96543',
    });
  });

  it("gives a part no piece it is only nearest to that lies farther off than the piece reaches, and a chapel its own", async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(WUYI_ONE))?.object_refs).toEqual(['way/96500051']);
    expect(await outlineOf(WUYI_TWO)).toBeUndefined();
    expect((await outlineOf(CHAPEL))?.object_refs).toEqual(['way/96500053']);
  });

  it("gives neither part a piece the second stands about as near to, though only the first is within 1 km", async () => {
    // A piece of the site 950 m from one part and 1,050 m from the other: a tie
    // (the second under one and a half times the first plus 50 m).
    const dlon = (metres: number) => metres / (111_320 * Math.cos(27.7 * Math.PI / 180));
    await site(TIE_SITE, 117.5, 27.7, 500);
    await part(TIE_NEAR, TIE_SITE, '96560-001', 117.5, 27.7, 'Q96561');
    await part(TIE_FAR, TIE_SITE, '96560-002', 117.5 + dlon(2030), 27.7);
    await object('W', 96500061, { 'ref:whc': '96560', building: 'yes' }, square(117.5 + dlon(965), 27.7, 15));
    // The first part's item, an area of the same size 5 km off, which sizes it.
    await object('W', 96500062, { wikidata: 'Q96561', building: 'yes' }, square(117.5, 27.745, 15));
    await readPartOutlines(AT);
    expect(await outlineOf(TIE_NEAR)).toBeUndefined();
    expect(await outlineOf(TIE_FAR)).toBeUndefined();
  });

  it("gives a part no piece it is only nearest to under a quarter of its own item's area", async () => {
    // A shed of the site's 200 m from Britz, inside its 36 ha estate: Britz stays its estate.
    await object('W', 96500007, { 'ref:whc': '96500', building: 'shed' }, square(13.4501, 52.4482, 10));
    await readPartOutlines(AT);
    expect((await outlineOf(BRITZ))?.object_refs).toEqual(['way/96500002']);
  });
});

describe("the layer keeps whole the objects of the parts' items (ADR-0242 decision 2)", () => {
  const FIXTURE_ITEMS = ['Q96502', 'Q96521', 'Q96532', 'Q96541', 'Q96543', 'Q96554'];
  const fixtureItems = async () => (await partItems()).filter(item => FIXTURE_ITEMS.includes(item));

  it('lists the item of every part tier 4 reads, once', async () => {
    expect(await fixtureItems()).toEqual(FIXTURE_ITEMS);
  });

  it('lists no item of a part of a site the list refuses', async () => {
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND source_id = 1", [GONDWANA]);
    expect(await fixtureItems()).toEqual(['Q96502', 'Q96521', 'Q96532', 'Q96554']);
  });
});

describe('a part named by its reference and its item stands on its object (ADR-0242)', () => {
  it('moves the Thessaloniki church onto its object 1.4 km off, and never onto the neighbour its reference was copied to', async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(CHALKEON)).toEqual({
      experience_id: CHALKEON, object_refs: ['way/96500021'], tag_read: 'ref:whc=96520-007 wikidata=Q96521',
    });
    expect(await standsOn(CHALKEON, 96500021)).toBe(true);
    // Where place_stands_at() puts the Panagia Chalkeon for its record's line (ADR-0244).
    const placed = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(e.location, placed.point) AS there
         FROM experiences e
         JOIN source_records rec ON rec.experience_id = e.id AND rec.whole_id = $2 AND rec.source_id = 10
         CROSS JOIN LATERAL place_stands_at(e.id, rec.reported_location, NULL) placed
        WHERE e.id = $1`, [CHALKEON, THESSALONIKI],
    );
    expect(placed.rows).toEqual([{ there: true }]);
    // Under a hectare, the church stays a point, on its object.
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [CHALKEON])).rows).toEqual([{ shape: 'point' }]);
    expect(await outlineOf(NEIGHBOUR)).toBeUndefined();
    expect(await standsOn(NEIGHBOUR, 96500022)).toBe(true);
  });

  it("goes back to the list's point once the object no longer names it", async () => {
    await readPartOutlines(AT);
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 96500021');
    await readPartOutlines(AT);
    const back = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(pin, ${at(22.94, 40.64)}) AS there FROM experiences WHERE id = $1`, [CHALKEON],
    );
    expect(back.rows).toEqual([{ there: true }]);
  });

  it("moves a part a reader sees past the gate's short move, since no source's point moves (ADR-0242 decision 3)", async () => {
    // The list's line as a reader sees it: arrived from the run, not waiting for a curator.
    const line = async () => (await pool.query<{ id: number; state: string; there: boolean; missing: boolean }>(
      `SELECT id, curation_state AS state, ST_Equals(reported_location, ${at(22.94, 40.64)}) AS there,
              missing_since IS NOT NULL AS missing
         FROM source_records WHERE experience_id = $1 AND whole_id = $2`, [CHALKEON, THESSALONIKI],
    )).rows;
    const before = await line();
    expect(before.map(r => r.state)).not.toContain('pending');
    await readPartOutlines(AT);
    const moved = await pool.query<{ metres: number }>(
      `SELECT ST_Distance(e.pin::geography, ${at(22.94, 40.64)}::geography) AS metres FROM experiences e WHERE e.id = $1`,
      [CHALKEON],
    );
    // A move the gate would hold if a run proposed it (ADR-0140): far past the short move.
    expect(moved.rows[0].metres).toBeGreaterThan(SHORT_MOVE_METERS);
    expect(await standsOn(CHALKEON, 96500021)).toBe(true);
    // The list's line is untouched on its record: no arrival, no withdrawal, no question.
    expect(await line()).toEqual(before.map(r => ({ ...r, there: true, missing: false })));
    const changes = await pool.query('SELECT 1 FROM experience_sync_changes WHERE experience_id = $1', [CHALKEON]);
    expect(changes.rows).toEqual([]);
  });

  it("goes back to the list's point in the same build once its object loses one of the two ids, the outline unchanged", async () => {
    await readPartOutlines(AT);
    expect(await standsOn(TOWER, 96500054)).toBe(true);
    await pool.query("UPDATE osm_objects SET tags = tags - 'wikidata', wikidata = NULL WHERE osm_id = 96500054");
    await readPartOutlines(AT);
    // Still its outline, by its reference within the reach, but too far off to stand on by one id.
    expect((await outlineOf(TOWER))?.tag_read).toBe('ref:whc=96550-004');
    const back = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(pin, ${at(117.80, 27.80)}) AS there FROM experiences WHERE id = $1`, [TOWER],
    );
    expect(back.rows).toEqual([{ there: true }]);
  });

  it("goes back to the list's point once the object of an outline a curator kept loses one of the two ids", async () => {
    await readPartOutlines(AT);
    expect(await standsOn(TOWER, 96500054)).toBe(true);
    await pool.query(
      `UPDATE experiences SET curated_fields = array_append(curated_fields, 'boundary')::varchar[] WHERE id = $1`, [TOWER],
    );
    const outlineNow = async () => (await pool.query<{ wkt: string; tag_read: string }>(
      `SELECT ST_AsText(geom) AS wkt, tag_read FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [TOWER],
    )).rows;
    const [claimed] = await outlineNow();
    await pool.query("UPDATE osm_objects SET tags = tags - 'wikidata', wikidata = NULL WHERE osm_id = 96500054");
    await readPartOutlines(AT);
    // The curator's outline stays; the tags it is read by now name the tower by its reference alone.
    expect(await outlineNow()).toEqual([{ wkt: claimed.wkt, tag_read: 'ref:whc=96550-004' }]);
    const back = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(pin, ${at(117.80, 27.80)}) AS there FROM experiences WHERE id = $1`, [TOWER],
    );
    expect(back.rows).toEqual([{ there: true }]);
  });

  it("holds no part whose object names it by both ids and is refused for its size alone", async () => {
    // The Panagia Chalkeon's building, 1.5 km off, over three times a property shrunk to 0.001 ha.
    await pool.query(
      `UPDATE record_heritage_inscriptions SET area_ha = 0.001
        WHERE record_id IN (SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 1)`, [THESSALONIKI],
    );
    await readPartOutlines(AT);
    expect(await outlineOf(CHALKEON)).toBeUndefined();
    // Its own building is not reported as far; the area it shares with a neighbour still is held.
    expect((await held()).filter(row => row.part_id === CHALKEON && row.ref === 'way/96500021')).toEqual([]);
  });

  it("keeps a part a curator placed where the curator put it, though its object names it by both ids", async () => {
    // The curator's correction is the place's claim (`correctPlace`), 200 m from the list's point.
    await pool.query(
      `UPDATE experiences SET location = ${at(22.9420, 40.6410)},
              curated_fields = array_append(curated_fields, 'location')::varchar[] WHERE id = $1`, [CHALKEON],
    );
    await readPartOutlines(AT);
    expect(await standsOn(CHALKEON, 96500021)).toBe(false);
    const kept = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(location, ${at(22.9420, 40.6410)}) AS there FROM experiences WHERE id = $1`, [CHALKEON],
    );
    expect(kept.rows).toEqual([{ there: true }]);
  });
  it("goes back to the list's point once the object a curator kept the outline of is gone", async () => {
    await readPartOutlines(AT);
    expect(await standsOn(CHALKEON, 96500021)).toBe(true);
    // The curator keeps the outline the church shows; its object then leaves the layer.
    await pool.query(
      `UPDATE experiences SET curated_fields = array_append(curated_fields, 'boundary')::varchar[] WHERE id = $1`, [CHALKEON],
    );
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 96500021');
    await readPartOutlines(AT);
    // The kept outline is missing from the layer, and names the church no longer.
    const kept = await pool.query<{ missing: boolean }>(
      `SELECT missing_since IS NOT NULL AS missing FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [CHALKEON],
    );
    expect(kept.rows).toEqual([{ missing: true }]);
    const back = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(pin, ${at(22.94, 40.64)}) AS there FROM experiences WHERE id = $1`, [CHALKEON],
    );
    expect(back.rows).toEqual([{ there: true }]);
    // Back where its point puts it, the church is not followed again by the next build.
    expect(await followPartOutlines([])).not.toContain(CHALKEON);
  });

  it("follows no part again that stands where its point puts it, a curator's placing included", async () => {
    await readPartOutlines(AT);
    // The neighbour church placed by a curator 300 m from the list's point: no object names it by both ids.
    await pool.query(
      `UPDATE experiences SET location = ${at(22.9630, 40.6400)},
              curated_fields = array_append(curated_fields, 'location')::varchar[] WHERE id = $1`, [NEIGHBOUR],
    );
    const followed = await followPartOutlines([]);
    expect(followed).not.toContain(NEIGHBOUR);
    expect(followed).not.toContain(WUYI_ONE);
    // The church its object names by both ids is followed on every read.
    expect(followed).toContain(CHALKEON);
  });

  it("follows a part back that stands off its record's point once its object no longer holds it", async () => {
    await readPartOutlines(AT);
    // The tower stands on its object, 700 m from its record's point.
    expect(await standsOn(TOWER, 96500054)).toBe(true);
    await pool.query("UPDATE osm_objects SET tags = tags - 'wikidata', wikidata = NULL WHERE osm_id = 96500054");
    await pool.query('DELETE FROM record_geometries WHERE record_id IN (SELECT id FROM source_records WHERE experience_id = $1)', [TOWER]);
    expect(await followPartOutlines([])).toContain(TOWER);
  });
});

describe("a part takes the ring of its site's relation that holds its pin alone (ADR-0242 decision 2, #2804)", () => {
  // The relation as the layer keeps it, a collection of its member ways'
  // lines, and its members that are areas kept whole and naming it (#2742):
  // closed ways, a multipolygon around the two great houses, and an open way
  // kept as a point.
  const RELATION = 96500071;
  const relationRef = `relation/${RELATION}`;

  beforeEach(async () => {
    await site(CHACO, -107.96, 36.06, 14_261);
    await part(KIN_BINEOLA, CHACO, '96570-001', -108.11, 36.03);
    await part(PUEBLO_ALTO, CHACO, '96570-002', -107.920, 36.07);
    await part(NEW_ALTO, CHACO, '96570-003', -107.921, 36.07);
    await part(RINCONADA, CHACO, '96570-004', -107.96, 36.06);
    await part(KIN_NIZHONI, CHACO, '96570-005', -107.99, 35.99, 'Q96575');
    // Casa Rinconada's own area, tagged with the site's number.
    await object('W', 96500072, { 'ref:whc': '96570', historic: 'archaeological_site' }, square(-107.96, 36.06, 50));
    // Kin Nizhoni's item draws a 0.09 ha area 5 km off, which sizes it.
    await object('W', 96500073, { wikidata: 'Q96575', historic: 'archaeological_site' }, square(-107.99, 36.035, 15));
    await object('R', RELATION, { type: 'site', 'ref:whc': '96570', name: 'Chaco Culture' }, `GEOMETRYCOLLECTION(${[
      loop(-108.11, 36.03, 600),
      loop(-107.96, 36.06, 400),
      loop(-107.99, 35.99, 300),
      loop(13.0, 50.6, 40),
      'LINESTRING(-108.0 36.0, -108.1 36.1)',
      'POINT(-107.95 36.05)',
    ].join(', ')})`);
    const members = [relationRef];
    await object('W', 96500081, { historic: 'archaeological_site' }, square(-108.11, 36.03, 600), members);
    await object('R', 96500082, { type: 'multipolygon', historic: 'archaeological_site' }, `MULTIPOLYGON((${ring(-107.9205, 36.07, 300)}))`, members);
    await object('W', 96500083, {}, square(-107.96, 36.06, 400), members);
    await object('W', 96500084, {}, square(-107.99, 35.99, 300), members);
    await object('W', 96500085, { building: 'yes' }, square(13.0, 50.6, 40), members);
    await object('W', 96500086, { highway: 'track' }, 'POINT(-108.05 36.05)', members);
  });

  it('outlines Kin Bineola by the ring holding its pin alone, crediting the relation and its tag', async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(KIN_BINEOLA)).toEqual({
      experience_id: KIN_BINEOLA, object_refs: [relationRef], tag_read: 'type=site ref:whc=96570',
    });
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [KIN_BINEOLA])).rows).toEqual([{ shape: 'area' }]);
    // The ring itself, as the area it encloses, and nothing more.
    const ring = await pool.query<{ same: boolean }>(
      `SELECT ST_Equals(g.geom, ST_MakePolygon(ST_GeomFromText($2, 4326))) AS same
         FROM record_geometries g WHERE g.experience_id = $1 AND g.role = 'outline'`,
      [KIN_BINEOLA, loop(-108.11, 36.03, 600)],
    );
    expect(ring.rows).toEqual([{ same: true }]);
  });

  it('holds a ring holding two parts\' pins for a person, a member multipolygon\'s, and attaches the ring 8,940 km away to no part', async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(PUEBLO_ALTO)).toBeUndefined();
    expect(await outlineOf(NEW_ALTO)).toBeUndefined();
    expect((await held()).filter(row => row.ref === relationRef)).toEqual([
      { part_id: PUEBLO_ALTO, ref: relationRef, why: 'several' },
      { part_id: NEW_ALTO, ref: relationRef, why: 'several' },
    ]);
    const stray = await pool.query(
      `SELECT 1 FROM record_geometries g WHERE g.experience_id = ANY($1::int[])
          AND ST_Intersects(g.geom, ST_MakeEnvelope(12.9, 50.5, 13.1, 50.7, 4326))`, [PLACES],
    );
    expect(stray.rows).toEqual([]);
  });

  it('gives the two parts\' ring to the second once the first stands on its own outline inside it', async () => {
    await object('W', 96500074, { 'ref:whc': '96570-002', historic: 'archaeological_site' }, square(-107.920, 36.07, 20));
    await readPartOutlines(AT);
    expect((await outlineOf(PUEBLO_ALTO))?.object_refs).toEqual(['way/96500074']);
    expect(await outlineOf(NEW_ALTO)).toEqual({
      experience_id: NEW_ALTO, object_refs: [relationRef], tag_read: 'type=site ref:whc=96570',
    });
    expect((await held()).filter(row => row.ref === relationRef)).toEqual([]);
  });

  it("keeps a part outlined by an earlier tier on that tier's area, though a ring holds its pin alone", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(RINCONADA)).toEqual({
      experience_id: RINCONADA, object_refs: ['way/96500072'], tag_read: 'ref:whc=96570',
    });
  });

  it("gives a part no ring over twice the area its own item draws, and the ring within it", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(KIN_NIZHONI)).toBeUndefined();
    // Its item drawn as 25 ha, still 5 km off: the 36 ha ring is within twice it.
    await pool.query(`UPDATE osm_objects SET geom = ST_GeomFromText($1, 4326) WHERE osm_id = 96500073`,
      [square(-107.99, 36.035, 250)]);
    await readPartOutlines(AT);
    expect(await outlineOf(KIN_NIZHONI)).toEqual({
      experience_id: KIN_NIZHONI, object_refs: [relationRef], tag_read: 'type=site ref:whc=96570',
    });
  });

  it("gives a part no ring over three times its site's inscribed area", async () => {
    await pool.query(
      `UPDATE record_heritage_inscriptions SET area_ha = 1
        WHERE record_id IN (SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 1)`, [CHACO],
    );
    await readPartOutlines(AT);
    expect(await outlineOf(KIN_BINEOLA)).toBeUndefined();
  });
});

describe('an area no rule can give a part is held for a person (ADR-0242)', () => {
  it("holds Pompeii's area while it holds the Villa dei Misteri, and an area 2 km from the part it names", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(POMPEII)).toBeUndefined();
    expect(await outlineOf(VILLA)).toBeUndefined();
    expect(await held()).toEqual([
      { part_id: NEIGHBOUR, ref: 'way/96500023', why: 'far' },
      { part_id: POMPEII, ref: 'way/96500031', why: 'several' },
      { part_id: VILLA, ref: 'way/96500031', why: 'several' },
    ]);
  });

  it('gives Pompeii its area once the Villa stands on its own inside it, the smaller drawn on its own', async () => {
    await object('W', 96500032, { 'ref:whc': '96530-002', wikidata: 'Q96532', historic: 'villa' }, square(14.4780, 40.7535, 70));
    await readPartOutlines(AT);
    expect((await outlineOf(VILLA))?.object_refs).toEqual(['way/96500032']);
    expect(await outlineOf(POMPEII)).toEqual({ experience_id: POMPEII, object_refs: ['way/96500031'], tag_read: 'ref:whc=96530' });
    const grounds = await pool.query<{ id: number; shape: string; inside: boolean }>(
      `SELECT v.id, v.shape, ST_CoveredBy(v.boundary, p.boundary) AS inside
         FROM experiences v, experiences p WHERE v.id = $1 AND p.id = $2`, [VILLA, POMPEII],
    );
    expect(grounds.rows).toEqual([{ id: VILLA, shape: 'area', inside: true }]);
    expect((await held()).map(row => row.part_id)).toEqual([NEIGHBOUR]);
  });
});

describe('a small part stands on its own outline within 500 m of its point (ADR-0242 decision 3, #2816)', () => {
  // The Classical Gardens of Suzhou: the list puts a garden 465 m from the
  // area its item draws, and another over 500 m from it. A pond's point lies
  // on its own area already.
  const SUZHOU_POINT = { lon: 120.62, lat: 31.32 };
  /** Whether the place stands exactly at the point the list gives it on its record. */
  const atListPoint = async (id: number) => (await pool.query<{ there: boolean }>(
    `SELECT ST_Equals(e.location, rec.reported_location) AS there
       FROM experiences e JOIN source_records rec ON rec.experience_id = e.id AND rec.source_id = 10 WHERE e.id = $1`, [id],
  )).rows[0]?.there;

  const pointsHeld = async () => (await pool.query<{ part_id: number; ref: string; why: string; metres: number }>(
    `SELECT part_id, ref, why, metres FROM (${PART_POINTS_HELD_SQL}) h WHERE part_id = ANY($1::int[]) ORDER BY part_id`,
    [PLACES],
  )).rows;

  beforeEach(async () => {
    await site(SUZHOU, SUZHOU_POINT.lon, SUZHOU_POINT.lat, 12);
    await part(GARDEN, SUZHOU, '96580-007', 120.62, 31.32, 'Q96581');
    await part(FAR_GARDEN, SUZHOU, '96580-008', 120.64, 31.32, 'Q96582');
    await part(POND, SUZHOU, '96580-009', 120.66, 31.32, 'Q96583');
    // The garden's own 0.6 ha, its edge 425 m north of the list's point.
    await object('W', 96500081, { leisure: 'garden', wikidata: 'Q96581' }, square(120.62, 31.32 + 465 / 111_320, 40));
    // The far garden's, its edge 760 m north: within the reach of tier 4, past the 500 m a point moves.
    await object('W', 96500082, { leisure: 'garden', wikidata: 'Q96582' }, square(120.64, 31.32 + 800 / 111_320, 40));
    // The pond's, the list's point 10 m from its middle, inside it.
    await object('W', 96500083, { water: 'pond', wikidata: 'Q96583' }, square(120.66 + 10 / 95_000, 31.32, 30));
    // Zisa Palace: its reference copied onto a university building 277 m off,
    // its item on the palace 19 m from the list's point.
    await part(ZISA, SUZHOU, '96580-010', 120.68, 31.32, 'Q96584');
    await object('W', 96500084, { building: 'palace', wikidata: 'Q96584' }, square(120.68 + 34 / 95_000, 31.32, 15));
    await object('W', 96500085, { building: 'university', 'ref:whc': '96580-010' }, square(120.68, 31.32 + 292 / 111_320, 15));
    // A rotunda whose item draws an area beside its point that holds another
    // part's pin too, so tier 4 cannot give it, and its reference an area 134 m off.
    await part(ROTUNDA, SUZHOU, '96580-011', 120.70, 31.32, 'Q96585');
    await part(ARCH, SUZHOU, '96580-012', 120.7003, 31.32);
    await object('W', 96500086, { historic: 'monument', wikidata: 'Q96585' }, square(120.7002, 31.32, 40));
    await object('W', 96500087, { building: 'church', 'ref:whc': '96580-011' }, square(120.70, 31.32 + 149 / 111_320, 15));
  });

  it('moves the garden onto its area 425 m off, and leaves the list\'s point where the list put it', async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(GARDEN))?.tag_read).toBe('wikidata=Q96581');
    expect(await standsOn(GARDEN, 96500081)).toBe(true);
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [GARDEN])).rows).toEqual([{ shape: 'point' }]);
    const line = await pool.query<{ there: boolean }>(
      `SELECT ST_Equals(reported_location, ${at(120.62, 31.32)}) AS there FROM source_records
        WHERE experience_id = $1 AND source_id = 10`, [GARDEN],
    );
    expect(line.rows).toEqual([{ there: true }]);
    expect((await pointsHeld()).map(row => row.part_id)).not.toContain(GARDEN);
  });

  it('keeps the far garden at the list\'s point, holding it for a person with both points', async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(FAR_GARDEN))?.object_refs).toEqual(['way/96500082']);
    expect(await atListPoint(FAR_GARDEN)).toBe(true);
    const held = (await pointsHeld()).filter(row => row.part_id === FAR_GARDEN);
    expect(held).toEqual([expect.objectContaining({ ref: 'way/96500082', why: 'far' })]);
    expect(Math.round(held[0].metres)).toBeGreaterThan(740);
    expect(Math.round(held[0].metres)).toBeLessThan(780);

  });

  it('keeps the pond at the list\'s point, which lies on its area already', async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(POND))?.object_refs).toEqual(['way/96500083']);
    expect(await atListPoint(POND)).toBe(true);
  });

  it("stands a part on the area its item draws, not on a neighbour its reference was copied to farther off", async () => {
    await readPartOutlines(AT);
    expect(await outlineOf(ZISA)).toEqual({ experience_id: ZISA, object_refs: ['way/96500084'], tag_read: 'wikidata=Q96584' });
    expect(await standsOn(ZISA, 96500084)).toBe(true);
    expect(await standsOn(ZISA, 96500085)).toBe(false);
  });

  it("keeps a part's reference area where the area its item draws nearer is no area tier 4 could give it", async () => {
    await readPartOutlines(AT);
    expect((await outlineOf(ROTUNDA))?.object_refs).toEqual(['way/96500087']);
    expect(await standsOn(ROTUNDA, 96500087)).toBe(true);
  });

  it('keeps a part a curator placed where the curator put it, and asks nothing of it', async () => {
    await pool.query(
      `UPDATE experiences SET location = ${at(120.6401, 31.3201)},
              curated_fields = array_append(curated_fields, 'location')::varchar[] WHERE id = ANY($1::int[])`,
      [[GARDEN, FAR_GARDEN]],
    );
    await readPartOutlines(AT);
    expect(await standsOn(GARDEN, 96500081)).toBe(false);
    expect((await pointsHeld()).map(row => row.part_id)).not.toContain(FAR_GARDEN);
  });
});

describe("an area carrying the site's number and the part's own item is the part's at any distance (ADR-0286)", () => {
  const north = (lat: number, metres: number) => lat + metres / 111_320;
  /** Whether the outline the part holds of its own names it by two ids, as `place_stands_at()` reads it. */
  const named = async (id: number) => (await pool.query<{ named: boolean | null }>(
    'SELECT named FROM place_own_outline($1)', [id],
  )).rows[0]?.named;
  const standsAt = async (id: number, lon: number, lat: number) => (await pool.query<{ there: boolean }>(
    `SELECT ST_Equals(pin, ${at(lon, lat)}) AS there FROM experiences WHERE id = $1`, [id],
  )).rows[0]?.there;
  /** The area of the outline the part's own record holds, in hectares. */
  const hectares = async (id: number) => (await pool.query<{ ha: number }>(
    `SELECT ST_Area(geom::geography) / 1e4 AS ha FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [id],
  )).rows[0]?.ha;

  describe('Wooden Churches of Southern Little Poland', () => {
    beforeEach(async () => {
      await site(WOODEN, 21.0, 49.75, 10);
      await part(BINAROWA, WOODEN, '96590-001', 21.233, 49.75, 'Q96591');
      await object('W', 96500101, { 'ref:whc': '96590', wikidata: 'Q96591', building: 'church' }, square(21.233, north(49.75, 920), 13));
      await part(LIPNICA, WOODEN, '96590-005', 20.517, 49.667, 'Q96592');
    });

    it("stands Binarowa's church on the way carrying both, 907 m from the list's point, and asks nobody", async () => {
      await readPartOutlines(AT);
      expect(await outlineOf(BINAROWA)).toEqual({
        experience_id: BINAROWA, object_refs: ['way/96500101'], tag_read: 'ref:whc=96590 wikidata=Q96591',
      });
      expect(await named(BINAROWA)).toBe(true);
      expect(await standsOn(BINAROWA, 96500101)).toBe(true);
      const asked = await pool.query(`SELECT 1 FROM (${PART_POINTS_HELD_SQL}) h WHERE part_id = $1`, [BINAROWA]);
      expect(asked.rows).toEqual([]);
    });

    it("stands Lipnica Murowana's church on its way 21 km off, tagged with the site's number as extended", async () => {
      await object('W', 96500102, { 'ref:whc': '96590rev', wikidata: 'Q96592', building: 'church' }, square(20.53, 49.86, 10));
      await readPartOutlines(AT);
      expect((await outlineOf(LIPNICA))?.tag_read).toBe('ref:whc=96590rev wikidata=Q96592');
      expect(await standsOn(LIPNICA, 96500102)).toBe(true);
    });

    it("gives a part no far area tagged with the site's number and another object's item", async () => {
      await object('W', 96500102, { 'ref:whc': '96590', wikidata: 'Q96599', building: 'church' }, square(20.53, 49.86, 10));
      await readPartOutlines(AT);
      expect(await outlineOf(LIPNICA)).toBeUndefined();
      expect(await standsAt(LIPNICA, 20.517, 49.667)).toBe(true);
    });

    it("reads no outline of the site's number alone as one two ids name", async () => {
      await readPartOutlines(AT);
      expect((await outlineOf(WEISSE))?.tag_read).toBe('ref:whc=96500');
      expect(await named(WEISSE)).toBe(false);
    });

    it("goes back to the list's point once the way loses the item", async () => {
      await readPartOutlines(AT);
      await pool.query("UPDATE osm_objects SET tags = tags - 'wikidata', wikidata = NULL WHERE osm_id = 96500101");
      await readPartOutlines(AT);
      expect(await outlineOf(BINAROWA)).toBeUndefined();
      expect(await standsAt(BINAROWA, 21.233, 49.75)).toBe(true);
    });
  });

  describe('Rice Terraces of the Philippine Cordilleras', () => {
    beforeEach(async () => {
      await site(TERRACES, 121.13, 16.93, 1000);
      // Bangaan's list point lies on Mayoyao's terraces, and Mayoyao's 25 km from them.
      await part(BANGAAN, TERRACES, '96600-002', 121.222, 16.964, 'Q96601');
      await part(MAYOYAO, TERRACES, '96600-003', 121.061, 16.770, 'Q96602');
      await object('R', 96500111, { type: 'multipolygon', 'ref:whc': '96600', wikidata: 'Q96601' },
        `MULTIPOLYGON((${ring(121.122, 16.911, 300)}))`);
      await object('R', 96500112, { type: 'multipolygon', 'ref:whc': '96600', wikidata: 'Q96602' },
        `MULTIPOLYGON((${ring(121.224, 16.965, 800)}))`);
    });

    it("draws each on its own terraces in one build, though one's list point lies on the other's", async () => {
      await readPartOutlines(AT);
      expect((await outlineOf(BANGAAN))?.object_refs).toEqual(['relation/96500111']);
      expect((await outlineOf(MAYOYAO))?.object_refs).toEqual(['relation/96500112']);
      expect(await standsOn(BANGAAN, 96500111)).toBe(true);
      expect(await standsOn(MAYOYAO, 96500112)).toBe(true);
    });

    it("holds Mayoyao's terraces for a person while Bangaan's pin stays on them, however far from Mayoyao's", async () => {
      await pool.query('DELETE FROM osm_objects WHERE osm_id = 96500111');
      await readPartOutlines(AT);
      expect((await outlineOf(MAYOYAO))).toBeUndefined();
      expect(await standsAt(MAYOYAO, 121.061, 16.770)).toBe(true);
      expect((await held()).filter(row => row.part_id === MAYOYAO)).toEqual([
        { part_id: MAYOYAO, ref: 'relation/96500112', why: 'several' },
      ]);
    });
  });

  describe("the areas of the part's item beside it", () => {
    beforeEach(async () => {
      await site(NEGEV, 34.8, 30.9, 655);
      await part(AVDAT, NEGEV, '96610-001', 35.009, 30.574, 'Q96611');
      // The ruins, 21 ha, inside the national park, 400 ha, which carries the item alone.
      await object('W', 96500121, { 'ref:whc': '96610', wikidata: 'Q96611', historic: 'archaeological_site' }, square(34.774, 30.794, 230));
      await object('R', 96500122, { type: 'boundary', boundary: 'protected_area', wikidata: 'Q96611' },
        `MULTIPOLYGON((${ring(34.774, 30.794, 1000)}))`);
      // Another area of the item, 5 km from the ruins.
      await object('W', 96500123, { wikidata: 'Q96611', tourism: 'information' }, square(34.774, north(30.794, 5000), 20));
    });

    it("keeps Avdat its whole national park, and no area of its item 5 km from the ruins", async () => {
      await readPartOutlines(AT);
      expect(await outlineOf(AVDAT)).toEqual({
        experience_id: AVDAT, object_refs: ['relation/96500122', 'way/96500121'], tag_read: 'ref:whc=96610 wikidata=Q96611',
      });
      expect(await hectares(AVDAT)).toBeGreaterThan(390);
      expect(await standsOn(AVDAT, 96500122)).toBe(true);
    });

    it("joins no area of the item that holds another part's pin", async () => {
      await part(CARAVANSERAI, NEGEV, '96610-002', 34.774, north(30.794, 900));
      await readPartOutlines(AT);
      expect((await outlineOf(AVDAT))?.object_refs).toEqual(['way/96500121']);
      expect(await hectares(AVDAT)).toBeLessThan(22);
    });

    it("keeps the Augusteum with the Lutherhaus, 36 m across the yard", async () => {
      await site(WITTENBERG, 12.6, 51.87, 1);
      await part(LUTHER_HALL, WITTENBERG, '96620-003', 12.653, 51.865, 'Q96621');
      await object('W', 96500131, { 'ref:whc': '96620', wikidata: 'Q96621', building: 'yes' }, square(12.653, north(51.865, 75), 14));
      await object('W', 96500132, { wikidata: 'Q96621', building: 'yes' }, square(12.653, north(51.865, 75 + 14 + 36 + 16), 16));
      await readPartOutlines(AT);
      expect((await outlineOf(LUTHER_HALL))?.object_refs).toEqual(['way/96500131', 'way/96500132']);
    });

    it('joins no area of an item the part shares with another, however near', async () => {
      await object('W', 96500125, { wikidata: 'Q96619', building: 'yes' }, square(34.774, north(30.794, 290), 10));
      await pool.query(`UPDATE source_records SET wikidata_items = '{Q96611,Q96619}' WHERE experience_id = $1`, [AVDAT]);
      await part(CARAVANSERAI, NEGEV, '96610-002', 34.9, 30.6, 'Q96619');
      await readPartOutlines(AT);
      expect((await outlineOf(AVDAT))?.object_refs).toEqual(['relation/96500122', 'way/96500121']);
    });

    it("joins nothing to an area of both ids that holds another part's pin", async () => {
      // The gate house, 50 m beyond the ruins' edge; the park, which holds the pin too, aside.
      await pool.query('DELETE FROM osm_objects WHERE osm_id = 96500122');
      await object('W', 96500124, { wikidata: 'Q96611', building: 'gatehouse' }, square(34.774, north(30.794, 290), 10));
      await part(CARAVANSERAI, NEGEV, '96610-002', 34.774, 30.794);
      await readPartOutlines(AT);
      expect(await outlineOf(AVDAT)).toBeUndefined();
      expect(await standsAt(AVDAT, 35.009, 30.574)).toBe(true);
    });
  });

  it("names neither of two parts carrying one item: Masoala's park is no single parcel's", async () => {
    await site(RAINFORESTS, 50.0, -15.5, 480_000);
    await part(MASOALA_ONE, RAINFORESTS, '96630-002', 50.0, -15.5, 'Q96630');
    await part(MASOALA_TWO, RAINFORESTS, '96630-003', 50.2, -15.5, 'Q96630');
    await object('R', 96500141, { type: 'boundary', boundary: 'national_park', 'ref:whc': '96630', wikidata: 'Q96630' },
      `MULTIPOLYGON((${ring(50.1, -15.4, 2000)}))`);
    await readPartOutlines(AT);
    expect(await outlineOf(MASOALA_ONE)).toBeUndefined();
    expect(await outlineOf(MASOALA_TWO)).toBeUndefined();
    expect(await standsAt(MASOALA_ONE, 50.0, -15.5)).toBe(true);
    expect((await held()).filter(row => row.ref === 'relation/96500141')).toEqual([
      { part_id: MASOALA_ONE, ref: 'relation/96500141', why: 'far' },
      { part_id: MASOALA_TWO, ref: 'relation/96500141', why: 'far' },
    ]);
  });
});
