import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { experienceLocationsQuerySchema, regionLocationsQuerySchema } from '../../types/index.js';
import { getExperienceLocations, getRegionExperienceLocations } from './experienceLocationController.js';
import { drawnGroundsOf, groundShapesInView, groundsOf } from './placeGrounds.js';

/**
 * What a region's batch sends a map to draw an area or a line by (ADR-0218
 * decision 5, #2652), against PostgreSQL. The places stand where the real ones
 * do: Naqsh-e Jahan Square, its 523 m frame drawn as a rectangle, the Øresund
 * Bridge's deck, Museum Island, an area by its 43 ha outline (ADR-0239),
 * Cologne Cathedral, whose 0.8 ha outline leaves it a point, Charles Bridge, a
 * line too short to be one, and the Okavango Delta's 50 km stand-in, drawn
 * whole and never along its fence, a delta of 4,000 channel mouths that its
 * frame's cut keeps every one of, and Toronto's PATH, 25 passages of 40
 * stretches of tunnel each. The Forth Bridge is a World
 * Heritage site a visitor sees whose bridge record waits for a curator, and the
 * Great Belt's East Bridge waits in every kind. Everything is deleted before
 * and after.
 */

const SQUARE = 926200;
const ORESUND = 926201;
const ISLAND = 926202;
const CHARLES = 926203;
const FORTH = 926204;
const GREAT_BELT = 926205;
const CATHEDRAL = 926206;
const OKAVANGO = 926207;
const DELTA = 926208;
const PATH = 926209;
const PLACES = [SQUARE, ORESUND, ISLAND, CHARLES, FORTH, GREAT_BELT, CATHEDRAL, OKAVANGO, DELTA, PATH];
/** A world view and a region of the fixture's own, which only its places stand in. */
const WORLD_VIEW = 926200;
const REGION = 926200;
/** A second region the map is looking into, and a region below it holding Museum Island. */
const VIEWED = 926201;
const BERLIN = 926202;

const point = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

/** The place's record in the kind of the source `source`, of type `type`, reporting `at`, passed or waiting for a curator. */
async function record(
  id: number, source: string, type: string | null, at: [number, number], state: 'auto' | 'pending' = 'auto',
): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id = 1 THEN $1::text ELSE 'Q' || $1::text END, $2, $4::text, CASE WHEN $4::text = 'auto' THEN NOW() END, ${point(at[0], at[1])}
       FROM experience_sources s WHERE s.name = $3`,
    [id, type, source, state],
  );
}

/** A place of the source `source`, at its point, its record of type `type` reporting the same point. */
async function place(
  id: number, name: string, source: string, type: string | null, at: [number, number], state: 'auto' | 'pending' = 'auto',
): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${point(at[0], at[1])})`, [id, name]);
  await record(id, source, type, at, state);
}

/**
 * The outline or line of the place's record in the source `source`, its first
 * kind record where none is named, as a run writes it; the place's copy
 * follows by trigger.
 */
