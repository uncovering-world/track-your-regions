import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { drawnGroundsOf, groundsOf } from '../controllers/experience/placeGrounds.js';
import { inTransaction, pool } from './index.js';
import { writeStatementPartRecords } from '../services/sync/statementPartWriter.js';

/**
 * A place's ground (ADR-0218 decisions 3 to 6, ADR-0232), against PostgreSQL:
 * the shape `default_shape()` gives it, the coordinate `place_ground()` keeps
 * or gives up for it, and the pin, box and zoom derived from what stays.
 *
 * The 1 km rule's parts are placed by geodesic distance and bearing from a
 * spot in the Vienna Woods (`ST_Project`), as the parcels of one estate would
 * lie. The real places are placed where they stand. Everything is deleted
 * before and after; the dependants cascade.
 */

const WHOLE = 923000;
const CENTRE = { lon: 16.25, lat: 48.2 };
const CURATOR = '00000000-0000-4000-8000-000000923999';

type Placed = [metres: number, bearing: number];

const point = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id BETWEEN 923000 AND 923999');
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/**
 * A whole made a whole by one statement, its parts standing from the centre in
 * this order: a curator's parts, or the World Heritage list's components.
 */
async function shapeOf(parts: Placed[], reason: 'curator' | 'component' = 'curator'): Promise<string | null> {
  const ids = parts.map((_, i) => WHOLE + 1 + i);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     SELECT p.id, 'Whole shape fixture ' || p.id,
            ST_Project(ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, p.metres, radians(p.bearing))::geometry
       FROM unnest($1::int[], $2::float8[], $3::float8[]) AS p(id, metres, bearing)`,
    [[WHOLE, ...ids], [0, ...parts.map(([metres]) => metres)], [0, ...parts.map(([, bearing]) => bearing)], CENTRE.lon, CENTRE.lat],
  );
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) SELECT $1, g, $3 FROM unnest($2::int[]) AS g`,
    [WHOLE, ids, reason],
  );
  const shape = await pool.query<{ shape: string }>('SELECT shape FROM experiences WHERE id = $1', [WHOLE]);
  return shape.rows[0].shape;
}

interface Ground {
  shape: string;
  location: string | null;
  claimed: string | null;
  pin: string | null;
  extent: number[] | null;
  zoom: number | null;
}

/** What the place holds of its ground, the points as text. */
async function groundOf(id: number): Promise<Ground> {
  const result = await pool.query<Ground>(
    `SELECT shape, ST_AsText(location) AS location, ST_AsText(claimed_location) AS claimed, ST_AsText(pin) AS pin,
            extent, shape_min_zoom AS zoom
       FROM experiences WHERE id = $1`,
    [id],
  );
  return result.rows[0];
}

/**
 * The outline or line of the place's kind record, as a run writes it (ADR-0232
 * decision 2): `geom` an SQL geometry, or null for none. The place's copy
 * follows by trigger.
 */
async function view(id: number, role: 'outline' | 'line', geom: string | null): Promise<void> {
  if (geom === null) {
    await pool.query('DELETE FROM record_geometries WHERE experience_id = $1 AND role = $2', [id, role]);
    return;
  }
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $2, ${geom}, '{way/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL ORDER BY r.id LIMIT 1
     ON CONFLICT (record_id, role) DO UPDATE SET geom = EXCLUDED.geom`,
    [id, role],
  );
}

/** A place of the source `source` (a Wikidata one, or UNESCO's by its number), at its point, its record of type `type` reporting the same point. */
async function place(id: number, name: string, source: string, type: string | null, at: [number, number]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1::int, $2, ${point(at[0], at[1])})`,
    [id, name],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id = 1 THEN $1::text ELSE 'Q' || $1::text END, $2, 'auto', NOW(), ${point(at[0], at[1])}
       FROM experience_sources s WHERE s.name = $3`,
    [id, type, source],
  );
}

/** A curator, for a pinned shape. */
async function curator(): Promise<number> {
  const result = await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  );
  return result.rows[0].id;
}

/** The place made a serial World Heritage site by a record of the list. */
async function onTheList(id: number): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, $1::text, 'auto', NOW() FROM experience_sources s WHERE s.id = 1`,
    [id],
  );
}

