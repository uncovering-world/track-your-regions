import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { placeItems, writeNamedOutlines } from './namedOutlines.js';

/**
 * The outline of a place OpenStreetMap maps away from its source's point
 * (ADR-0357), against PostgreSQL, on the cases the rule was measured by: a
 * monastery whose walls stand 0.9 km from Wikidata's coordinate, an abbey whose
 * estate reaches near its point, a house whose item is also on a building
 * overseas. Fixture numbers and items; everything is deleted before and after.
 */

const MONASTERY = 97401;
const ESTATE = 97402;
const HOUSE = 97403;
const CURATED = 97404;
const REFUSED = 97405;
const DIG = 97406;
const CHOSEN = 97407;
const DRAWN = 97408;
const PLACES = [MONASTERY, ESTATE, HOUSE, CURATED, REFUSED, DIG, CHOSEN, DRAWN];
const ITEM = (id: number) => `Q${id}001`;
const AT = new Date('2026-12-14T00:00:00Z');
const NEXT = new Date('2026-12-21T00:00:00Z');
const LON = 26.2;
const LAT = 47.2;
const WORSHIP = 4;
const ARCHAEOLOGY = 5;

async function clear(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/** `metres` north of the fixture's point, as a latitude. */
const north = (metres: number) => LAT + metres / 111_195;

/** A place of `source` under its item, whose source puts it at the fixture's point. */
async function place(id: number, name: string, source = WORSHIP): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`, [id, name, LON, LAT]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_name, accepted_name, reported_location, accepted_location)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3, $3, p, p
       FROM experience_sources s, ST_SetSRID(ST_MakePoint($4, $5), 4326) p WHERE s.id = $6`,
    [id, ITEM(id), name, LON, LAT, source],
  );
}

/** An area of 40 m each way under `item`, its middle `metres` north of the fixture's point. */
async function area(id: number, item: string, metres: number, tags: Record<string, string>, half = 20): Promise<void> {
  const dLat = half / 111_195;
  const dLon = dLat / Math.cos(LAT * Math.PI / 180);
  await pool.query(
    `INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ('W', $1, $2, $3, ST_MakeEnvelope($4, $5, $6, $7, 4326))`,
    [id, { ...tags, wikidata: item }, item, LON - dLon, north(metres) - dLat, LON + dLon, north(metres) + dLat],
  );
}

/** What each place's record holds of an outline, by place. */
const held = async () => (await pool.query<{ experience_id: number; object_refs: string[]; object_names: string[] }>(
  `SELECT experience_id, object_refs, object_names FROM record_geometries
    WHERE experience_id = ANY($1::int[]) AND role = 'outline' ORDER BY experience_id`, [PLACES],
)).rows;

/** How many metres north of its source's point the place stands. */
const standsNorth = async (id: number) => (await pool.query<{ metres: number }>(
  `SELECT round((ST_Y(COALESCE(location, pin)) - $2) * 111195)::int AS metres FROM experiences WHERE id = $1`, [id, LAT],
)).rows[0].metres;

beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the outline of a place mapped away from its point (ADR-0357)', () => {
  it('keeps the outline of a whole area while another object of the item is broken beside it (#3875)', async () => {
    await place(MONASTERY, 'Neamt Monastery');
    await area(974011, ITEM(MONASTERY), 900, { amenity: 'monastery', 'name:en': 'Neamț Monastery' });
    await area(974012, ITEM(MONASTERY), 2000, { type: 'multipolygon', landuse: 'forest', 'name:en': 'Neamț Monastery' });
    await pool.query("UPDATE osm_objects SET osm_type = 'R' WHERE osm_id = 974012");
    await writeNamedOutlines(AT);
    const before = await held();
    expect(before.map(row => row.object_refs)).toEqual([['way/974011']]);
    await pool.query('UPDATE osm_objects SET geom = NULL WHERE osm_id = 974012');

    expect((await writeNamedOutlines(NEXT)).changed).toEqual([]);
    expect(await held()).toEqual(before);
  });

  it('leaves the place on its own object while that relation is broken on OpenStreetMap (#3875)', async () => {
    await place(MONASTERY, 'Neamt Monastery');
    await area(974011, ITEM(MONASTERY), 900, { type: 'multipolygon', amenity: 'monastery', 'name:en': 'Neamț Monastery' });
    await pool.query("UPDATE osm_objects SET osm_type = 'R' WHERE osm_id = 974011");
    await writeNamedOutlines(AT);
    const stood = await standsNorth(MONASTERY);
    await pool.query('UPDATE osm_objects SET geom = NULL WHERE osm_id = 974011');

    const written = await writeNamedOutlines(NEXT);

    expect(written.changed).toEqual([]);
    expect(written.broken).toEqual([`Neamt Monastery (${MONASTERY})`]);
    expect(await standsNorth(MONASTERY)).toBe(stood);
    // A farther object of the item is no answer meanwhile, nor for a place that holds no outline yet.
    await area(974012, ITEM(MONASTERY), 2000, { building: 'yes', 'name:en': 'Neamț Monastery' });
    expect((await writeNamedOutlines(NEXT)).changed).toEqual([]);
    expect(await standsNorth(MONASTERY)).toBe(stood);
    await pool.query('DELETE FROM record_geometries WHERE experience_id = $1', [MONASTERY]);
    await writeNamedOutlines(NEXT);
    expect(await held()).toEqual([]);
    await pool.query("UPDATE osm_objects SET geom = ST_MakeEnvelope(26.1998, $1, 26.2002, $2, 4326) WHERE osm_id = 974011", [north(880), north(920)]);
    await writeNamedOutlines(NEXT);
    await pool.query('UPDATE osm_objects SET geom = NULL WHERE osm_id = 974011');
    expect((await writeNamedOutlines(NEXT)).broken).toHaveLength(1);
    // A curator who sets the place's point takes it from the outline, broken or not.
    await pool.query(`UPDATE experiences SET curated_fields = ARRAY['location'] WHERE id = $1`, [MONASTERY]);
    expect((await writeNamedOutlines(NEXT)).broken).toEqual([]);
  });

  it('puts the place on its own object, and back at its point when the object goes', async () => {
    await place(MONASTERY, 'Neamt Monastery');
    await area(974011, ITEM(MONASTERY), 900, { amenity: 'monastery', name: 'Mănăstirea Neamț', 'name:en': 'Neamț Monastery' });

    const written = await writeNamedOutlines(AT);

    expect(written.changed).toEqual([MONASTERY]);
    expect(await held()).toEqual([{ experience_id: MONASTERY, object_refs: ['way/974011'], object_names: ['Mănăstirea Neamț', 'Neamț Monastery'] }]);
    expect(Math.abs(await standsNorth(MONASTERY) - 900)).toBeLessThan(25);

    // The next build reads the record's point, not where the place now stands, and changes nothing.
    expect((await writeNamedOutlines(NEXT)).changed).toEqual([]);
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 974011');
    await writeNamedOutlines(NEXT);
    expect(await held()).toEqual([]);
    expect(await standsNorth(MONASTERY)).toBe(0);
  });

  it('leaves a place whose estate comes near its point, however far off its middle is', async () => {
    await place(ESTATE, 'Conception Abbey');
    await area(974021, ITEM(ESTATE), 845, { amenity: 'monastery', name: 'Conception Abbey' }, 700);

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
  });

  it('leaves a place another object of its item stands at, drawn or a bare point', async () => {
    await place(HOUSE, 'Sebilj');
    await area(974031, ITEM(HOUSE), 3000, { amenity: 'fountain', name: 'Sebilj' });
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ('N', 974032, '{}', $1, ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
      [ITEM(HOUSE), LON, north(30)]);

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
  });

  it.each([
    ['a group of the item', 'R', { type: 'site', name: 'Pura Lempuyang Luhur' }],
    ['an open line of the item', 'W', { highway: 'path', name: 'Pura Lempuyang Luhur' }],
  ])('leaves a place where %s is held as a bare point, which may reach nearer', async (_what, type, tags) => {
    await place(HOUSE, 'Pura Lempuyang Luhur');
    await area(974035, ITEM(HOUSE), 1944, { name: 'Pura Lempuyang Luhur' });
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, 974036, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326))`,
      [type, tags, ITEM(HOUSE), LON, north(852)]);

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
  });

  it.each([
    ['an object of another name', 900, { name: 'Bishop Palace' }],
    ['an object of no name', 900, {}],
    ['an object past the reach', 11_000, { name: 'Carlton House' }],
    ['an object on the point', 200, { name: 'Carlton House' }],
    ['an administrative boundary', 2000, { name: 'Carlton House', boundary: 'administrative', admin_level: '8' }],
  ])('takes no outline from %s', async (_what, metres, tags) => {
    await place(HOUSE, 'Carlton House');
    await area(974033, ITEM(HOUSE), metres, tags);

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
  });

  it('takes nothing for a building that is gone, whose name and item another may carry', async () => {
    await place(HOUSE, 'Singer Building');
    await area(974037, ITEM(HOUSE), 1899, { building: 'yes', name: 'Singer Building' });
    await writeNamedOutlines(AT);
    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);

    await pool.query(`INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at) VALUES ($1, 'stood', 1, true, 11, NOW())`, [HOUSE]);
    await writeNamedOutlines(NEXT);

    expect(await held()).toEqual([]);
  });

  it('does not read the bracket of a name as the name', async () => {
    await place(HOUSE, 'Round Tower (Mardakan)');
    await area(974038, ITEM(HOUSE), 684, { building: 'yes', 'name:en': 'Quadrangular castle Mardakan' });
    await writeNamedOutlines(AT);
    expect(await held()).toEqual([]);

    await pool.query(`UPDATE osm_objects SET tags = tags || '{"name:en": "Round Tower (Mardakan)"}' WHERE osm_id = 974038`);
    await writeNamedOutlines(NEXT);
    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);
  });

  it('takes an object of the whole name, whose words without the bracket name no place', async () => {
    await place(HOUSE, 'Church (Mardakan)');
    await area(974043, ITEM(HOUSE), 900, { building: 'yes', name: 'Church (Mardakan)' });

    await writeNamedOutlines(AT);

    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);
  });

  it('takes no object by a name that only the missing bracket makes the same', async () => {
    await place(HOUSE, 'Old Town Hall (Munich)');
    await area(974041, ITEM(HOUSE), 900, { building: 'yes', name: 'Old Town Hall' });

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
  });

  it('still draws a place whose kind ended while the building stands', async () => {
    await place(HOUSE, 'Rodin Gallery');
    await pool.query(
      `INSERT INTO place_periods (experience_id, kind_id, says, ordinal, ended, source_id, decided_at)
       SELECT experience_id, kind_id, 'stood', 1, true, source_id, NOW() FROM source_records WHERE experience_id = $1`, [HOUSE]);
    expect((await pool.query('SELECT gone FROM source_records WHERE experience_id = $1', [HOUSE])).rows).toEqual([{ gone: true }]);
    await area(974042, ITEM(HOUSE), 900, { building: 'yes', name: 'Rodin Gallery' });

    await writeNamedOutlines(AT);

    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);
  });

  it('leaves a place whose namesake stands at its point, where the object has the name by a translation alone', async () => {
    await place(HOUSE, 'Montpelier');
    await area(974039, ITEM(HOUSE), 528, { amenity: 'grave_yard', name: 'James Madison Cemetery', 'name:nl': 'Montpelier' });
    await writeNamedOutlines(AT);
    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);

    await area(974040, ITEM(ESTATE), 129, { building: 'yes', name: 'Montpelier Mansion; Montpelier' });
    await writeNamedOutlines(NEXT);
    expect(await held()).toEqual([]);

    // An object of the name itself is the place's own, whatever stands at the point.
    await pool.query(`UPDATE osm_objects SET tags = tags || '{"name": "Montpelier"}' WHERE osm_id = 974039`);
    await writeNamedOutlines(NEXT);
    expect((await held()).map(row => row.experience_id)).toEqual([HOUSE]);
  });

  it('takes the nearest of several objects, and none for a curated, a refused or an Archaeology place', async () => {
    await place(MONASTERY, 'Kloster Arnsburg');
    await area(974012, ITEM(MONASTERY), 2000, { name: 'Kloster Arnsburg' });
    await area(974013, ITEM(MONASTERY), 1300, { name: 'Kloster Arnsburg' });
    for (const [id, source] of [[CURATED, WORSHIP], [REFUSED, WORSHIP], [DIG, ARCHAEOLOGY]]) {
      await place(id, 'Kloster Arnsburg', source);
      await area(id * 10, ITEM(id), 1300, { name: 'Kloster Arnsburg' });
    }
    await pool.query(`UPDATE experiences SET curated_fields = ARRAY['location'] WHERE id = $1`, [CURATED]);
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [REFUSED]);

    await writeNamedOutlines(AT);

    expect((await held()).map(row => [row.experience_id, row.object_refs])).toEqual([[MONASTERY, ['way/974013']]]);
    const items = await placeItems();
    expect(items).toEqual(expect.arrayContaining([ITEM(MONASTERY), ITEM(CURATED)]));
    expect(items).not.toContain(ITEM(REFUSED));
    expect(items).not.toContain(ITEM(DIG));
  });

  it('leaves a place whose point a curator chose among its sources', async () => {
    await place(CHOSEN, 'Kloster Arnsburg');
    await area(974071, ITEM(CHOSEN), 1300, { name: 'Kloster Arnsburg' });
    await writeNamedOutlines(AT);
    expect((await held()).map(row => row.experience_id)).toEqual([CHOSEN]);

    await pool.query(
      `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
       SELECT experience_id, 'location', id, '{}' FROM source_records WHERE experience_id = $1`, [CHOSEN]);
    await writeNamedOutlines(NEXT);

    expect(await held()).toEqual([]);
    expect(await standsNorth(CHOSEN)).toBe(0);
  });

  it('leaves a place a curator kept at the point it held, which no source gives', async () => {
    await place(CHOSEN, 'Kloster Arnsburg');
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326) WHERE id = $1', [CHOSEN, LON, north(60)]);
    await pool.query(
      `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
       SELECT experience_id, 'location', NULL, jsonb_build_object(id::text, ST_AsText(reported_location)) FROM source_records WHERE experience_id = $1`, [CHOSEN]);
    await area(974071, ITEM(CHOSEN), 1300, { name: 'Kloster Arnsburg' });

    await writeNamedOutlines(AT);

    expect(await held()).toEqual([]);
    expect(await standsNorth(CHOSEN)).toBe(60);
  });

  it('leaves a place of worship another source already draws', async () => {
    await place(DRAWN, 'Kloster Arnsburg');
    await pool.query(
      `WITH dig AS (
         INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                     reported_name, accepted_name, reported_location, accepted_location)
         SELECT r.experience_id, s.kind_id, s.id, r.external_id, 'auto', NOW(), r.reported_name, r.accepted_name, r.reported_location, r.accepted_location
           FROM source_records r, experience_sources s WHERE r.experience_id = $1 AND s.id = $2 RETURNING id, experience_id)
       INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, object_names, door, read_at)
       SELECT id, experience_id, 'outline', ST_Multi(ST_MakeEnvelope($3::float8, $4::float8, $3::float8 + 0.001, $4::float8 + 0.001, 4326)), ARRAY['way/974080'], ARRAY['Kloster Arnsburg'], 'local', $5 FROM dig`,
      [DRAWN, ARCHAEOLOGY, LON, LAT, AT]);
    await area(974081, ITEM(DRAWN), 1300, { name: 'Kloster Arnsburg' });

    await writeNamedOutlines(AT);

    expect((await held()).map(row => row.object_refs)).toEqual([['way/974080']]);
  });

  it('reads some places only where it is asked for them', async () => {
    await place(MONASTERY, 'Kloster Arnsburg');
    await place(HOUSE, 'Kloster Arnsburg');
    await area(974014, ITEM(MONASTERY), 1300, { name: 'Kloster Arnsburg' });
    await area(974034, ITEM(HOUSE), 1300, { name: 'Kloster Arnsburg' });

    expect((await writeNamedOutlines(AT, [HOUSE])).changed).toEqual([HOUSE]);
  });
});
