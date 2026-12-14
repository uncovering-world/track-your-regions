import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { outlineAssertions } from './outlineAssertions.js';

/**
 * The checks of each source's outline of a place (ADR-0232 decision 2), against
 * PostgreSQL. The fixture is a World Heritage site in the shape of Mount
 * Carmel's on the development catalogue: inscribed with 54 ha, its World
 * Heritage record holding the caves' outline or none, and its Archaeology
 * record a park around them many times that. Ids are the fixture's own, deleted before and after.
 */

const SITE = 9790;
/** A part of the site whose own outline lies 795 m from its point (#2816). */
const PART = 9791;
const PLACES = [SITE, PART];
const WORLD_HERITAGE = 1;
const ARCHAEOLOGY = 5;
/** About 54 ha around the point, the inscribed caves. */
const CAVES = 'POLYGON((34.96 32.665, 34.9675 32.665, 34.9675 32.6714, 34.96 32.6714, 34.96 32.665))';
/** A park ten times the caves, around the same point. */
const PARK = 'POLYGON((34.94 32.65, 34.98 32.65, 34.98 32.685, 34.94 32.685, 34.94 32.65))';
/** One cave's mouth, about 1 ha of the 54 inscribed: one object of the property carrying its number. */
const ONE_CAVE = 'POLYGON((34.963 32.6675, 34.964 32.6675, 34.964 32.6684, 34.963 32.6684, 34.963 32.6675))';
/** The same name 50 km away: another object the source matched by its item. */
const ELSEWHERE = 'POLYGON((35.5 32.665, 35.51 32.665, 35.51 32.675, 35.5 32.675, 35.5 32.665))';

/** A site relation carrying the fixture site's number, as Bremen's relation 16138006 carries 1087. */
const GROUP = 97900001;

const byId = (id: string) => outlineAssertions.find(a => a.id === id)!;

async function rows(id: string): Promise<Array<Record<string, unknown>>> {
  return (await pool.query<Record<string, unknown>>(byId(id).sql)).rows
    .filter(row => Number(row.experience_id) === SITE);
}

/**
 * The place's record of `source`, reporting the site's point as a run does: the
 * point the outline checks measure from once the caves' outline has made the
 * site an area and taken its coordinate (ADR-0239).
 */
async function recordOf(source: number): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW(), ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326)
       FROM experience_sources s WHERE s.id = $2 RETURNING id`,
    [SITE, source, source === WORLD_HERITAGE ? '1393' : 'Q1443478'],
  )).rows[0].id;
}

/** The site's shape and the zoom it is drawn as its outline from. */
async function shape(): Promise<{ shape: string; zoom: number | null }> {
  return (await pool.query<{ shape: string; zoom: number | null }>(
    'SELECT shape, shape_min_zoom AS zoom FROM experiences WHERE id = $1', [SITE],
  )).rows[0];
}

/** The outline `wkt` on the record `record`. */
async function outline(record: number, wkt: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     VALUES ($1, $2, 'outline', ST_Multi(ST_GeomFromText($3, 4326)), '{way/1}', 'local', now())`,
    [record, SITE, wkt],
  );
}

let site = 0;
let dig = 0;