beforeEach(clear);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a record's default shape at the 1 km rule (ADR-0218)", () => {
  it('is an area with two parts 999.9 m apart, and none with two 1,000.1 m apart', async () => {
    // Either part is the origin, the two lying as near the centre; the other
    // reaches past half the rule, and the pair is measured.
    expect(await shapeOf([[0, 0], [999.9, 0]])).toBe('area');
    await clear();
    expect(await shapeOf([[0, 0], [1000.1, 0]])).toBe('none');
  });

  it('measures a pair 700 m or 720 m from the origin at right angles: 990 m apart an area, 1,018 m none', async () => {
    // The origin is the corner part, nearest the three's centre; both others
    // are within 1 km of it, so only measuring their pair settles the whole.
    expect(await shapeOf([[0, 0], [700, 0], [700, 90]])).toBe('area');
    await clear();
    expect(await shapeOf([[0, 0], [720, 0], [720, 90]])).toBe('none');
  });

  it('is none by a pair 1,200 m apart, each 600 m from the origin between them', async () => {
    expect(await shapeOf([[0, 0], [600, 0], [600, 180]])).toBe('none');
  });

  it('is an area with 40 parts on one spot, and with 40 parts all within 470 m of the first', async () => {
    expect(await shapeOf(Array.from({ length: 40 }, (): Placed => [0, 0]))).toBe('area');
    await clear();
    expect(await shapeOf(Array.from({ length: 40 }, (_, i): Placed => [i * 12, i * 9]))).toBe('area');
  });

  it('is an area with a gatehouse 700 m from 757 parcels within 150 m, measured from a parcel', async () => {
    // The gatehouse is the first part, and never the origin: measured from it,
    // every parcel would reach past half the rule and every pair be measured.
    // From a parcel near the centre only the gatehouse reaches that far, and no
    // parcel reaches the 300 m that would make a pair with it worth measuring.
    const parcels = Array.from({ length: 757 }, (_, i): Placed => [150 * Math.sqrt((i + 0.5) / 757), i * 137.508]);
    expect(await shapeOf([[700, 90], ...parcels])).toBe('area');
  });

  it('is none, with no coordinate and no pin, once a World Heritage record joins a whole its parts made an area', async () => {
    // Würzburg's two components lie 159 m apart; the list makes the site its parts.
    expect(await shapeOf([[0, 0], [159, 0]], 'component')).toBe('area');
    await onTheList(WHOLE);
    expect(await groundOf(WHOLE)).toMatchObject({ shape: 'none', location: null, pin: null, extent: null });
  });

  it('stays an area on the list when no part is a component, as the Bremen marketplace holding its Roland (#2125)', async () => {
    expect(await shapeOf([[0, 0], [40, 90]])).toBe('area');
    await onTheList(WHOLE);
    expect((await groundOf(WHOLE)).shape).toBe('area');
  });
});