async function view(id: number, role: 'outline' | 'line', geom: string, source?: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $2, ${geom}, '{way/1}', 'local', NOW()
       FROM source_records r JOIN experience_sources s ON s.id = r.source_id
      WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL AND ($3::text IS NULL OR s.name = $3)
      ORDER BY r.id LIMIT 1`,
    [id, role, source ?? null],
  );
}

/** The place standing in the fixture's region, and its place there as placement writes it of its ground. */
async function standsInRegion(id: number, region = REGION): Promise<void> {
  await pool.query(
    `INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'point') ON CONFLICT DO NOTHING`,
    [id, region],
  );
  await pool.query('SELECT refresh_place_regions($1::int[])', [[id]]);
}

beforeEach(async () => {
  await clear();
  await place(SQUARE, 'Naqsh-e Jahan Square', 'Squares & streets', 'square', [51.6774, 32.6578]);
  // Its south edge bends 2 m out at its middle, which a screen shows from
  // zoom 15; its north edge bends 5 cm, which none shows.
  await view(SQUARE, 'outline', `ST_GeomFromText('MULTIPOLYGON(((51.67616 32.65548, 51.6774347 32.6554617, 51.67871 32.65548,
    51.67871 32.66018, 51.67743 32.6601805, 51.67616 32.66018, 51.67616 32.65548)))', 4326)`);
  await place(ORESUND, 'Øresund Bridge', 'Bridges & engineering marvels', 'bridge', [12.8197, 55.5751]);
  await view(ORESUND, 'line', "ST_GeomFromText('MULTILINESTRING((12.8794 55.5641, 12.7493 55.5718))', 4326)");
  await place(ISLAND, 'Museum Island', 'Art Museums', null, [13.3977, 52.5194]);
  await view(ISLAND, 'outline', `ST_GeomFromText('MULTIPOLYGON(((13.3936 52.5165, 13.4030 52.5165, 13.4030 52.5225,
    13.3936 52.5225, 13.3936 52.5165)))', 4326)`);
  await place(CATHEDRAL, 'Cologne Cathedral', 'Places of worship', 'cathedral', [6.9583, 50.9413]);
  await view(CATHEDRAL, 'outline', `ST_Multi(ST_Buffer(${point(6.9583, 50.9413)}::geography, 50.6)::geometry)`);
  // 4,000 vertices, each 78 m from the next: half a pixel at zoom 18 keeps every one.
  await place(OKAVANGO, 'Okavango Delta', 'UNESCO World Heritage Sites', null, [22.9, -19.3]);
  await view(OKAVANGO, 'outline', `ST_Multi(ST_Buffer(${point(22.9, -19.3)}::geography, 50000, 1000)::geometry)`);
  // 4,000 vertices 4 km in and out: every one is wider than its frame's 50 m cut.
  await place(DELTA, 'Okavango Delta channels', 'UNESCO World Heritage Sites', null, [22.9, -19.3]);
  await view(DELTA, 'outline', `ST_Multi(ST_SetSRID(ST_MakePolygon(ST_AddPoint(ST_MakeLine(ARRAY(
    SELECT ST_MakePoint(22.9 + r * cos(a) / cos(radians(19.3)), -19.3 + r * sin(a))
      FROM generate_series(0, 3999) i, LATERAL (SELECT 2 * pi() * i / 4000 AS a, CASE WHEN i % 2 = 0 THEN 0.45 ELSE 0.41 END AS r) v
     ORDER BY i)), ST_MakePoint(22.9 + 0.45 / cos(radians(19.3)), -19.3))), 4326))`);
  // 25 passages 33 m apart, each of 40 stretches 16 m long end to end, as a
  // network's ways are: two vertices each, which no cut takes.
  await place(PATH, 'PATH', 'Squares & streets', 'street', [-79.3815, 43.6477]);
  await view(PATH, 'line', `ST_SetSRID(ST_Collect(ARRAY(
    SELECT ST_MakeLine(ST_MakePoint(-79.3875 + c * 0.0002, 43.6440 + r * 0.0003), ST_MakePoint(-79.3873 + c * 0.0002, 43.6440 + r * 0.0003))
      FROM generate_series(0, 24) r, generate_series(0, 39) c)), 4326)`);
  await place(CHARLES, 'Charles Bridge', 'Bridges & engineering marvels', 'bridge', [14.4114, 50.0865]);
  await view(CHARLES, 'line', "ST_GeomFromText('MULTILINESTRING((14.4076 50.0865, 14.4140 50.0860))', 4326)");

  await pool.query(`INSERT INTO world_views (id, name, is_default, tile_version) VALUES ($1, 'Grounds fixture', false, 0)`, [WORLD_VIEW]);
  await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Firth of Forth and the Great Belt')`, [REGION, WORLD_VIEW]);
  // The Forth Bridge is offered as a World Heritage site; its bridge record,
  // whose 2.5 km deck the layer read, waits for a curator (ADR-0235 decision 5).
  await place(FORTH, 'The Forth Bridge', 'UNESCO World Heritage Sites', null, [-3.3875, 56.0005]);
  await record(FORTH, 'Bridges & engineering marvels', 'bridge', [-3.3875, 56.0005], 'pending');
  await view(FORTH, 'line', "ST_GeomFromText('MULTILINESTRING((-3.3884 55.9896, -3.3864 56.0127))', 4326)",
    'Bridges & engineering marvels');
  await standsInRegion(FORTH);
  // The Great Belt's East Bridge waits in every kind: no visitor sees it, nor its deck.
  await place(GREAT_BELT, 'Great Belt East Bridge', 'Bridges & engineering marvels', 'bridge', [11.0300, 55.3360], 'pending');
  await view(GREAT_BELT, 'line', "ST_GeomFromText('MULTILINESTRING((10.9905 55.3291, 11.0889 55.3434))', 4326)");
  await standsInRegion(GREAT_BELT);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the grounds a region sends', () => {
  it('sends the square as its outline from zoom 11, the bridge as its line from zoom 7 and Museum Island as its outline, each with its pin', async () => {
    const grounds = await drawnGroundsOf([SQUARE, ORESUND, ISLAND, CHARLES, CATHEDRAL]);

    expect(Object.keys(grounds).sort()).toEqual([String(SQUARE), String(ORESUND), String(ISLAND)].sort());
    expect(grounds[SQUARE]).toMatchObject({ shape: 'area', shape_min_zoom: 11, geometry: { type: 'MultiPolygon' } });
    expect(grounds[ORESUND]).toMatchObject({ shape: 'line', shape_min_zoom: 7, geometry: { type: 'MultiLineString' } });
    expect(grounds[ISLAND]).toMatchObject({ shape: 'area', geometry: { type: 'MultiPolygon' } });

    // The square's pin stands inside its outline, inside the frame the map flies to.
    const { extent, pin } = grounds[SQUARE];
    if (!extent || !pin) throw new Error('the square stands on its outline');
    const [west, south, east, north] = extent;
    const [lon, lat] = pin;
    expect(lon).toBeGreaterThan(west);
    expect(lon).toBeLessThan(east);
    expect(lat).toBeGreaterThan(south);
    expect(lat).toBeLessThan(north);
  });

  it("sends a region's batch the same grounds without their outline or line, which the view reads (ADR-0241)", async () => {
    const drawn = await drawnGroundsOf([SQUARE, ORESUND, ISLAND, CHARLES, CATHEDRAL]);
    const grounds = await groundsOf([SQUARE, ORESUND, ISLAND, CHARLES, CATHEDRAL]);
    expect(Object.keys(grounds).sort()).toEqual(Object.keys(drawn).sort());
    for (const [id, ground] of Object.entries(drawn)) {
      const { geometry, ...where } = ground;
      expect(geometry).toBeDefined();
      expect(grounds[id]).toEqual(where);
    }
  });

  it('sends nothing for a place that stays a point, outline or not: Cologne Cathedral and Charles Bridge', async () => {
    expect(await groundsOf([CATHEDRAL, CHARLES])).toEqual({});
    expect(await drawnGroundsOf([CATHEDRAL, CHARLES])).toEqual({});
  });

  it('cuts an outline by its frame where that is coarser than zoom 18: the Okavango Delta by 50 km, the square by its curb', async () => {
    const delta = (await drawnGroundsOf([OKAVANGO]))[OKAVANGO].geometry.coordinates as number[][][][];
    // Half a pixel of a 1,024-pixel frame is about 50 m here; a circle needs some 70 vertices for it.
    expect(delta[0][0].length).toBeGreaterThan(40);
    expect(delta[0][0].length).toBeLessThan(150);
    // The square's 523 m frame cuts by 26 cm, and its 2 m bend stays.
    expect((await drawnGroundsOf([SQUARE]))[SQUARE].geometry.coordinates[0][0]).toContainEqual([51.677435, 32.655462]);
  });

  it('sends no ground with more than 800 vertices, however many its frame keeps (ADR-0239)', async () => {
    const vertices = (coordinates: unknown): number =>
      Array.isArray(coordinates) && typeof coordinates[0] === 'number' ? 1 : (coordinates as unknown[]).reduce<number>((n, c) => n + vertices(c), 0);
    const grounds = await drawnGroundsOf([DELTA, PATH, OKAVANGO]);

    // The delta is cut coarser and still spans the ground it covers: its
    // teeth go, and the ring across its 100 km stays.
    const delta = grounds[DELTA].geometry.coordinates as number[][][][];
    const lons = delta[0][0].map(([lon]) => lon);
    expect(vertices(delta)).toBeLessThanOrEqual(800);
    expect(Math.max(...lons) - Math.min(...lons)).toBeGreaterThan(0.8);

    // The tunnels' pieces hold the vertices, and the grid of the cut drops the
    // shortest: the passages stay drawn, coarser, nine metres in ten within
    // 60 m of what is sent, as all of the real PATH is.
    expect(vertices(grounds[PATH].geometry.coordinates)).toBeLessThanOrEqual(800);
    const { rows: [kept] } = await pool.query<{ share: number }>(
      `SELECT ST_Length(ST_Intersection(e.path, ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON($2), 4326)::geography, 60)::geometry)::geography)
              / ST_Length(e.path::geography) AS share
         FROM experiences e WHERE e.id = $1`,
      [PATH, JSON.stringify(grounds[PATH].geometry)],
    );
    expect(kept.share).toBeGreaterThan(0.9);

    // The circle its frame's cut leaves under the budget is not cut again.
    expect(vertices(grounds[OKAVANGO].geometry.coordinates)).toBeGreaterThan(40);
  });

  it('sends the outline without what no screen shows, at six decimals (#2762)', async () => {
    const outline = (await drawnGroundsOf([SQUARE]))[SQUARE].geometry.coordinates as number[][][][];
    const ring = outline[0][0];

    // The 2 m bend stays and the 5 cm one goes: the ring keeps six of its seven vertices.
    expect(ring).toHaveLength(6);
    expect(ring).toContainEqual([51.677435, 32.655462]);
    expect(ring.some(([, lat]) => lat > 32.66018)).toBe(false);
    for (const [lon, lat] of ring) {
      expect(Number(lon.toFixed(6))).toBe(lon);
      expect(Number(lat.toFixed(6))).toBe(lat);
    }

    // A 3 cm hole and a 4 cm stretch of line collapse on the six-decimal grid:
    // they go, and no ring or line of one repeated point is sent.
    await pool.query(
      `UPDATE record_geometries SET geom = ST_GeomFromText('MULTIPOLYGON(((51.67616 32.65548, 51.67871 32.65548,
         51.67871 32.66018, 51.67616 32.66018, 51.67616 32.65548), (51.6774001 32.6578001, 51.6774001 32.6578004,
         51.6774004 32.6578004, 51.6774004 32.6578001, 51.6774001 32.6578001)))', 4326)
        WHERE experience_id = $1 AND role = 'outline'`,
      [SQUARE],
    );
    await pool.query(
      `UPDATE record_geometries SET geom = ST_GeomFromText('MULTILINESTRING((12.8794 55.5641, 12.7493 55.5718),
         (12.8000001 55.5700001, 12.8000004 55.5700002))', 4326)
        WHERE experience_id = $1 AND role = 'line'`,
      [ORESUND],
    );
    const snapped = await drawnGroundsOf([SQUARE, ORESUND]);
    expect(snapped[SQUARE].geometry).toEqual({ type: 'MultiPolygon', coordinates: [[[
      [51.67616, 32.65548], [51.67871, 32.65548], [51.67871, 32.66018], [51.67616, 32.66018], [51.67616, 32.65548],
    ]]] });
    expect(snapped[ORESUND].geometry).toEqual({ type: 'MultiLineString', coordinates: [[[12.8794, 55.5641], [12.7493, 55.5718]]] });

    // The Øresund Bridge's deck has no vertex to spare and keeps both ends.
    expect((await drawnGroundsOf([ORESUND]))[ORESUND].geometry.coordinates).toEqual([[[12.8794, 55.5641], [12.7493, 55.5718]]]);
  });

  it('sends an outline without its teeth, its corners, its courtyard and its narrow parts where they stood (#3738)', async () => {
    // Metres east and north of the square's south-west corner.
    const [west, south] = [51.676, 32.656];
    const east = 111320 * Math.cos((32.657 * Math.PI) / 180);
    const block = '(100 100, 0 100, 0 0, 40 0, 40 3, 43 3, 43 0, 100 0, 100 50, 103 50, 103 53, 100 53, 100 100), (40 40, 40 60, 60 60, 60 40, 40 40)';
    const colonnade = '(0 200, 200 200, 200 204, 0 204, 0 200)';
    const lane = '(300 0, 400 0, 400 45, 460 45, 460 55, 400 55, 400 100, 300 100, 300 0)';
    await pool.query(
      `UPDATE record_geometries SET geom = ST_SetSRID(ST_Affine(ST_GeomFromText('MULTIPOLYGON((${block}), (${colonnade}), (${lane}))'),
         ${1 / east}, 0, 0, ${1 / 111320}, ${west}, ${south}), 4326)
        WHERE experience_id = $1 AND role = 'outline'`,
      [SQUARE],
    );
    const { geometry } = (await drawnGroundsOf([SQUARE]))[SQUARE];
    const corners = (geometry.coordinates as number[][][][]).map(piece => piece.map(ring => new Set(
      ring.map(([lon, lat]) => `${Math.round((lon - west) * east)} ${Math.round((lat - south) * 111320)}`))));

    const [first, second, third] = corners;
    expect(corners).toHaveLength(3);
    // The 3 m doorway and the 3 m buttress go; every right angle and the courtyard stay.
    expect(first).toEqual([new Set(['0 0', '100 0', '100 100', '0 100']), new Set(['40 40', '40 60', '60 60', '60 40'])]);
    // A colonnade 4 m deep is a place's part and no tooth, and so is the lane off a square.
    expect(second).toEqual([new Set(['0 200', '200 200', '200 204', '0 204'])]);
    expect(third[0]).toContain('460 45');
    expect(third[0]).toContain('460 55');
  });

  it('answers only for the places asked', async () => {
    expect(Object.keys(await groundsOf([ORESUND]))).toEqual([String(ORESUND)]);
    expect(Object.keys(await drawnGroundsOf([ORESUND]))).toEqual([String(ORESUND)]);
    expect(await groundsOf([])).toEqual({});
    expect(await drawnGroundsOf([])).toEqual({});
  });
});

