import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { OUTLINE_VERTICES, readNamedOutline } from './readOutline.js';

/**
 * What an object a curator names comes to (#2471): the outline read, or the
 * refusal, with the repair and the measures PostGIS makes. The services'
 * answers are written here; nothing is asked of either.
 */

const RING = [[12.47, 41.89], [12.48, 41.89], [12.48, 41.9], [12.47, 41.9], [12.47, 41.89]];
const polygon = (...rings: number[][][]) => ({ type: 'Polygon', coordinates: rings });
const feature = (geometry: unknown) => ({ type: 'Feature', properties: {}, geometry });
const collection = (...geometries: unknown[]) => ({ type: 'FeatureCollection', features: geometries.map(feature) });

const asked = vi.spyOn(globalThis, 'fetch');
const answers = (body: unknown, status = 200) => asked.mockImplementation(async () => new Response(
  typeof body === 'string' ? body : JSON.stringify(body), { status },
));
/** Commons' answer about the page of a map file. */
const commons = (file: Record<string, unknown> | null) => answers({ query: { pages: [
  file === null ? { title: 'Data:X.map', missing: true } : { title: 'Data:X.map', revisions: [{ slots: { main: { content: JSON.stringify(file) } } }] },
] } });
/** The mirror's answer about one object. */
const osm = (row: Record<string, string> | null) => answers({ results: { bindings: row === null ? [] : [
  Object.fromEntries(Object.entries(row).map(([key, value]) => [key, { type: 'literal', value }])),
] } });

const shape = async (geom: string) => (await pool.query<{ type: string; pieces: number; valid: boolean; dims: number; holds: boolean }>(
  `SELECT GeometryType(g) AS type, ST_NumGeometries(g) AS pieces, ST_IsValid(g) AS valid, ST_NDims(g) AS dims,
          ST_Contains(g, ST_SetSRID(ST_MakePoint(12.475, 41.892), 4326)) AS holds FROM (SELECT $1::geometry AS g) o`, [geom],
)).rows[0];