beforeEach(async () => {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Sites of Human Evolution at Mount Carmel (fixture)',
             ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326))`,
    [SITE],
  );
  site = await recordOf(WORLD_HERITAGE);
  dig = await recordOf(ARCHAEOLOGY);
  await pool.query('INSERT INTO record_heritage_inscriptions (record_id, area_ha) VALUES ($1, 54)', [site]);
});

afterAll(async () => {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query(`DELETE FROM osm_objects WHERE (osm_type, osm_id) IN (('R', $1::bigint), ('W', $1::bigint + 1), ('W', $1::bigint + 2))`, [GROUP]);
  await pool.end();
});

describe('an outline over the inscribed area', () => {
  it('names the site whose shown outline is the park around the property, and the source that gave it', async () => {
    await outline(dig, PARK);
    const [row] = await rows('outline-over-the-inscribed-area');
    expect(row).toMatchObject({ source_name: 'Archaeology', inscribed_ha: '54.0000' });
    expect(Number(row.outline_ha)).toBeGreaterThan(3 * 54);
    // The same test keeps the park from making the site an area (ADR-0239): it stays a pin.
    expect(await shape()).toEqual({ shape: 'point', zoom: null });
  });

  it("names the park another source holds though the site shows its property's own outline, and not the property's", async () => {
    await outline(site, CAVES);
    await outline(dig, PARK);
    expect(await rows('outline-over-the-inscribed-area')).toEqual([expect.objectContaining({ source_name: 'Archaeology' })]);
    // The caves it shows make it an area on their outline.
    expect(await shape()).toEqual({ shape: 'area', zoom: expect.any(Number) });
    await pool.query('DELETE FROM record_geometries WHERE record_id = $1', [dig]);
    expect(await rows('outline-over-the-inscribed-area')).toEqual([]);
  });
});

describe('an outline under the inscribed area', () => {
  it("names the site outlined by one object of its property, and not one outlined by the property's own area", async () => {
    await outline(site, ONE_CAVE);
    const [row] = await rows('outline-under-the-inscribed-area');
    expect(row).toMatchObject({ source_name: 'UNESCO World Heritage Sites', inscribed_ha: '54.0000', objects: 'way/1' });
    expect(Number(row.outline_ha)).toBeLessThan(0.1 * 54);
    await pool.query('DELETE FROM record_geometries WHERE record_id = $1', [site]);
    await outline(site, CAVES);
    expect(await rows('outline-under-the-inscribed-area')).toEqual([]);
  });

  it('names no outline of a site the dataset gave no area', async () => {
    await pool.query('UPDATE record_heritage_inscriptions SET area_ha = NULL WHERE record_id = $1', [site]);
    await outline(site, ONE_CAVE);
    expect(await rows('outline-under-the-inscribed-area')).toEqual([]);
  });
});

describe('two outlines that disagree', () => {
  it('lists the pair sharing less than half their land, and not a pair that agrees', async () => {
    await outline(site, CAVES);
    await outline(dig, PARK);
    const [row] = await rows('outlines-disagree');
    expect(row).toMatchObject({ first_source: 'UNESCO World Heritage Sites', second_source: 'Archaeology' });
    expect(Number(row.shared_percent)).toBeLessThan(50);
    await pool.query('UPDATE record_geometries SET geom = ST_Multi(ST_GeomFromText($2, 4326)) WHERE record_id = $1', [dig, CAVES]);
    expect(await rows('outlines-disagree')).toEqual([]);
  });
});

describe('an outline away from its place', () => {
  it('names the source whose outline lies away, whether or not the place shows it', async () => {
    await outline(site, CAVES);
    await outline(dig, ELSEWHERE);
    expect(await rows('outline-away-from-its-place')).toEqual([
      expect.objectContaining({ source_name: 'Archaeology' }),
    ]);
  });
});

describe('a site OpenStreetMap only groups', () => {
  it('names the site whose number only a site relation carries while it holds no outline, and not once it holds one', async () => {
    await pool.query(`DELETE FROM osm_objects WHERE (osm_type, osm_id) IN (('R', $1::bigint), ('W', $1::bigint + 1), ('W', $1::bigint + 2))`, [GROUP]);
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, geom)
       VALUES ('R', $1, '{"type": "site", "ref:whc": "1393"}', ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326))`,
      [GROUP],
    );
    expect(await rows('outline-only-in-a-site-relation')).toEqual([expect.objectContaining({ relation_id: String(GROUP) })]);
    // A member that is a line, kept as a point, outlines nothing; a member that is an area does (#2742).
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, geom, site_relations)
       VALUES ('W', $1, '{"barrier": "wall"}', ST_SetSRID(ST_MakePoint(34.964, 32.668), 4326), $2)`,
      [GROUP + 1, [`relation/${GROUP}`]],
    );
    expect(await rows('outline-only-in-a-site-relation')).toEqual([expect.objectContaining({ relation_id: String(GROUP) })]);
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, geom, site_relations)
       VALUES ('W', $1, '{"historic": "archaeological_site"}', ST_GeomFromText('POLYGON((34.96 32.66, 34.97 32.66, 34.97 32.67, 34.96 32.67, 34.96 32.66))', 4326), $2)`,
      [GROUP + 2, [`relation/${GROUP}`]],
    );
    expect(await rows('outline-only-in-a-site-relation')).toEqual([]);
    await pool.query(`DELETE FROM osm_objects WHERE osm_type = 'W' AND osm_id = $1`, [GROUP + 2]);
    await outline(site, CAVES);
    expect(await rows('outline-only-in-a-site-relation')).toEqual([]);
  });
});

