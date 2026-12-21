import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { placedByLines } from '../../../db/pathWriter.js';
import { STREET_HIGHWAYS, STREET_REACH_M } from '../../dumps/osm/layerStreets.js';
import { streetLinedItems, writeStreetLines } from './streetLines.js';

/**
 * A street's and a promenade's own line, read from the OpenStreetMap layer
 * onto their Squares & streets records (ADR-0240), against PostgreSQL.
 *
 * The fixture is shaped on the real cases measured on the development layer
 * on 2026-12-03: a street drawn as La Rambla is, two carriageways and a
 * pedestrian middle carrying its item, a pedestrian area around the middle,
 * and beside them a sidewalk and a crossing carrying its item or its name, a
 * footway of its name, a building of its item, and a way of its item in
 * another town 290 km away, as a Národní there is; a street only its street
 * relation carries, as Nevsky Prospect's whole length is, with a house among
 * its members; a lane matched only by the name of its footway, as The
 * Shambles; a promenade drawn only as a pedestrian area, as Stradun; a
 * refused street; a square whose item a pedestrian way carries; and a street
 * at St Petersburg's latitude whose two pieces lie 800 m apart east–west.
 * Fixture
 * items, not real ones; everything is deleted before and after, the
 * dependants cascade.
 */

const RAMBLA = 9963;
const NEVSKY = 9964;
const SHAMBLES = 9965;
const REFUSED = 9966;
const SQUARE = 9967;
const STRADUN = 9968;
const GAPPED = 9969;
const PLACES = [RAMBLA, NEVSKY, SHAMBLES, REFUSED, SQUARE, STRADUN, GAPPED];
const ITEM = (place: number) => `Q${place}01`;
const AT = new Date('2026-12-03T00:00:00Z');
const CUT = { highways: STREET_HIGHWAYS, reachM: STREET_REACH_M };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_id BETWEEN 99630001 AND 99639999');
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