async function clearLayer(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

beforeEach(async () => {
  await clearLayer();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { asked.mockReset(); });
afterAll(async () => {
  asked.mockRestore();
  await clearLayer();
  await pool.end();
});

describe('an object of OpenStreetMap', () => {
  const inLayer = async (wkt: string) => {
    const build = (await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id")).rows[0].id;
    await pool.query(
      `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
       VALUES ($1, 'planet-261214.osm.pbf', '2026-12-14', '2026-12-14T00:00:00Z', 1, 0, NULL)`, [build],
    );
    await pool.query("INSERT INTO osm_objects (osm_type, osm_id, tags, geom) VALUES ('W', 7, $1, ST_GeomFromText($2, 4326))", [{ name: 'Foro Romano' }, wkt]);
  };

  it('is read off the layer in place, which asks nobody', async () => {
    await inLayer('POLYGON((12.47 41.89, 12.48 41.89, 12.48 41.9, 12.47 41.89))');
    expect(await readNamedOutline('way/7')).toMatchObject({
      origin: 'osm', ref: 'way/7', name: 'Foro Romano', licence: null, door: 'local', readAt: new Date('2026-12-14T00:00:00Z'),
    });
    expect(asked).not.toHaveBeenCalled();
  });

  it('is asked of the mirror once where the layer holds only its point, with no redirect followed', async () => {
    await inLayer('POINT(12.47 41.89)');
    osm({ s: 'https://www.openstreetmap.org/way/7', wkt: 'POLYGON((12.47 41.89, 12.48 41.89, 12.48 41.9, 12.47 41.89))', name: 'Foro Romano', nameEn: 'Roman Forum' });
    expect(await readNamedOutline('way/7')).toMatchObject({ name: 'Roman Forum', door: 'qlever' });
    expect(asked).toHaveBeenCalledTimes(1);
    const [address, init] = asked.mock.calls[0];
    expect(address).toBe('https://qlever.dev/api/osm-planet');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(new URLSearchParams(init?.body as URLSearchParams).get('query')).toContain('<https://www.openstreetmap.org/way/7>');
  });

  it.each([
    ['one the map does not have', () => osm(null), 404, /has no way\/7/],
    ['a line', () => osm({ wkt: 'LINESTRING(12.47 41.89, 12.48 41.89)' }), 422, /a line or a point/],
    ['one with no area', () => osm({ wkt: 'POLYGON((12.47 41.89, 12.48 41.89, 12.47 41.89, 12.47 41.89))' }), 422, /a line or a point/],
    ['text that is no shape', () => osm({ wkt: 'POLYGON((nonsense' }), 422, /broken/],
    ['a service that is down', () => answers('<html>', 503), 502, /Try again in a few minutes/],
    ['an answer that is not one', () => answers('<html>'), 502, /Try again in a few minutes/],
  ])('is refused in plain words: %s', async (_what, answered, statusCode, message) => {
    answered();
    await expect(readNamedOutline('way/7')).rejects.toMatchObject({ statusCode, message: expect.stringMatching(message) });
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('is refused past the most vertices, before the shape is worked on', async () => {
    const ring = Array.from({ length: OUTLINE_VERTICES + 1 }, (_, i) => `${(i % 2) / 1e4 + 12} ${i / 1e5}`);
    osm({ wkt: `POLYGON((${[...ring, ring[0]].join(',')}))` });
    await expect(readNamedOutline('way/7')).rejects.toMatchObject({ statusCode: 422, message: expect.stringMatching(/more than 250,000 points/) });
  });
});

describe('a map file of Commons', () => {
  it('is read with the licence it states, its polygons joined and the rest left out', async () => {
    commons({
      license: 'CC-BY-SA-4.0', description: { en: '[[Roman Forum]] and its hill' },
      data: collection(
        polygon(RING), polygon(RING.map(([x, y]) => [x + 0.005, y])), polygon(RING.map(([x, y]) => [x + 1, y])),
        { type: 'Point', coordinates: [0, 0] },
      ),
    });
    const read = await readNamedOutline('Data:Roman Forum.map');
    expect(read).toMatchObject({ origin: 'commons', ref: 'Data:Roman Forum.map', name: 'Roman Forum and its hill', licence: 'CC-BY-SA-4.0', door: 'commons' });
    expect(await shape(read.geom)).toEqual({ type: 'MULTIPOLYGON', pieces: 2, valid: true, dims: 2, holds: true });
    const address = new URL(String(asked.mock.calls[0][0]));
    expect(address.origin).toBe('https://commons.wikimedia.org');
    expect(address.searchParams.get('titles')).toBe('Data:Roman Forum.map');
    expect(asked.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });

  it('keeps the land of a precinct drawn inside its site, as a feature of its own or a piece of one shape', async () => {
    const inner = [[12.474, 41.8915], [12.476, 41.8915], [12.476, 41.8925], [12.474, 41.8925], [12.474, 41.8915]];
    const site = [[12.47, 41.89], [12.48, 41.89], [12.48, 41.895], [12.47, 41.895], [12.47, 41.89]];
    for (const data of [collection(polygon(site), polygon(inner)), { type: 'MultiPolygon', coordinates: [[site], [inner]] }]) {
      commons({ license: 'CC0-1.0', data });
      expect(await shape((await readNamedOutline('Data:X.map')).geom)).toEqual({ type: 'MULTIPOLYGON', pieces: 1, valid: true, dims: 2, holds: true });
    }
  });

  it.each([
    ['one feature', feature(polygon(RING))],
    ['one shape', polygon(RING)],
    ['a group of shapes', { type: 'GeometryCollection', geometries: [polygon(RING)] }],
    ['a shape with heights', polygon(RING.map(([x, y]) => [x, y, 0]))],
    ['a ring that crosses itself', polygon([[12.47, 41.89], [12.48, 41.9], [12.48, 41.89], [12.47, 41.9], [12.47, 41.89]])],
  ])('is read where its data is %s', async (_what, data) => {
    commons({ license: 'CC0-1.0', data });
    expect(await shape((await readNamedOutline('Data:X.map')).geom)).toMatchObject({ type: 'MULTIPOLYGON', valid: true, dims: 2 });
  });

  it.each([
    ['one nobody uploaded', null, 404, /no map file of that name/],
    ['one that states no licence', { data: polygon(RING) }, 422, /states no licence/],
    ['one whose licence forbids it', { license: 'CC-BY-NC-4.0', data: polygon(RING) }, 422, /under CC-BY-NC-4\.0/],
    ['a line', { license: 'CC0-1.0', data: collection({ type: 'LineString', coordinates: RING }) }, 422, /a line or a point/],
    ['one off the globe', { license: 'CC0-1.0', data: polygon(RING.map(([x, y]) => [x * 100, y])) }, 422, /off the globe/],
    ['one with a broken shape', { license: 'CC0-1.0', data: { type: 'Polygon', coordinates: 'here' } }, 422, /broken/],
  ])('is refused in plain words: %s', async (_what, file, statusCode, message) => {
    commons(file);
    await expect(readNamedOutline('Data:X.map')).rejects.toMatchObject({ statusCode, message: expect.stringMatching(message) });
  });

  it('is refused when Commons does not answer', async () => {
    asked.mockRejectedValue(new TypeError('fetch failed'));
    await expect(readNamedOutline('Data:X.map')).rejects.toMatchObject({ statusCode: 502, message: expect.not.stringMatching(/fetch/) });
  });

  it('is not called missing where Commons refuses to answer', async () => {
    asked.mockResolvedValue(new Response('', { status: 403 }));
    await expect(readNamedOutline('Data:X.map')).rejects.toMatchObject({ statusCode: 502 });
  });
});

it('asks nothing for a text that names no object', async () => {
  await expect(readNamedOutline('https://example.com/way/7')).rejects.toMatchObject({ statusCode: 400 });
  expect(asked).not.toHaveBeenCalled();
});
