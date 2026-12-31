import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { surfacedItems, writeSiteOutlines } from './siteOutlines.js';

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
 * kind admitting it; and squares whose item a zone, a district or a building
 * around them carries too (Grand-Place's, Union Square's, Pisa's Piazza del
 * Duomo's, Dupont Circle's). Fixture numbers and items, not real ones;
 * everything is deleted before and after, the dependants cascade.
 */

const SITE = 9850;
const GROUPED = 9851;
const SQUARE = 9852;
const WAITING = 9853;
const REFUSED = 9854;
const GRAND_PLACE = 9855;
const GARDEN = 9856;
const PIAZZA = 9857;
const ZONED = 9858;
const ROLAND = 9859;
const PLACES = [SITE, GROUPED, SQUARE, WAITING, REFUSED, GRAND_PLACE, GARDEN, PIAZZA, ZONED, ROLAND];
const AT = new Date('2026-11-30T00:00:00Z');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 98500001 AND 98509999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

async function place(
  id: number, source: number, ref: string, type: string | null, lon: number, lat: number, state: 'auto' | 'pending' = 'auto',
): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, `Outline fixture ${id}`, lon, lat],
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

  it("reads a site relation's areas for a site whose only part a Wikidata statement names, and none once the list gives it a component (ADR-0242 decision 1)", async () => {
    // Bremen: the Town Hall and the Roland grouped by a site relation, the Roland also a place of its own,
    // part of the site by a Wikidata statement. That part does not make the site serial.
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, geom, site_relations)
       VALUES ('W', 98500007, '{"historic": "memorial"}', ST_GeomFromText($1, 4326), '{relation/98500004}'),
              ('R', 98500008, '{"type": "multipolygon", "amenity": "townhall"}', ST_GeomFromText($2, 4326), '{relation/98500004}')`,
      [square(13.391, 52.5201, 0.0002), square(13.393, 52.5201, 0.001)],
    );
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Outline fixture Roland', ST_SetSRID(ST_MakePoint(13.3911, 52.5202), 4326))`, [ROLAND]);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id)
       SELECT $1, $2, s.id, 'Q985900$0A1B2C3D' FROM experience_sources s WHERE s.id_scheme = 'wikidata-statement'`,
      [ROLAND, GROUPED],
    );
    expect((await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1', [GROUPED])).rows).toEqual([{ reason: 'wikidata_part_of' }]);
    await writeSiteOutlines(AT);
    expect((await outlines()).find(row => row.experience_id === GROUPED)).toEqual(
      { experience_id: GROUPED, object_refs: ['relation/98500008', 'way/98500007'], tag_read: 'type=site ref:whc=9851' },
    );
    // A component the list gives makes it serial: its areas are its parts', and the site's outline goes.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location)
       VALUES ($1, $2, 10, '9851-001', 'Outline fixture Roland', ST_SetSRID(ST_MakePoint(13.3911, 52.5202), 4326))`,
      [ROLAND, GROUPED],
    );
    expect((await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1', [GROUPED])).rows).toEqual([{ reason: 'component' }]);
    await writeSiteOutlines(new Date('2026-12-01T00:00:00Z'));
    expect((await outlines()).find(row => row.experience_id === GROUPED)).toBeUndefined();
  });

  describe('while the relation that draws it is broken on OpenStreetMap (#3875)', () => {
    /** The next build's layer: the relation as osm2pgsql leaves one whose ring has a gap, in the layer with no shape. */
    const breakIt = (id: number) => pool.query("UPDATE osm_objects SET geom = NULL WHERE osm_type = 'R' AND osm_id = $1", [id]);
    const NEXT = new Date('2026-12-07T00:00:00Z');
    /** What the place shows of its ground: its pin and its outline, as the record's view gives them. */
    const ground = async (id: number) => (await pool.query<{ pin: string; boundary: string | null }>(
      'SELECT ST_AsText(pin) AS pin, ST_AsText(boundary) AS boundary FROM experiences WHERE id = $1', [id],
    )).rows[0];
    /** A park drawn as Virunga is, by a boundary relation under the site's number, and that number's other areas gone. */
    const asAPark = async (tags: Record<string, string> = {}) => {
      await pool.query('DELETE FROM osm_objects WHERE osm_id IN (98500001, 98500002)');
      await object('R', 98500009, { type: 'boundary', boundary: 'national_park', 'ref:whc': '9850', ...tags }, square(77.1, 28.4, 0.2));
    };

    it('keeps the outline and the pin, says which place, and takes the new border once it is whole', async () => {
      await asAPark();
      await writeSiteOutlines(AT);
      const before = await ground(SITE);
      expect(before.boundary).not.toBeNull();

      await breakIt(98500009);
      const written = await writeSiteOutlines(NEXT);
      expect(written.changed).not.toContain(SITE);
      expect(written.broken).toEqual([`Outline fixture ${SITE} (${SITE})`]);
      expect(await ground(SITE)).toEqual(before);
      // Named again by every build until the border is whole.
      expect((await writeSiteOutlines(NEXT)).broken).toEqual([`Outline fixture ${SITE} (${SITE})`]);

      await pool.query('UPDATE osm_objects SET geom = ST_GeomFromText($1, 4326) WHERE osm_id = 98500009', [square(77.1, 28.4, 0.3)]);
      const whole = await writeSiteOutlines(NEXT);
      expect(whole.changed).toContain(SITE);
      expect(whole.broken).toEqual([]);
      expect(await ground(SITE)).not.toEqual(before);
    });

    it('takes the outline away when the relation is deleted, or is an area no longer', async () => {
      await asAPark();
      await writeSiteOutlines(AT);
      await pool.query("UPDATE osm_objects SET geom = NULL, tags = tags || '{\"type\": \"route\"}' WHERE osm_id = 98500009");
      expect((await writeSiteOutlines(NEXT)).changed).toContain(SITE);
      expect((await ground(SITE)).boundary).toBeNull();

      await pool.query('DELETE FROM osm_objects WHERE osm_id = 98500009');
      await asAPark();
      await writeSiteOutlines(AT);
      await pool.query('DELETE FROM osm_objects WHERE osm_id = 98500009');
      const written = await writeSiteOutlines(NEXT);
      expect(written.changed).toContain(SITE);
      expect(written.broken).toEqual([]);
      expect((await ground(SITE)).boundary).toBeNull();
    });

    it('keeps the whole of an outline joined from several areas, one of them broken', async () => {
      await object('R', 98500009, { type: 'multipolygon', 'ref:whc': '9850' }, square(77.1, 28.4, 0.02));
      await writeSiteOutlines(AT);
      const before = await ground(SITE);
      await breakIt(98500009);
      expect((await writeSiteOutlines(NEXT)).broken).toEqual([`Outline fixture ${SITE} (${SITE})`]);
      expect(await ground(SITE)).toEqual(before);
    });

    it("does not fall back to the areas of its site relation, which the park's own boundary outranks", async () => {
      await asAPark();
      await object('R', 98500010, { type: 'site', 'ref:whc': '9850' }, 'GEOMETRYCOLLECTION(LINESTRING(77.1 28.4, 77.2 28.4))');
      await object('W', 98500011, { building: 'yes' }, square(77.15, 28.45, 0.001));
      await pool.query("UPDATE osm_objects SET site_relations = '{relation/98500010}' WHERE osm_id = 98500011");
      await writeSiteOutlines(AT);
      const before = await ground(SITE);
      expect((await outlines()).find(row => row.experience_id === SITE)?.object_refs).toEqual(['relation/98500009']);

      await breakIt(98500009);
      const written = await writeSiteOutlines(NEXT);
      expect(written.changed).not.toContain(SITE);
      expect(written.broken).toEqual([`Outline fixture ${SITE} (${SITE})`]);
      expect(await ground(SITE)).toEqual(before);

      // The boundary deleted, the site's own rule decides again.
      await pool.query('DELETE FROM osm_objects WHERE osm_id = 98500009');
      expect((await writeSiteOutlines(NEXT)).changed).toContain(SITE);
      expect((await outlines()).find(row => row.experience_id === SITE)?.object_refs).toEqual(['way/98500011']);
    });

    it('does not keep the outline of a square its kind refuses', async () => {
      await writeSiteOutlines(AT);
      await breakIt(98500005);
      expect((await writeSiteOutlines(NEXT)).broken).toEqual([`Outline fixture ${SQUARE} (${SQUARE})`]);
      await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1", [SQUARE]);
      const written = await writeSiteOutlines(NEXT);
      expect(written.changed).toContain(SQUARE);
      expect(written.broken).toEqual([]);
    });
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

  it('answers a change only once, and takes an outline away with its objects', async () => {
    await writeSiteOutlines(AT);
    expect((await writeSiteOutlines(AT)).changed.filter(id => PLACES.includes(id))).toEqual([]);

    await pool.query('DELETE FROM osm_objects WHERE osm_id IN (98500001, 98500002)');
    expect((await writeSiteOutlines(AT)).changed.filter(id => PLACES.includes(id))).toEqual([SITE]);
    expect((await outlines()).map(row => row.experience_id)).toEqual([SQUARE]);
  });

  it("answers a place that loses the list's outline and falls back to another source's", async () => {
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

describe("a square's outline is its own ground (ADR-0237)", () => {
  /** The square's outline as its Squares & streets record holds it, with its area in hectares. */
  const squareOutline = async (id: number) => (await pool.query<{ object_refs: string[]; ha: number }>(
    `SELECT g.object_refs, round((ST_Area(g.geom::geography) / 1e4)::numeric, 2)::float AS ha
       FROM record_geometries g JOIN source_records r ON r.id = g.record_id
      WHERE g.experience_id = $1 AND g.role = 'outline' AND r.source_id = 9`, [id],
  )).rows[0];

  it("reads Grand-Place's open square, not the World Heritage zone around it that takes in the guild houses", async () => {
    // Way 3517898, the open square, and way 991425177, the protected area around it: both carry Q215429.
    await place(GRAND_PLACE, 9, 'Q985500', 'square', 4.3525, 50.8467);
    await object('W', 98500020, { place: 'square', highway: 'pedestrian', area: 'yes', wikidata: 'Q985500' },
      square(4.3515, 50.8462, 0.001));
    await object('W', 98500021, { boundary: 'protected_area', heritage: '1', 'ref:whc': '985500', wikidata: 'Q985500' },
      square(4.3505, 50.8452, 0.003));
    await writeSiteOutlines(AT);
    expect((await squareOutline(GRAND_PLACE))?.object_refs).toEqual(['way/98500020']);
    expect((await squareOutline(GRAND_PLACE))?.ha).toBeLessThan(0.8);
  });

  it("reads a garden square's park though it carries a boundary, and leaves its neighbourhood's place boundary and a building out", async () => {
    // A park drawn with a boundary tag, as McPherson Square's way 41964961 (`boundary=national_park`);
    // Union Square's neighbourhood (relation 8398106); Seville's semicircle.
    await place(GARDEN, 9, 'Q985600', 'square', -73.9905, 40.7359);
    await object('W', 98500030, { leisure: 'park', boundary: 'national_park', wikidata: 'Q985600' }, square(-73.9915, 40.7354, 0.001));
    await object('R', 98500031, { type: 'boundary', boundary: 'place', wikidata: 'Q985600' }, square(-73.995, 40.733, 0.006));
    await object('W', 98500032, { building: 'civic', wikidata: 'Q985600' }, square(-73.9905, 40.7364, 0.0005));
    await writeSiteOutlines(AT);
    expect((await squareOutline(GARDEN))?.object_refs).toEqual(['way/98500030']);
  });

  it('reads an area drawn as the square though it is a protected zone too, as Pisa\'s Piazza del Duomo', async () => {
    await place(PIAZZA, 9, 'Q985700', 'square', 10.396, 43.723);
    await object('W', 98500040, { place: 'square', boundary: 'protected_area', wikidata: 'Q985700' },
      square(10.394, 43.721, 0.004));
    await writeSiteOutlines(AT);
    expect((await squareOutline(PIAZZA))?.object_refs).toEqual(['way/98500040']);
  });

  it('holds no outline for a square whose item only its neighbourhood carries, and keeps its pin', async () => {
    // Dupont Circle's relation 4638652, a neighbourhood of 128 ha; Monastiraki's district drawn as its line.
    await place(ZONED, 9, 'Q985800', 'square', -77.0434, 38.9096);
    await object('R', 98500050, { type: 'boundary', boundary: 'neighborhood', place: 'neighbourhood', wikidata: 'Q985800' },
      square(-77.05, 38.905, 0.01));
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, street_item, geom) VALUES ('W', 98500051, $1, 'Q985800', ST_GeomFromText($2, 4326))`,
      [{ place: 'neighbourhood' }, square(-77.045, 38.908, 0.004)],
    );
    await writeSiteOutlines(AT);
    expect(await squareOutline(ZONED)).toBeUndefined();
    expect((await pool.query('SELECT boundary IS NULL AS pinned, pin IS NOT NULL AS has_pin FROM experiences WHERE id = $1', [ZONED])).rows)
      .toEqual([{ pinned: true, has_pin: true }]);
  });
});