describe('a World Heritage site whose last listed component leaves (ADR-0246 decision 3, ADR-0255, #2847)', () => {
  const SITE = 923500;
  const OTHER_SITE = 923501;
  const COMPONENT = 923502;
  const NEAR = 923503;
  const FAR = 923504;

  /** A place of no source, `metres` from the centre at `bearing`. */
  async function standing(id: number, metres: number, bearing: number): Promise<void> {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1::int, 'Part fixture ' || $1::int,
               ST_Project(ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)::geography, $2::float8, radians($3::float8))::geometry)`,
      [id, metres, bearing, CENTRE.lon, CENTRE.lat],
    );
  }

  /** A part a Wikidata statement claims, by its record in the whole. */
  async function claimed(whole: number, part: number): Promise<void> {
    const outcome = await inTransaction(client =>
      writeStatementPartRecords(client, [{ wholeId: whole, partId: part, statementId: `Q${whole}$${part}` }]));
    expect(outcome.written).toHaveLength(1);
  }

  /** A curator moves the component's line to the other site's list. */
  const moveComponent = () => pool.query(
    `UPDATE source_records SET whole_id = $2, external_id = $2::int || '-001' WHERE experience_id = $1 AND whole_id = $3 AND source_id = 10`,
    [COMPONENT, OTHER_SITE, SITE],
  );

  beforeEach(async () => {
    // A serial site with one component 100 m off, and a part a statement claims 40 m off.
    await place(SITE, 'A serial site (fixture)', 'UNESCO World Heritage Sites', null, [CENTRE.lon, CENTRE.lat]);
    await place(OTHER_SITE, 'Another serial site (fixture)', 'UNESCO World Heritage Sites', null, [CENTRE.lon + 1, CENTRE.lat]);
    await standing(COMPONENT, 100, 0);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1::int, $2::int, 10, $2::int || '-001', 'auto', NOW())`,
      [COMPONENT, SITE],
    );
    await standing(NEAR, 40, 90);
    await claimed(SITE, NEAR);
    expect(await groundOf(SITE)).toMatchObject({ shape: 'none', location: null, pin: null });
  });

  it('is an area again, at its own point, beside the part claimed within a walk', async () => {
    await moveComponent();
    const ground = await groundOf(SITE);
    expect(ground).toMatchObject({ shape: 'area', location: `POINT(${CENTRE.lon} ${CENTRE.lat})` });
    expect(ground.pin).toBe(ground.location);
  });

  it('is an area again when the component it loses is a part a statement claims too', async () => {
    // The pair stays, a Wikidata statement's now, and no longer the list's.
    await claimed(SITE, COMPONENT);
    await moveComponent();
    const part = await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [SITE, COMPONENT]);
    expect(part.rows).toEqual([{ reason: 'wikidata_part_of' }]);
    expect((await groundOf(SITE)).shape).toBe('area');
  });

  it('stays none where the parts it keeps lie more than 1 km apart', async () => {
    await standing(FAR, 1500, 270);
    await claimed(SITE, FAR);
    await moveComponent();
    expect(await groundOf(SITE)).toMatchObject({ shape: 'none', location: null, pin: null });
  });

  it("keeps a curator's pinned none", async () => {
    await pool.query('UPDATE experiences SET shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1', [SITE, await curator()]);
    await moveComponent();
    expect(await groundOf(SITE)).toMatchObject({ shape: 'none', location: null, pin: null });
  });

  it('makes a whole of no list an area again when a curator takes the part that lay apart away (ADR-0255)', async () => {
    // A memorial complex whose two parts, claimed by Wikidata statements, lie 1.5 km apart.
    const COMPLEX = 923505;
    await place(COMPLEX, 'A memorial complex (fixture)', 'Monuments & memorials', null, [CENTRE.lon, CENTRE.lat]);
    await standing(923506, 40, 90);
    await standing(923507, 1500, 270);
    await pool.query(
      "INSERT INTO experience_parts (whole_id, part_id, reason) SELECT $1, g, 'wikidata_part_of' FROM unnest($2::int[]) AS g",
      [COMPLEX, [923506, 923507]],
    );
    expect(await groundOf(COMPLEX)).toMatchObject({ shape: 'none', location: null, pin: null });
    // The near part alone stands within a walk: the shape follows what the whole holds now, an
    // area at the point its record reports, never the none it held.
    await pool.query('DELETE FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [COMPLEX, 923507]);
    const ground = await groundOf(COMPLEX);
    expect(ground).toMatchObject({ shape: 'area', location: `POINT(${CENTRE.lon} ${CENTRE.lat})` });
    expect(ground.pin).toBe(ground.location);
  });
});