describe('a site OpenStreetMap only groups, with parts', () => {
  it('still names a site whose only part a Wikidata statement names, and not one the list gives a component to (ADR-0242 decision 1)', async () => {
    await pool.query(`DELETE FROM osm_objects WHERE (osm_type, osm_id) IN (('R', $1::bigint), ('W', $1::bigint + 1), ('W', $1::bigint + 2))`, [GROUP]);
    await pool.query(
      `INSERT INTO osm_objects (osm_type, osm_id, tags, geom)
       VALUES ('R', $1, '{"type": "site", "ref:whc": "1393"}', ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326))`,
      [GROUP],
    );
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Tabun Cave (fixture)', ST_SetSRID(ST_MakePoint(34.9655, 32.6703), 4326))`, [PART]);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id)
       SELECT $1, $2, s.id, 'Q979100$0A1B2C3D' FROM experience_sources s WHERE s.id_scheme = 'wikidata-statement'`,
      [PART, SITE],
    );
    expect(await rows('outline-only-in-a-site-relation')).toEqual([expect.objectContaining({ relation_id: String(GROUP) })]);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location)
       VALUES ($1, $2, 10, '1393-001', 'Tabun Cave (fixture)', ST_SetSRID(ST_MakePoint(34.9655, 32.6703), 4326))`,
      [PART, SITE],
    );
    expect(await rows('outline-only-in-a-site-relation')).toEqual([]);
  });
});

describe('a part whose own outline is too far to stand on (#2816)', () => {
  it('names the part, the object, how far it lies and both points, and not once a curator placed the part', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Kebara Cave (fixture)', ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326))`,
      [PART],
    );
    const record = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, reported_location)
       VALUES ($1, $2, 10, '1393-001', '{Q9791001}', ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326)) RETURNING id`,
      [PART, SITE],
    )).rows[0].id;
    // The cave's 0.5 ha by its item alone, its edge 795 m north of the list's point.
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
       VALUES ($1, $2, 'outline', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(34.9638, 32.6755), 4326)::geography, 40)::geometry),
               '{way/2}', 'wikidata=Q9791001', 'local', now())`,
      [record, PART],
    );
    const check = byId('part-outline-held');
    const held = async () => (await pool.query<Record<string, unknown>>(check.sql)).rows
      .filter(row => Number(row.experience_id) === PART);

    const rowsHeld = await held();
    expect(rowsHeld).toHaveLength(1);
    expect(rowsHeld[0]).toMatchObject({ object: 'way/2', why: 'far', here: '32.66800, 34.96380' });
    expect(Number(rowsHeld[0].metres)).toBeGreaterThan(780);
    expect(Number(rowsHeld[0].metres)).toBeLessThan(810);
    expect(rowsHeld[0].on_outline).toMatch(/^32\.675\d{2}, 34\.96\d{3}$/);
    expect(check.describe(rowsHeld[0])).toBe(
      `Kebara Cave (fixture) (Sites of Human Evolution at Mount Carmel (fixture)): way/2 is its own outline and `
      + `lies ${String(rowsHeld[0].metres)} m from its pin at 32.66800, 34.96380, which stays there. A point on the `
      + `outline is ${String(rowsHeld[0].on_outline)} (experience ${PART})`,
    );

    await pool.query(
      `UPDATE experiences SET curated_fields = array_append(curated_fields, 'location')::varchar[] WHERE id = $1`, [PART],
    );
    expect(await held()).toEqual([]);
  });
});