async function place(id: number, type: string, lon: number, lat: number, state: 'auto' | 'pending' = 'auto'): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, `Street fixture ${id}`, lon, lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $2, $3, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, ST_SetSRID(ST_MakePoint($5, $6), 4326)
       FROM experience_sources s WHERE s.id = 9`,
    [id, ITEM(id), type, state, lon, lat],
  );
}

/** A layer object carrying `item` by its tag (`tagged`) or drawn as its line by name (`street_item`, ADR-0194). */
async function object(type: string, id: number, tags: Record<string, string>, wkt: string, item: { tagged?: string; named?: string }): Promise<void> {
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, street_item, geom) VALUES ($1, $2, $3, $4, $5, ST_GeomFromText($6, 4326))',
    [type, id, item.tagged ? { ...tags, wikidata: item.tagged } : tags, item.tagged ?? null, item.named ?? null, wkt],
  );
}

/** The line each fixture place's records hold: the objects it was read from. */
const lines = async () => (await pool.query<{ experience_id: number; object_refs: string[] }>(
  `SELECT experience_id, object_refs FROM record_geometries
    WHERE experience_id = ANY($1::int[]) AND role = 'line' ORDER BY experience_id`, [PLACES],
)).rows;

const refsOf = async (place: number) => (await lines()).find(row => row.experience_id === place)?.object_refs;

const rectangle = (west: number, south: number, east: number, north: number) =>
  `POLYGON((${west} ${south}, ${east} ${south}, ${east} ${north}, ${west} ${north}, ${west} ${south}))`;

beforeEach(async () => {
  await clear();
  const rambla = { tagged: ITEM(RAMBLA), named: ITEM(RAMBLA) };
  await place(RAMBLA, 'street', 2.17, 41.385);
  // The street itself: two carriageways and the pedestrian middle, 1.1 km long.
  await object('W', 99630001, { highway: 'living_street', name: 'Rambla' }, 'LINESTRING(2.1695 41.380, 2.1695 41.390)', rambla);
  await object('W', 99630002, { highway: 'living_street', name: 'Rambla' }, 'LINESTRING(2.1705 41.380, 2.1705 41.390)', rambla);
  await object('W', 99630003, { highway: 'pedestrian', name: 'Rambla' }, 'LINESTRING(2.170 41.380, 2.170 41.390)', rambla);
  await object('W', 99630004, { highway: 'pedestrian', area: 'yes', name: 'Rambla' }, rectangle(2.1698, 41.381, 2.1702, 41.389), rambla);
  // Beside it: a sidewalk carrying the item, a crossing and a footway of its name.
  await object('W', 99630005, { highway: 'footway', footway: 'sidewalk', name: 'Rambla' }, 'LINESTRING(2.1708 41.380, 2.1708 41.390)', rambla);
  await object('W', 99630006, { highway: 'footway', footway: 'crossing', name: 'Rambla' }, 'LINESTRING(2.1690 41.385, 2.1710 41.385)', { named: ITEM(RAMBLA) });
  await object('W', 99630007, { highway: 'footway', name: 'Rambla' }, 'LINESTRING(2.1692 41.380, 2.1692 41.390)', { named: ITEM(RAMBLA) });
  // Not the street: a building of its item, and a way of its item in another town.
  await object('W', 99630008, { building: 'yes' }, rectangle(2.1710, 41.384, 2.1712, 41.386), { tagged: ITEM(RAMBLA) });
  await object('W', 99630009, { highway: 'primary' }, 'LINESTRING(5.0 43.0, 5.0 43.01)', { tagged: ITEM(RAMBLA) });

  // Only its street relation carries it: its carriageways run 4 km, a house among its members.
  await place(NEVSKY, 'street', 30.33, 59.935, 'pending');
  await object('R', 99630010, { type: 'street', name: 'Nevsky' },
    'GEOMETRYCOLLECTION(LINESTRING(30.31 59.935, 30.33 59.935), LINESTRING(30.33 59.935, 30.38 59.935), '
      + 'LINESTRING(30.32 59.936, 30.321 59.936, 30.321 59.9365, 30.32 59.936), POINT(30.34 59.936))',
    { tagged: ITEM(NEVSKY) });

  // A lane only the name of its footway draws.
  await place(SHAMBLES, 'street', -1.0805, 53.9595);
  await object('W', 99630021, { highway: 'footway', name: 'Shambles' }, 'LINESTRING(-1.0811 53.9592, -1.0801 53.9598)', { named: ITEM(SHAMBLES) });

  // A refused street, and a square whose item a pedestrian way carries: neither is a line.
  await place(REFUSED, 'street', 12.0, 50.0);
  await object('W', 99630030, { highway: 'residential' }, 'LINESTRING(11.995 50.0, 12.005 50.0)', { tagged: ITEM(REFUSED) });
  await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [REFUSED]);
  await place(SQUARE, 'square', 13.0, 50.0);
  await object('W', 99630040, { highway: 'pedestrian' }, 'LINESTRING(12.999 50.0, 13.001 50.0)', { tagged: ITEM(SQUARE) });

  // A promenade drawn only as a pedestrian area.
  await place(STRADUN, 'promenade', 18.109, 42.641);
  await object('W', 99630050, { highway: 'pedestrian', area: 'yes' }, rectangle(18.1075, 42.6408, 18.1105, 42.6412), { tagged: ITEM(STRADUN) });

  // At 60°N, two tagged pieces 0.0145° of longitude apart: 806 m on the ground, the far one 1.4 km from the point.
  await place(GAPPED, 'street', 30.30, 59.95);
  await object('W', 99630060, { highway: 'primary' }, 'LINESTRING(30.30 59.95, 30.31 59.95)', { tagged: ITEM(GAPPED) });
  await object('W', 99630061, { highway: 'primary' }, 'LINESTRING(30.3245 59.95, 30.335 59.95)', { tagged: ITEM(GAPPED) });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a street's line from the layer (ADR-0240)", () => {
  it('is its carriageways, its middle and its pedestrian area, never a sidewalk, a crossing, a footway beside it, a building or a namesake far away', async () => {
    const written = await writeStreetLines(AT, CUT);
    expect(written.changed.filter(id => PLACES.includes(id))).toEqual([RAMBLA, NEVSKY, SHAMBLES, STRADUN, GAPPED]);
    expect(await refsOf(RAMBLA)).toEqual(['way/99630001', 'way/99630002', 'way/99630003', 'way/99630004']);
    const drawn = await pool.query<{ span: boolean; far: boolean }>(
      `SELECT ST_Length(ST_LongestLine(geom, geom)::geography) BETWEEN 1100 AND 1150 AS span,
              ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(5.0, 43.0), 4326)::geography, 100000) AS far
         FROM record_geometries WHERE experience_id = $1 AND role = 'line'`, [RAMBLA],
    );
    expect(drawn.rows).toEqual([{ span: true, far: false }]);
  });

  it("is a relation's open members, not its house, where only the relation carries the street", async () => {
    await writeStreetLines(AT, CUT);
    expect(await refsOf(NEVSKY)).toEqual(['relation/99630010']);
    const drawn = await pool.query<{ line: string }>(
      `SELECT ST_AsText(geom) AS line FROM record_geometries WHERE experience_id = $1 AND role = 'line'`, [NEVSKY],
    );
    expect(drawn.rows).toEqual([{ line: 'MULTILINESTRING((30.31 59.935,30.33 59.935,30.38 59.935))' }]);
  });

  it('takes a footway of its name where no carriageway is the street', async () => {
    await writeStreetLines(AT, CUT);
    expect(await refsOf(SHAMBLES)).toEqual(['way/99630021']);
  });

  it('keeps a piece a kilometre away east–west as one street at 60°N, where a degree of longitude is half as long', async () => {
    await writeStreetLines(AT, CUT);
    expect(await refsOf(GAPPED)).toEqual(['way/99630060', 'way/99630061']);
  });

  it("takes a pedestrian area's ring where nothing else draws the street", async () => {
    await writeStreetLines(AT, CUT);
    expect(await refsOf(STRADUN)).toEqual(['way/99630050']);
  });

  it('draws no line for a refused street or a square', async () => {
    await writeStreetLines(AT, CUT);
    expect((await lines()).map(row => row.experience_id)).toEqual([RAMBLA, NEVSKY, SHAMBLES, STRADUN, GAPPED]);
    expect(await streetLinedItems()).toEqual(expect.arrayContaining([ITEM(RAMBLA), ITEM(NEVSKY), ITEM(SHAMBLES), ITEM(STRADUN)]));
    expect(await streetLinedItems()).not.toContain(ITEM(REFUSED));
    expect(await streetLinedItems()).not.toContain(ITEM(SQUARE));
  });

  it('gives the place its line: its coordinate gives way, its pin stands on the line, and the build places it', async () => {
    await writeStreetLines(AT, CUT);
    const held = await pool.query<{ shape: string; located: boolean; pinned: boolean; framed: boolean }>(
      `SELECT shape, location IS NOT NULL AS located, ST_DWithin(pin::geography, path::geography, 1) AS pinned, extent IS NOT NULL AS framed
         FROM experiences WHERE id = $1`, [RAMBLA],
    );
    expect(held.rows).toEqual([{ shape: 'line', located: false, pinned: true, framed: true }]);
    expect(await placedByLines()).toEqual(expect.arrayContaining([RAMBLA, NEVSKY, SHAMBLES, STRADUN]));
  });

  it('answers a change only once, and takes a line away with its objects or its admission', async () => {
    await writeStreetLines(AT, CUT);
    expect((await writeStreetLines(AT, CUT)).changed.filter(id => PLACES.includes(id))).toEqual([]);

    await pool.query('DELETE FROM osm_objects WHERE osm_id = 99630010');
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [SHAMBLES]);
    expect((await writeStreetLines(AT, CUT)).changed.filter(id => PLACES.includes(id))).toEqual([NEVSKY, SHAMBLES]);
    expect((await lines()).map(row => row.experience_id)).toEqual([RAMBLA, STRADUN, GAPPED]);
    const back = await pool.query<{ located: boolean }>('SELECT location IS NOT NULL AS located FROM experiences WHERE id = $1', [NEVSKY]);
    expect(back.rows).toEqual([{ located: true }]);
  });
});

describe("a run's read of some places' street lines (#3293)", () => {
  it("writes the lines of those places alone, as the build draws them, and reads no untouched street", async () => {
    const written = await writeStreetLines(AT, CUT, [RAMBLA, SHAMBLES]);
    expect(written.changed).toEqual([RAMBLA, SHAMBLES]);
    expect((await lines()).map(row => row.experience_id)).toEqual([RAMBLA, SHAMBLES]);
    expect(await refsOf(RAMBLA)).toEqual(['way/99630001', 'way/99630002', 'way/99630003', 'way/99630004']);
    expect(await refsOf(SHAMBLES)).toEqual(['way/99630021']);
  });

  it("takes away no line of a place outside them, even one whose objects are gone", async () => {
    await writeStreetLines(AT, CUT);
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 99630010');
    // Nevsky's relation is gone, but the run did not touch Nevsky: its line stays for the build to judge.
    expect((await writeStreetLines(AT, CUT, [RAMBLA])).changed).toEqual([]);
    expect(await refsOf(NEVSKY)).toEqual(['relation/99630010']);
    expect((await writeStreetLines(AT, CUT, [NEVSKY])).changed).toEqual([NEVSKY]);
    expect(await refsOf(NEVSKY)).toBeUndefined();
  });
});