describe("a place's ground (ADR-0218 decisions 3 to 6)", () => {
  // The Øresund Bridge's deck from Lernacken to Peberholm, across the strait.
  const ORESUND_DECK = "ST_GeomFromText('MULTILINESTRING((12.8794 55.5641, 12.7493 55.5718))', 4326)";
  // Charles Bridge across the Vltava, under 500 m.
  const CHARLES_DECK = "ST_GeomFromText('MULTILINESTRING((14.4076 50.0865, 14.4140 50.0860))', 4326)";

  it('makes the Øresund Bridge a line on its deck, pinned on it mid-strait, and keeps Charles Bridge a point', async () => {
    await place(923100, 'Øresund Bridge', 'Bridges & engineering marvels', 'bridge', [12.8197, 55.5751]);
    await place(923101, 'Charles Bridge', 'Bridges & engineering marvels', 'bridge', [14.4114, 50.0865]);
    await view(923100, 'line', ORESUND_DECK);
    await view(923101, 'line', CHARLES_DECK);

    const oresund = await groundOf(923100);
    expect(oresund).toMatchObject({ shape: 'line', location: null, claimed: null, zoom: expect.closeTo(6.2415, 3) });
    expect(oresund.extent).toHaveLength(4);
    const onDeck = await pool.query<{ metres: number; mid: number }>(
      `SELECT ST_Distance(pin::geography, path::geography) AS metres,
              ST_Distance(pin::geography, ST_Centroid(path)::geography) AS mid
         FROM experiences WHERE id = 923100`,
    );
    // On the deck as drawn in degrees; the geodesic deck bows from it by a couple of metres.
    expect(onDeck.rows[0].metres).toBeLessThan(5);
    expect(onDeck.rows[0].mid).toBeLessThan(100);

    expect(await groundOf(923101)).toMatchObject({
      shape: 'point', location: 'POINT(14.4114 50.0865)', pin: 'POINT(14.4114 50.0865)', extent: null, zoom: null,
    });
  });

  it("takes a curator's coordinate back when the bridge's line goes, and the reported point where none was claimed", async () => {
    await place(923100, 'Øresund Bridge', 'Bridges & engineering marvels', 'bridge', [12.8197, 55.5751]);
    await pool.query(
      `UPDATE experiences SET location = ${point(12.82, 55.57)}, curated_fields = ARRAY['location']::varchar[] WHERE id = 923100`,
    );
    await view(923100, 'line', ORESUND_DECK);
    expect(await groundOf(923100)).toMatchObject({ shape: 'line', location: null, claimed: 'POINT(12.82 55.57)' });

    await view(923100, 'line', null);
    expect(await groundOf(923100)).toMatchObject({
      shape: 'point', location: 'POINT(12.82 55.57)', claimed: null, pin: 'POINT(12.82 55.57)', extent: null,
    });

    // A released claim takes the claimed point with it, though the line still stands.
    await pool.query(`UPDATE experiences SET location = ${point(12.82, 55.57)} WHERE id = 923100`);
    await view(923100, 'line', ORESUND_DECK);
    expect(await groundOf(923100)).toMatchObject({ location: null, claimed: 'POINT(12.82 55.57)' });
    await pool.query("UPDATE experiences SET curated_fields = '{}' WHERE id = 923100");
    expect(await groundOf(923100)).toMatchObject({ location: null, claimed: null });
    await view(923100, 'line', null);
    expect(await groundOf(923100)).toMatchObject({ shape: 'point', location: 'POINT(12.8197 55.5751)', claimed: null });
  });

  it('loses the Øresund Bridge its line with its kind record, and leaves it no point to stand at', async () => {
    // A merge or a separation moves the record that types it a bridge, its line and its reported point with it.
    await place(923100, 'Øresund Bridge', 'Bridges & engineering marvels', 'bridge', [12.8197, 55.5751]);
    await view(923100, 'line', ORESUND_DECK);
    expect(await groundOf(923100)).toMatchObject({ shape: 'line', location: null, zoom: expect.closeTo(6.2415, 3) });
    await pool.query('DELETE FROM source_records WHERE experience_id = 923100');
    expect(await groundOf(923100)).toMatchObject({ shape: 'none', location: null, pin: null, extent: null });
  });

  it('makes Palace Square an area holding its coordinate, and an area on its own outline once it holds one', async () => {
    await place(923110, 'Palace Square', 'Squares & streets', 'square', [30.3157, 59.9391]);
    expect(await groundOf(923110)).toMatchObject({
      shape: 'area', location: 'POINT(30.3157 59.9391)', pin: 'POINT(30.3157 59.9391)', extent: null,
    });

    await view(923110, 'outline', 'ST_Multi(ST_MakeEnvelope(30.3135, 59.938, 30.318, 59.9402, 4326))');
    const square = await groundOf(923110);
    expect(square).toMatchObject({ shape: 'area', location: null });
    [30.3135, 59.938, 30.318, 59.9402].forEach((edge, i) => expect(square.extent?.[i]).toBeCloseTo(edge, 9));
    const inside = await pool.query<{ inside: boolean }>('SELECT ST_Within(pin, boundary) AS inside FROM experiences WHERE id = 923110');
    expect(inside.rows[0].inside).toBe(true);

    await view(923110, 'outline', null);
    expect(await groundOf(923110)).toMatchObject({ shape: 'area', location: 'POINT(30.3157 59.9391)', extent: null, zoom: null });
  });

  it("keeps the Pergamon Altar's coordinate in Berlin under the outline of Pergamon in Turkey", async () => {
    // statements-073: an outline 1,700 km away is not the altar's ground, even once a curator makes it an area.
    await place(923120, 'Pergamon Altar', 'Monuments & memorials', null, [13.3966, 52.5212]);
    await view(923120, 'outline', 'ST_Multi(ST_MakeEnvelope(27.18, 39.12, 27.19, 39.13, 4326))');
    expect(await groundOf(923120)).toMatchObject({ shape: 'point', location: 'POINT(13.3966 52.5212)' });

    await pool.query(
      "UPDATE experiences SET shape = 'area', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [923120, await curator()],
    );
    expect(await groundOf(923120)).toMatchObject({
      shape: 'area', location: 'POINT(13.3966 52.5212)', pin: 'POINT(13.3966 52.5212)', extent: null,
    });
  });

  it("lets a curator's shape stand, but never over a serial World Heritage site, which has no pin", async () => {
    // entities-064 and entities-015: the Struve Geodetic Arc is its stations and has no dot of its own.
    expect(await shapeOf([[0, 0], [300, 0]], 'component')).toBe('area');
    const by = await curator();
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [WHOLE, by]);
    expect(await groundOf(WHOLE)).toMatchObject({ shape: 'none', location: null, pin: null });

    await pool.query(`UPDATE experiences SET shape = 'point', location = ${point(16.25, 48.2)} WHERE id = $1`, [WHOLE]);
    expect(await groundOf(WHOLE)).toMatchObject({ shape: 'point', location: 'POINT(16.25 48.2)', pin: 'POINT(16.25 48.2)' });

    await onTheList(WHOLE);
    expect(await groundOf(WHOLE)).toMatchObject({ shape: 'none', location: null, pin: null });
  });
});