describe('no ground of a place a visitor cannot see (ADR-0235 decisions 3 and 5)', () => {
  it("sends the line a waiting bridge record holds on a World Heritage site a visitor sees, and nothing of a bridge waiting in every kind", async () => {
    const { locationsByExperience, groundsByExperience } = await getRegionExperienceLocations({
      params: { regionId: REGION }, query: regionLocationsQuerySchema.parse({}),
    });

    expect(Object.keys(locationsByExperience)).toEqual([String(FORTH)]);
    expect(Object.keys(groundsByExperience)).toEqual([String(FORTH)]);
    expect(groundsByExperience[FORTH]).toMatchObject({ shape: 'line' });

    // And the map reads the Forth Bridge's deck for its view, over both bridges' waters, and not the Great Belt's.
    const box = { west: -4, south: 55, east: 12, north: 57 };
    for (const includeChildren of [true, false]) {
      expect(await groundShapesInView({ regionId: REGION, includeChildren, box, withRejected: false, zoom: 18 })).toEqual({
        [FORTH]: { type: 'MultiLineString', coordinates: [[[-3.3884, 55.9896], [-3.3864, 56.0127]]] },
      });
    }
  });

  it("answers a visitor's own read of the waiting bridge with not found, and the site's with its line", async () => {
    const query = experienceLocationsQuerySchema.parse({});
    await expect(getExperienceLocations({ params: { id: GREAT_BELT }, query, caller: undefined }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect((await getExperienceLocations({ params: { id: FORTH }, query, caller: undefined })).ground)
      .toMatchObject({ shape: 'line' });
  });
});

describe('the grounds a map reads for its view (ADR-0241)', () => {
  beforeEach(async () => {
    await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Isfahan, Berlin and the Okavango')`, [VIEWED, WORLD_VIEW]);
    await pool.query(`INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES ($1, $2, 'Berlin', $3)`, [BERLIN, WORLD_VIEW, VIEWED]);
    await standsInRegion(SQUARE, VIEWED);
    await standsInRegion(OKAVANGO, VIEWED);
    await standsInRegion(ISLAND, BERLIN);
  });

  const ISFAHAN = { west: 51.6, south: 32.6, east: 51.8, north: 32.7 };
  const BOTSWANA = { west: 21, south: -21, east: 25, north: -17 };
  const MITTE = { west: 13.3, south: 52.45, east: 13.5, north: 52.55 };
  const vertices = (coordinates: unknown): number =>
    Array.isArray(coordinates) && typeof coordinates[0] === 'number' ? 1 : (coordinates as unknown[]).reduce<number>((n, c) => n + vertices(c), 0);

  it('sends the square from the zoom it is drawn at, and nothing at the zoom it is still a pin', async () => {
    const { [SQUARE]: square } = await groundsOf([SQUARE]);
    const at = (zoom: number) => groundShapesInView({ regionId: VIEWED, includeChildren: true, box: ISFAHAN, withRejected: false, zoom });
    expect(Object.keys(await at(square.shape_min_zoom))).toEqual([String(SQUARE)]);
    expect(await at(square.shape_min_zoom - 1)).toEqual({});
  });

  it('sends what meets the box and nothing elsewhere in the region', async () => {
    const over = (box: typeof ISFAHAN) => groundShapesInView({ regionId: VIEWED, includeChildren: true, box, withRejected: false, zoom: 18 });
    expect(Object.keys(await over(ISFAHAN))).toEqual([String(SQUARE)]);
    expect(Object.keys(await over(MITTE))).toEqual([String(ISLAND)]);
    expect(await over({ west: -10, south: 40, east: -5, north: 45 })).toEqual({});
  });

  it('sends a region below only when its places are asked with it, as the points read does', async () => {
    expect(Object.keys(await groundShapesInView({ regionId: VIEWED, includeChildren: true, box: MITTE, withRejected: false, zoom: 18 }))).toEqual([String(ISLAND)]);
    expect(await groundShapesInView({ regionId: VIEWED, includeChildren: false, box: MITTE, withRejected: false, zoom: 18 })).toEqual({});
  });

  it("sends no ground of a place the region's points read does not answer for", async () => {
    // The channels' delta stands in no region the map is looking into, over the same ground as the Okavango.
    const shapes = await groundShapesInView({ regionId: VIEWED, includeChildren: true, box: BOTSWANA, withRejected: false, zoom: 18 });
    expect(Object.keys(shapes)).toEqual([String(OKAVANGO)]);
  });

  it('sends no ground of a place a curator rejected from the region, but to one its list marks it for (#3658)', async () => {
    const at = (includeChildren: boolean, withRejected: boolean) =>
      groundShapesInView({ regionId: VIEWED, includeChildren, box: ISFAHAN, withRejected, zoom: 18 });
    await pool.query('INSERT INTO experience_rejections (experience_id, region_id) VALUES ($1, $2)', [SQUARE, VIEWED]);
    for (const includeChildren of [true, false]) {
      expect(await at(includeChildren, false)).toEqual({});
      expect(Object.keys(await at(includeChildren, true))).toEqual([String(SQUARE)]);
    }
  });

  it('takes the teeth off from the zoom a screen shows one at, and not farther out', async () => {
    // 5 km square, with a spur 20 m wide standing 30 m out of its north edge. Half a pixel here is 16 m at zoom 11 and 8 m at zoom 12.
    const [west, south] = [51.65, 32.63];
    const metre = 1 / 111320;
    const east = metre / Math.cos((32.65 * Math.PI) / 180);
    await pool.query(
      `UPDATE record_geometries SET geom = ST_SetSRID(ST_Affine(ST_GeomFromText(
         'MULTIPOLYGON(((0 0, 5000 0, 5000 5000, 2510 5000, 2510 5030, 2490 5030, 2490 5000, 0 5000, 0 0)))'),
         ${east}, 0, 0, ${metre}, ${west}, ${south}), 4326)
        WHERE experience_id = $1 AND role = 'outline'`,
      [SQUARE],
    );
    const standsOut = async (zoom: number) => {
      const shapes = await groundShapesInView({ regionId: VIEWED, includeChildren: true, box: ISFAHAN, withRejected: false, zoom });
      const lats = (shapes[SQUARE].coordinates as number[][][][]).flat(2).map(([, lat]) => lat);
      return Math.round((Math.max(...lats) - south) / metre) - 5000;
    };
    expect(await standsOut(10)).toBe(30);
    expect(await standsOut(11)).toBe(0);
  });

  it('cuts a ground by half a pixel at the next zoom, so the Okavango seen whole is sent without its edge\'s detail', async () => {
    const at = async (zoom: number) =>
      (await groundShapesInView({ regionId: VIEWED, includeChildren: true, box: BOTSWANA, withRejected: false, zoom }))[OKAVANGO];
    const whole = vertices((await at(6)).coordinates);
    const close = vertices((await at(17)).coordinates);
    expect(whole).toBeLessThan(close / 3);
    // Closer in, the cut stands where a card's does, by the frame and zoom 18.
    expect((await at(17))).toEqual((await drawnGroundsOf([OKAVANGO]))[OKAVANGO].geometry);
    expect((await at(20))).toEqual((await drawnGroundsOf([OKAVANGO]))[OKAVANGO].geometry);
  });
});