describe('an outline of its own of a hectare or more (ADR-0239)', () => {
  // A circle of `metres` round the point, as an outline: a 32-gon, 0.6 % short of the circle.
  const round = (lon: number, lat: number, metres: number) =>
    `ST_Multi(ST_Buffer(${point(lon, lat)}::geography, ${metres})::geometry)`;

  /** The area of the place's outline in hectares, so a spec says which side of the hectare it stands. */
  async function hectares(id: number): Promise<number> {
    const result = await pool.query<{ ha: number }>('SELECT ST_Area(boundary::geography) / 10000 AS ha FROM experiences WHERE id = $1', [id]);
    return result.rows[0].ha;
  }

  /** The place's World Heritage record, inscribed with `ha` hectares. */
  async function inscribed(id: number, ha: number): Promise<void> {
    await pool.query(
      `INSERT INTO record_heritage_inscriptions (record_id, area_ha)
       SELECT r.id, $2 FROM source_records r WHERE r.experience_id = $1 AND r.source_id = 1 AND r.kind_id IS NOT NULL`,
      [id, ha],
    );
  }

  it("makes Amiens Cathedral's 1.37 ha an area on its outline, and keeps Cologne Cathedral's 0.80 ha a pin", async () => {
    await place(923200, 'Amiens Cathedral', 'Places of worship', 'cathedral', [2.3022, 49.8946]);
    await place(923201, 'Cologne Cathedral', 'Places of worship', 'cathedral', [6.9583, 50.9413]);
    await view(923200, 'outline', round(2.3022, 49.8946, 66.2));
    await view(923201, 'outline', round(6.9583, 50.9413, 50.6));
    expect(await hectares(923200)).toBeGreaterThan(1);
    expect(await hectares(923201)).toBeLessThan(1);

    expect(await groundOf(923200)).toMatchObject({ shape: 'area', location: null, pin: expect.any(String), zoom: expect.closeTo(12.38, 1) });
    expect(await groundOf(923201)).toMatchObject({
      shape: 'point', location: 'POINT(6.9583 50.9413)', pin: 'POINT(6.9583 50.9413)', extent: null, zoom: null,
    });
  });

  it('keeps a point whose outline lies 1.5 km off it a pin, and takes it as an area once the outline reaches it', async () => {
    // statements-073's rule, as the check outline-away-from-its-place asks it.
    await place(923202, 'Stray outline fixture', 'Archaeology', null, [16.25, 48.2]);
    await view(923202, 'outline', round(16.2701, 48.2, 60));
    expect(await groundOf(923202)).toMatchObject({ shape: 'point', location: 'POINT(16.25 48.2)' });

    await view(923202, 'outline', null);
    await view(923202, 'outline', round(16.2601, 48.2, 60));
    expect(await groundOf(923202)).toMatchObject({ shape: 'area', location: null });
  });

  it("draws the Palaces and Parks of Potsdam from the zoom of Sanssouci, its largest park, not of the box round all six", async () => {
    // Sanssouci, 2 km across, and the New Garden 8 km east by its 11 ha stand-in.
    await place(923203, 'Palaces and Parks of Potsdam and Berlin', 'Monuments & memorials', null, [13.04, 52.404]);
    await view(923203, 'outline', `ST_Multi(ST_Union(ST_MakeEnvelope(13.025, 52.398, 13.055, 52.41, 4326),
      ST_MakeEnvelope(13.14, 52.41, 13.145, 52.413, 4326)))`);

    const potsdam = await groundOf(923203);
    expect(potsdam).toMatchObject({ shape: 'area', location: null });
    const zooms = await pool.query<{ sanssouci: number; box: number }>(
      `SELECT extent_min_zoom(ground_extent(ST_MakeEnvelope(13.025, 52.398, 13.055, 52.41, 4326))) AS sanssouci,
              extent_min_zoom(extent) AS box FROM experiences WHERE id = 923203`,
    );
    expect(potsdam.zoom).toBe(zooms.rows[0].sanssouci);
    expect(zooms.rows[0].box).toBeLessThan(zooms.rows[0].sanssouci);
  });

  it("keeps Lumbini a pin under an outline over three times its property, and an area once the inscribed area allows it", async () => {
    await place(923204, 'Lumbini', 'UNESCO World Heritage Sites', null, [83.276, 27.469]);
    await inscribed(923204, 2);
    await view(923204, 'outline', round(83.276, 27.469, 150));
    expect(await groundOf(923204)).toMatchObject({ shape: 'point', location: 'POINT(83.276 27.469)' });

    // The inscription's trigger settles the place: 7 ha is no longer over three times 3 ha.
    await pool.query(
      'UPDATE record_heritage_inscriptions SET area_ha = 3 WHERE record_id IN (SELECT id FROM source_records WHERE experience_id = $1)',
      [923204],
    );
    expect(await groundOf(923204)).toMatchObject({ shape: 'area', location: null });
  });

  it("lets a curator's point stand over an outline of 2 ha", async () => {
    await place(923205, 'Pinned point fixture', 'Archaeology', null, [16.25, 48.2]);
    await pool.query(
      "UPDATE experiences SET shape = 'point', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [923205, await curator()],
    );
    await view(923205, 'outline', round(16.25, 48.2, 80));
    expect(await groundOf(923205)).toMatchObject({ shape: 'point', location: 'POINT(16.25 48.2)', zoom: null });
  });
});

describe('a serial object holds no ground of its own (ADR-0242)', () => {
  /** An outline of 100 m round each part's pin, as the areas tagged with the Berlin Modernism Housing Estates' number hold their estates. */
  const roundTheParts = `(SELECT ST_Multi(ST_Union(ST_Buffer(pin::geography, 100)::geometry))
                            FROM experiences WHERE id BETWEEN ${WHOLE + 1} AND ${WHOLE + 99})`;

  it('is drawn by its parts alone, with no zoom, pin or frame, whatever outline a source still gives it', async () => {
    // The list's components, as the six estates are the Berlin Modernism Housing Estates' own.
    expect(await shapeOf([[0, 0], [3000, 0], [3000, 90]], 'component')).toBe('none');
    await onTheList(WHOLE);
    await view(WHOLE, 'outline', roundTheParts);

    expect(await groundOf(WHOLE)).toMatchObject({ shape: 'none', location: null, pin: null, extent: null, zoom: null });
    // Neither the region's batch nor its own read sends the whole a ground: each part is drawn as its own.
    expect(await groundsOf([WHOLE])).toEqual({});
    expect(await drawnGroundsOf([WHOLE])).toEqual({});
  });
});
