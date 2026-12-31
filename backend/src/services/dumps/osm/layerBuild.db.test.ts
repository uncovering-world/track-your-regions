import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The OpenStreetMap layer's build (#1437, ADR-0134) against PostgreSQL, with
 * the tools and the host stood in: the weekly planet of Monday 2026-10-12 is
 * current to 2026-10-12T00:00:02Z and the newest daily diff is 5153, ending
 * 2026-10-22T00:00Z, as on that day; osmium writes what it is asked to, and
 * osm2pgsql's load is the rows the flex style would write for Stonehenge (a
 * node tagged with its item), the Pompeii excavations (a way) and a bakery a
 * curator linked (a node kept only because the catalogue names it). The swap,
 * the record, the current planet on disk and the cleanup are the real ones.
 */

const planet: DumpFile = {
  key: 'osm-planet', fileName: 'planet-261012.osm.pbf', url: 'https://planet.openstreetmap.org/pbf/planet-261012.osm.pbf',
  date: '2026-10-12', checksum: { kind: 'md5', value: 'c'.repeat(32) }, expectedBytes: 668, compression: 'none',
};

const dir = mkdtempSync(join(tmpdir(), 'osm-layer-'));

/** Daily diff `n` ends at midnight UTC, 5143 on 2026-10-12. */
const endOf = (sequence: number) => new Date(Date.UTC(2026, 9, 12) + (sequence - 5143) * 86_400_000).toISOString().replace('.000', '');
const stateText = (sequence: number) => `sequenceNumber=${sequence}\ntimestamp=${endOf(sequence).replaceAll(':', '\\:')}\n`;
let newestDiff = 5153;
const diffsDownloaded: string[] = [];

const calls: string[][] = [];
let loadFails = false;
/** What `osmium getid` answers: every named object found, or some gone, or an error it does not explain. */
let getid: { code: number; stderr: string } = { code: 0, stderr: '' };
/** A row the style writes: type, id, tags, wikidata, geometry, and the street item and the site relations where it has them. */
type LoadedRow = [string, number, string, string | null, string] | [string, number, string, string | null, string, string | null, string?];
let rowsLoaded: LoadedRow[] = [];
/** What the pass over the cut answers: the OPL of the relations carrying a World Heritage number (#2742). */
let siteRelationsOpl = '';
/** The objects `osmium getid` was handed, and the site relations' members the style was handed. */
let getidFile = '';
let siteMembersFile = '';
/** Squares & streets' candidates the build looks for the lines of (fixture QIDs, not real ones). */
let streets: Array<{ qid: string; lat: number; lon: number; names: string[] }> = [];
/** The items files the flex style was handed, and its administrative tags. */
let drawnItemsFile = '';
let areaItemsFile = '';
let administrativeFile = '';
/** The items the layer keeps whole (fixture QIDs, not real ones). */
let drawnItems: { named: string[]; listed: string[]; lined: string[]; surfaced: string[]; streetLined: string[]; parts: string[]; placed: string[] } = {
  named: [], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [],
};

vi.mock('../fetch.js', () => ({
  fetchText: vi.fn(async (url: string) => {
    if (url.endsWith('/day/state.txt')) return stateText(newestDiff);
    const match = /day\/(\d{3})\/(\d{3})\/(\d{3})\.state\.txt$/.exec(url);
    return stateText(Number(match!.slice(1).join('')));
  }),
  downloadTo: vi.fn(async (url: string, path: string) => {
    diffsDownloaded.push(url);
    writeFileSync(path, 'diff');
    return 4;
  }),
}));
/** The room `statfs` reports on the planet's disk, whatever this machine's own has. */
const disk = vi.hoisted(() => ({ free: 500 * 1024 ** 3 }));
vi.mock('../localCopies.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../localCopies.js')>(),
  diskOf: async () => ({ device: 1, blocks: 1, bsize: 1, free: disk.free }),
}));
vi.mock('../read.js', () => ({
  // On disk each time, as the real one leaves it: a build removes the weekly planet it started from.
  holdVerifiedCopy: vi.fn(async () => {
    writeFileSync(join(dir, planet.fileName), 'weekly planet');
    return { bytes: 668, lines: 0, checksumActual: 'c'.repeat(32), path: join(dir, planet.fileName) };
  }),
}));
vi.mock('./layerSelection.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./layerSelection.js')>(),
  pinnedObjects: vi.fn(async () => ['n20']),
  drawnItems: vi.fn(async () => drawnItems),
}));
let refillFails = false;
vi.mock('./layerStreets.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./layerStreets.js')>(),
  streetItems: vi.fn(async () => streets),
}));
vi.mock('./layerShapes.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./layerShapes.js')>();
  return {
    ...real,
    refillRegionShapes: vi.fn(async (items: readonly string[]) => {
      if (refillFails) throw new Error('store refused');
      return real.refillRegionShapes(items);
    }),
  };
});
vi.mock('./tools.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./tools.js')>();
  return {
    ...real,
    runTool: vi.fn(async (command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
      calls.push([command.split('/').pop()!, ...args]);
      const answer = { stdout: '', stderr: '', code: 0 };
      if (args[0] === 'fileinfo') return { ...answer, stdout: '2026-10-12T00:00:02Z\n' };
      if (args[0] === 'apply-changes') writeFileSync(args[args.indexOf('-o') + 1], 'current planet');
      if (args[0] === 'getid') {
        getidFile = readFileSync(args[args.indexOf('-i') + 1], 'utf8');
        return { ...answer, ...getid };
      }
      if (args[0] === 'tags-filter' && args.includes('-R')) return { ...answer, stdout: siteRelationsOpl };
      if (command === real.OSM2PGSQL) {
        const { pool: db } = await import('../../../db/index.js');
        if (loadFails) {
          await db.query('CREATE TABLE workbench.osm_layer_middle_nodes (id bigint)');
          throw new Error('osm2pgsql --create failed (1): out of memory');
        }
        drawnItemsFile = readFileSync(options.env!.OSM_LAYER_DRAWN_ITEMS!, 'utf8');
        areaItemsFile = readFileSync(options.env!.OSM_LAYER_AREA_ITEMS!, 'utf8');
        administrativeFile = readFileSync(options.env!.OSM_LAYER_ADMINISTRATIVE!, 'utf8');
        siteMembersFile = readFileSync(options.env!.OSM_LAYER_SITE_MEMBERS!, 'utf8');
        await db.query(`CREATE TABLE workbench.${options.env!.OSM_LAYER_TABLE} (osm_type char(1) NOT NULL, osm_id bigint NOT NULL,
          tags jsonb NOT NULL, wikidata text, wikipedia text, geom geometry(Geometry, 4326), street_item text, site_relations text[])`);
        await db.query('CREATE TABLE workbench.osm2pgsql_properties (property text, value text)');
        for (const [type, id, tags, wikidata, wkt, street, sites] of rowsLoaded) {
          await db.query(`INSERT INTO workbench.${options.env!.OSM_LAYER_TABLE} VALUES ($1, $2, $3, $4, NULL, ST_GeomFromText($5, 4326), $6, $7)`,
            [type, id, tags, wikidata, wkt, street ?? null, sites ?? null]);
        }
      }
      return answer;
    }),
  };
});

const { pool } = await import('../../../db/index.js');
const { DAILY_DIFF_ROOM } = await import('./planetCurrent.js');
const { buildLayer, hasCurrentPlanet, updateLayer } = await import('./layerBuild.js');
const { latestLayer } = await import('./layerTables.js');
const { currentLayerRules, keptLayer } = await import('./layerRules.js');
const { LAYER_DRAWN, LAYER_SELECTION, pinnedObjects } = await vi.importActual<typeof import('./layerSelection.js')>('./layerSelection.js');

const STONEHENGE: [string, number, string, string | null, string] = ['N', 1, '{"historic":"archaeological_site","wikidata":"Q39671"}', 'Q39671', 'POINT(-1.8262 51.1789)'];
const POMPEII: [string, number, string, string | null, string] = ['W', 10, '{"historic":"archaeological_site","addr:city":"Pompei"}', null,
  'POLYGON((14.485 40.75,14.485 40.751,14.487 40.751,14.487 40.75,14.485 40.75))'];
const BAKERY: [string, number, string, string | null, string] = ['N', 20, '{"shop":"bakery"}', null, 'POINT(2.2945 48.8584)'];
/** A region an import names, drawn by its boundary relation and, larger, by a way that carries the same item. */
const REGION: [string, number, string, string | null, string] = ['R', 30, '{"boundary":"administrative","wikidata":"Q1000001"}', 'Q1000001',
  'MULTIPOLYGON(((10 10,10 11,11 11,11 10,10 10)))'];
const REGION_WAY: [string, number, string, string | null, string] = ['W', 31, '{"place":"region","wikidata":"Q1000001"}', 'Q1000001',
  'POLYGON((10 10,10 12,12 12,12 10,10 10))'];
/** A region an import names that the layer holds only as a point. */
const REGION_POINT: [string, number, string, string | null, string] = ['N', 32, '{"place":"region","wikidata":"Q1000002"}', 'Q1000002', 'POINT(20 20)'];
/** A district a mapshape on an imported region's page lists, which no import names (#2105). */
const DISTRICT: [string, number, string, string | null, string] = ['R', 33, '{"boundary":"administrative","wikidata":"Q1000004"}', 'Q1000004',
  'MULTIPOLYGON(((12 10,12 11,13 11,13 10,12 10)))'];

let buildId = 0;
const newBuild = async () => (await pool.query<{ id: number }>(
  `INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'running') RETURNING id`,
)).rows[0].id;
const notes: string[] = [];
const options = () => ({ buildId, dumpsDir: dir, signal: new AbortController().signal, onPhase: () => undefined, onNote: (note: string) => notes.push(note) });
const build = () => buildLayer(planet, options());
const update = () => updateLayer(options());
const rows = async (sql: string) => (await pool.query(sql)).rows;

/** A world view of the composites' fixture (#2113), deleted before and after. */
const WORLD_VIEW = 9810;
/** A bridge of Bridges & engineering marvels, whose line the layer draws (ADR-0212), deleted before and after. */
const BRIDGE = 9819;
const SITE = 9820;
const GROUPED = 9821;
const SQUARE = 9822;
const STREET = 9823;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[BRIDGE, SITE, GROUPED, SQUARE, STREET]]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query('DROP TABLE IF EXISTS workbench.osm_objects_next, workbench.osm2pgsql_properties');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  await pool.query("DELETE FROM wikidata_geoshapes WHERE wikidata_id LIKE 'Q100000_' OR wikidata_id = 'commons:Test_region.map'");
}

beforeEach(async () => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  writeFileSync(join(dir, planet.fileName), 'weekly planet');
  newestDiff = 5153;
  diffsDownloaded.length = 0;
  calls.length = 0;
  notes.length = 0;
  loadFails = false;
  getid = { code: 0, stderr: '' };
  siteRelationsOpl = '';
  getidFile = '';
  siteMembersFile = '';
  rowsLoaded = [STONEHENGE, POMPEII, BAKERY];
  drawnItems = { named: [], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] };
  streets = [];
  refillFails = false;
  await clear();
  buildId = await newBuild();
});

afterAll(async () => {
  await clear();
  await pool.end();
  rmSync(dir, { recursive: true, force: true });
});

const CURRENT = ['planet-current.osm.pbf', 'planet-current.state.json'];

describe('buildLayer (#1437)', () => {
  it('brings the weekly planet forward with the daily diffs since, cuts the layer from it, and swaps it in current to the newest diff', async () => {
    const result = await build();
    expect(calls.map(call => call.slice(0, 2))).toEqual([
      ['osmium', 'fileinfo'], ['osmium', 'apply-changes'], ['osmium', 'tags-filter'], ['osmium', 'getid'], ['osmium', 'merge'],
      ['osmium', 'tags-filter'], ['osm2pgsql', '--create'],
    ]);
    expect(diffsDownloaded).toHaveLength(10);
    expect(diffsDownloaded[0]).toBe('https://planet.openstreetmap.org/replication/day/000/005/144.osc.gz');
    expect(calls[3]).toEqual(expect.arrayContaining(['-r', '--verbose-ids', join(dir, 'planet-current.osm.pbf')]));
    // osmium writes lz4 for itself, and the cut osm2pgsql reads uncompressed, which its Debian build needs.
    expect(calls[1]).toContain('--output-format=pbf,pbf_compression=lz4');
    expect(calls[4]).toContain('--output-format=pbf,pbf_compression=none');
    // The relations carrying a number are read from the merged cut, never from the planet (#2742).
    expect(calls[5]).toEqual(['osmium', 'tags-filter', join(dir, 'osm-layer-cut', 'layer.osm.pbf'), '-R', 'r/ref:whc', '-f', 'opl', '-o', '-']);
    expect(calls[6].join(' ')).not.toMatch(/PGPASSWORD|password/i);
    expect(await rows("SELECT osm_type, osm_id, wikidata, GeometryType(geom) AS geom FROM osm_objects ORDER BY osm_type, osm_id")).toEqual([
      { osm_type: 'N', osm_id: '1', wikidata: 'Q39671', geom: 'POINT' },
      { osm_type: 'N', osm_id: '20', wikidata: null, geom: 'POINT' },
      { osm_type: 'W', osm_id: '10', wikidata: null, geom: 'POLYGON' },
    ]);
    expect(await rows("SELECT indexname FROM pg_indexes WHERE schemaname = 'workbench' AND tablename = 'osm_objects' ORDER BY 1")).toEqual([
      // The reference index the review card's hints are found by (#1853), copied like the rest.
      { indexname: 'osm_objects_geom' }, { indexname: 'osm_objects_pkey' }, { indexname: 'osm_objects_ref_whc' },
      { indexname: 'osm_objects_site_relations' }, { indexname: 'osm_objects_street_item' }, { indexname: 'osm_objects_wikidata' }, { indexname: 'osm_objects_wikipedia' },
    ]);
    const [record] = await rows("SELECT planet_file, dump_date::text AS date, replicated_at, objects::int, pinned, pinned_gone, drawn, selection, streets, streets_lined, rules FROM osm_layer_builds");
    expect(record).toMatchObject({ planet_file: planet.fileName, date: '2026-10-22', objects: 3, pinned: 1, pinned_gone: 0, streets: 0, streets_lined: 0 });
    // The rule its full geometries were kept by, which a reader holds a keep rule to (ADR-0136).
    expect(record.drawn).toEqual(LAYER_DRAWN);
    // What it selected, so a reader of venues can tell a build that holds them (ADR-0191).
    expect(record.selection).toEqual([...LAYER_SELECTION]);
    // What the code cut and loaded it by, which the copy card compares with the code's.
    expect(record.rules).toBe(await currentLayerRules());
    expect((record.replicated_at as Date).toISOString()).toBe('2026-10-22T00:00:00.000Z');
    expect(result.summary).toMatch(/kept 3 OpenStreetMap objects from planet-261012.osm.pbf brought forward with 10 daily diffs to diff 5153, current to 2026-10-22T00:00:00.000Z, with the 1 objects the catalogue names/);
    expect(notes).toContain('removed planet-261012.osm.pbf: the current planet, brought forward to daily diff 5153, replaces it');
    expect(await keptLayer()).toMatchObject({ dumpDate: '2026-10-22', needs: 'nothing' });
    // A layer cut by another selection or style asks for an update; one cut before the digest was recorded does not.
    await pool.query("UPDATE osm_layer_builds SET rules = 'cut by older code'");
    expect(await keptLayer()).toMatchObject({ needs: 'rebuild' });
    await pool.query('UPDATE osm_layer_builds SET rules = NULL');
    expect(await keptLayer()).toMatchObject({ needs: 'nothing' });
    expect(await rows("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'workbench' AND tablename = 'osm2pgsql_properties'")).toEqual([{ n: 0 }]);
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('cuts the ways near the street items beside the other cuts, loads them with the items, and records the lines found (#2311, ADR-0194)', async () => {
    // A walked street (fixture QID) with its line drawn as two ways, and a square the layer finds no line for.
    streets = [
      { qid: 'Q1000101', lat: 52.4892, lon: 13.3939, names: ['Bergmannstraße'] },
      { qid: 'Q1000102', lat: 52.4880, lon: 13.3950, names: ['Marheinekeplatz'] },
    ];
    rowsLoaded = [STONEHENGE,
      ['W', 40, '{"highway":"residential","name":"Bergmannstraße"}', null, 'LINESTRING(13.388 52.4893,13.394 52.4892)', 'Q1000101'],
      ['W', 41, '{"highway":"tertiary","name":"Bergmannstraße"}', null, 'LINESTRING(13.394 52.4892,13.399 52.4890)', 'Q1000101']];
    const result = await build();
    expect(calls.map(call => call.slice(0, 2))).toEqual([
      ['osmium', 'fileinfo'], ['osmium', 'apply-changes'], ['osmium', 'tags-filter'], ['osmium', 'getid'], ['osmium', 'extract'],
      ['osmium', 'tags-filter'], ['osmium', 'merge'], ['osmium', 'tags-filter'], ['osm2pgsql', '--create'],
    ]);
    const work = join(dir, 'osm-layer-cut');
    // One extract of the polygon around the items' points, its ways whole, then its highways and places: never a list of names in tags-filter.
    expect(calls[4]).toEqual(['osmium', 'extract', '-p', join(work, 'near-streets.geojson'), '-s', 'smart', join(dir, 'planet-current.osm.pbf'),
      '-o', join(work, 'near-streets.osm.pbf'), '--output-format=pbf,pbf_compression=lz4', '--overwrite']);
    expect(calls[5]).toEqual(['osmium', 'tags-filter', join(work, 'near-streets.osm.pbf'), 'w/highway', 'w/place', 'r/highway', 'r/place',
      '-o', join(work, 'street-ways.osm.pbf'), '--output-format=pbf,pbf_compression=lz4', '--overwrite']);
    expect(calls[6]).toEqual(expect.arrayContaining([join(work, 'selected.osm.pbf'), join(work, 'linked.osm.pbf'), join(work, 'street-ways.osm.pbf')]));
    expect(await rows("SELECT osm_id, street_item, GeometryType(geom) AS geom FROM osm_objects WHERE street_item IS NOT NULL ORDER BY osm_id")).toEqual([
      { osm_id: '40', street_item: 'Q1000101', geom: 'LINESTRING' }, { osm_id: '41', street_item: 'Q1000101', geom: 'LINESTRING' },
    ]);
    expect(await rows('SELECT streets, streets_lined FROM osm_layer_builds')).toEqual([{ streets: 2, streets_lined: 1 }]);
    expect(result.summary).toMatch(/and 2 lines of 1 of the 2 streets and squares looked for/);
  });

  it("cuts the site relations of the layer in place with every level of their members, and hands the style their members (#2742)", async () => {
    // Bremen's Town Hall and Roland: its number only on site relation 16138006, whose members are the Roland's way and the Town Hall's multipolygon.
    await pool.query(`INSERT INTO osm_objects (osm_type, osm_id, tags, geom)
      VALUES ('R', 16138006, '{"type":"site","ref:whc":"1087"}', ST_GeomFromText('GEOMETRYCOLLECTION(LINESTRING(8.807 53.076, 8.808 53.076))', 4326))`);
    siteRelationsOpl = [
      'r16138006 v4 dV c0 t2024-03-01T00:00:00Z i0 u Ttype=site,ref:whc=1087,name=Rathaus%20%und%20%Roland Mw111389011@,r2190791@,n4@',
      // A multipolygon carrying a number is an area of its own, and lists nothing.
      'r2190791 v9 dV c0 t2024-03-01T00:00:00Z i0 u Ttype=multipolygon,amenity=townhall Mw1@outer',
      '',
    ].join('\n');

    const result = await build();

    expect(getidFile.split('\n')).toContain('r16138006');
    expect(siteMembersFile).toBe('r2190791\trelation/16138006\nw111389011\trelation/16138006\n');
    expect(result.summary).toMatch(/the 1 site relations of World Heritage sites the layer held cut with every level of their members, 2 members of such relations listed, /);
    // A site relation is the layer's, so it is not counted among the objects the catalogue names.
    expect(await rows('SELECT pinned FROM osm_layer_builds')).toEqual([{ pinned: 1 }]);
  });

  it('cuts no ways near streets where no street item is read, as before ADR-0194', async () => {
    await build();
    expect(calls.map(call => call[1])).not.toContain('extract');
    expect(await rows('SELECT streets, streets_lined FROM osm_layer_builds')).toEqual([{ streets: 0, streets_lined: 0 }]);
  });

  it('brings the current planet forward from where it was, without the weekly planet', async () => {
    await build();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    calls.length = 0;
    diffsDownloaded.length = 0;
    newestDiff = 5155;
    vi.stubEnv('DUMPS_DIR', dir);
    expect(await hasCurrentPlanet()).toBe(true);
    vi.unstubAllEnvs();
    await update();
    expect(calls.map(call => call.slice(0, 2))[0]).toEqual(['osmium', 'apply-changes']);
    expect(calls[0][2]).toBe(join(dir, 'planet-current.osm.pbf'));
    expect(diffsDownloaded).toEqual([
      'https://planet.openstreetmap.org/replication/day/000/005/154.osc.gz', 'https://planet.openstreetmap.org/replication/day/000/005/155.osc.gz',
    ]);
    expect(await latestLayer()).toMatchObject({ dumpDate: '2026-10-24' });
  });

  it('cuts the current planet as it stands for a keep from the local copy, asking the host nothing (#2129)', async () => {
    await build();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    calls.length = 0;
    diffsDownloaded.length = 0;
    newestDiff = 5155;
    const { fetchText } = await import('../fetch.js');
    vi.mocked(fetchText).mockClear();
    const result = await updateLayer({ ...options(), asKept: true });
    expect(calls.map(call => call.slice(0, 2))).not.toContainEqual(['osmium', 'apply-changes']);
    expect(calls).toContainEqual(expect.arrayContaining(['osmium', 'tags-filter', join(dir, 'planet-current.osm.pbf')]));
    expect(diffsDownloaded).toEqual([]);
    expect(fetchText).not.toHaveBeenCalled();
    // Current to the diff the planet was brought to before, not to the newest the host publishes.
    expect(await latestLayer()).toMatchObject({ dumpDate: '2026-10-22' });
    expect(result.summary).toMatch(/brought forward with 0 daily diffs to diff 5153/);
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('starts the current planet again from a weekly planet the admin names, dropping the one kept', async () => {
    await build();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    writeFileSync(join(dir, planet.fileName), 'weekly planet again');
    calls.length = 0;
    await build();
    expect(calls.map(call => call.slice(0, 2)).slice(0, 2)).toEqual([['osmium', 'fileinfo'], ['osmium', 'apply-changes']]);
    expect(calls[1][2]).toBe(join(dir, planet.fileName));
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('keeps the planet and the layer in place when the disk has no room for the next one (#3873)', async () => {
    await build();
    const layer = await latestLayer();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    newestDiff += 1;
    calls.length = 0;
    const { FREE_SPACE_SETTLE } = await import('../diskRoom.js');
    const { ms } = FREE_SPACE_SETTLE;
    const { free } = disk;
    try {
      FREE_SPACE_SETTLE.ms = 0;
      disk.free = 1024 ** 3;
      await expect(update()).rejects.toThrow(/Bringing the planet forward would write .* but it has 1 GB/);
    } finally {
      FREE_SPACE_SETTLE.ms = ms;
      disk.free = free;
    }
    expect(calls).toEqual([]);
    expect(await latestLayer()).toEqual(layer);
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('downloads no weekly planet when the disk cannot hold it and the one written from it (#3873)', async () => {
    const { FREE_SPACE_SETTLE } = await import('../diskRoom.js');
    const { holdVerifiedCopy } = await import('../read.js');
    vi.mocked(holdVerifiedCopy).mockClear();
    const { ms } = FREE_SPACE_SETTLE;
    const { free } = disk;
    const GB = 1024 ** 3;
    const large = { ...planet, expectedBytes: 100 * GB };
    try {
      FREE_SPACE_SETTLE.ms = 0;
      // 100 GB to download, 130 GB and the daily diffs to write from it, 20 GB kept free.
      const need = 250 * GB + 11 * DAILY_DIFF_ROOM;
      // A megabyte short, which is more than the planets this folder really holds.
      disk.free = need - 1024 ** 2;
      await expect(buildLayer(large, options())).rejects.toThrow(/Downloading the weekly planet .* would write about 233 GB .* but it has 253 GB/);
      expect(holdVerifiedCopy).not.toHaveBeenCalled();
      expect(calls).toEqual([]);
      // A cut download of an older weekly planet reads as its whole size and takes almost nothing.
      const cut = join(dir, 'planet-261005.osm.pbf.part');
      writeFileSync(cut, 'the first bytes');
      truncateSync(cut, 80 * GB);
      await expect(buildLayer(large, options())).rejects.toThrow(/Downloading the weekly planet/);
      expect(existsSync(cut)).toBe(true);
      // An older weekly planet a failed start left whole is room, and goes before the download.
      const whole = join(dir, 'planet-261005.osm.pbf');
      writeFileSync(whole, randomBytes(2 * 1024 ** 2));
      let leftAtDownload = true;
      vi.mocked(holdVerifiedCopy).mockImplementationOnce(async () => {
        leftAtDownload = existsSync(whole) || existsSync(cut);
        writeFileSync(join(dir, planet.fileName), 'weekly planet');
        return { bytes: 668, lines: 0, checksumActual: 'c'.repeat(32), path: join(dir, planet.fileName) };
      });
      await buildLayer(large, options());
      expect(holdVerifiedCopy).toHaveBeenCalledOnce();
      expect(leftAtDownload).toBe(false);
      // With room for both it stays until the new one is verified, as any older copy does.
      writeFileSync(whole, 'an older weekly planet');
      disk.free = need + GB;
      await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
      buildId = await newBuild();
      await buildLayer(large, options());
      expect(existsSync(whole)).toBe(true);
    } finally {
      FREE_SPACE_SETTLE.ms = ms;
      disk.free = free;
    }
  });

  it('cuts nothing from a planet taken as it is kept when the disk has no room for the load (#3873)', async () => {
    await build();
    const layer = await latestLayer();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    truncateSync(join(dir, 'planet-current.osm.pbf'), 100 * 1024 ** 3);
    calls.length = 0;
    const { FREE_SPACE_SETTLE } = await import('../diskRoom.js');
    const { ms } = FREE_SPACE_SETTLE;
    const { free } = disk;
    vi.stubEnv('DB_DISK_DIR', '/app/db-disk');
    try {
      FREE_SPACE_SETTLE.ms = 0;
      disk.free = 99 * 1024 ** 3;
      // A fifth of the planet in files and three fifths in tables, on one disk.
      await expect(updateLayer({ ...options(), asKept: true })).rejects.toThrow(/Cutting the layer and loading it would write about 80 GB .* but it has 99 GB/);
      expect(calls).toEqual([]);
      expect(await latestLayer()).toEqual(layer);
      disk.free = 100 * 1024 ** 3;
      await updateLayer({ ...options(), asKept: true });
    } finally {
      vi.unstubAllEnvs();
      FREE_SPACE_SETTLE.ms = ms;
      disk.free = free;
    }
  });

  it('refuses to bring forward a current planet that is not kept', async () => {
    await expect(update()).rejects.toThrow('No current planet is kept to bring forward');
    expect(await latestLayer()).toBeNull();
  });

  it('goes on when an object the catalogue names is gone from the planet, and says which', async () => {
    getid = { code: 1, stderr: '[ 0:00] Did not find 1 object(s).\nMissing node IDs: 20\nMissing way IDs: \n[ 0:00] Done.\n' };
    const result = await build();
    expect(result.summary).toMatch(/\(1 of them no longer in the planet\)/);
    expect(notes).toContain('1 objects the catalogue names are no longer in the planet: n20');
    expect(await rows('SELECT pinned, pinned_gone FROM osm_layer_builds')).toEqual([{ pinned: 1, pinned_gone: 1 }]);
  });

  it('fails on an error of osmium getid that is not a gone object', async () => {
    getid = { code: 1, stderr: 'Error: PBF error: invalid BlobHeader size\n' };
    await expect(build()).rejects.toThrow(/osmium getid failed \(1\): Error: PBF error/);
    expect(await latestLayer()).toBeNull();
  });

  it('empties a cut a stopped build left behind before it cuts again', async () => {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, 'osm-layer-cut'), { recursive: true });
    writeFileSync(join(dir, 'osm-layer-cut', 'layer.osm.pbf'), 'left by a restart');
    await build();
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('keeps the layer in place when the load fails, and leaves no copy or cut behind', async () => {
    await build();
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    loadFails = true;
    await expect(build()).rejects.toThrow(/out of memory/);
    expect(await rows('SELECT count(*)::int AS n FROM osm_objects')).toEqual([{ n: 3 }]);
    expect(await rows('SELECT count(*)::int AS n FROM osm_layer_builds')).toEqual([{ n: 1 }]);
    expect(await rows("SELECT count(*)::int AS n FROM pg_tables WHERE tablename IN ('osm_objects_next', 'osm2pgsql_properties') OR tablename LIKE 'osm_layer_middle%'")).toEqual([{ n: 0 }]);
    expect(readdirSync(dir).sort()).toEqual(CURRENT);
  });

  it('swaps nothing in from a cut that kept no object', async () => {
    rowsLoaded = [];
    await expect(build()).rejects.toThrow('The cut kept no object, so the layer in place stays');
    expect(await latestLayer()).toBeNull();
  });

  it('keeps the shape of each region an import names and each item a mapshape lists, a relation before a way, and leaves the Commons shapes (#2085, #2105)', async () => {
    drawnItems = { named: ['Q1000001', 'Q1000002'], listed: ['Q1000004', 'Q1000005'], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, REGION, REGION_WAY, REGION_POINT, DISTRICT];
    await pool.query(`INSERT INTO wikidata_geoshapes (wikidata_id, geom, licence) VALUES
      ('Q1000003', ST_GeomFromText('MULTIPOLYGON(((0 0,0 1,1 1,1 0,0 0)))', 4326), 'ODbL-1.0'),
      ('commons:Test_region.map', ST_GeomFromText('MULTIPOLYGON(((0 0,0 1,1 1,1 0,0 0)))', 4326), 'CC0-1.0')`);

    const result = await build();

    expect(result.summary).toMatch(
      /; 1 of the 2 items the world-view imports name have a region shape, and 1 of the 2 other items their pages' mapshapes list; \d+ more /,
    );
    expect(await rows(`SELECT wikidata_id, licence, round(ST_Area(geom)::numeric, 2)::float AS area FROM wikidata_geoshapes
      WHERE wikidata_id LIKE 'Q100000_' OR wikidata_id = 'commons:Test_region.map' ORDER BY wikidata_id COLLATE "C"`)).toEqual([
      { wikidata_id: 'Q1000001', licence: 'ODbL-1.0', area: 1 },
      { wikidata_id: 'Q1000004', licence: 'ODbL-1.0', area: 1 },
      { wikidata_id: 'commons:Test_region.map', licence: 'CC0-1.0', area: 1 },
    ]);
  });

  it('gives a region no object draws the union of its child regions\' shapes, a region of such regions too, and none where a child has no shape (#2113)', async () => {
    // Fixture items, not real ones. A coast drawn by no object whose two
    // children are drawn; a province of that coast alone; and a heath one of
    // whose children the layer holds only as a point.
    drawnItems = { named: ['Q1000001', 'Q1000002', 'Q1000004', 'Q1000006', 'Q1000007', 'Q1000008'], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, REGION, REGION_POINT, DISTRICT];
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Composite fixture', false)`, [WORLD_VIEW]);
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES
         (9811, $1, 'Province', NULL), (9812, $1, 'Coast', 9811), (9813, $1, 'Bay', 9812), (9814, $1, 'Dunes', 9812),
         (9815, $1, 'Heath', NULL), (9816, $1, 'Moor', 9815), (9817, $1, 'Village', 9815)`,
      [WORLD_VIEW],
    );
    await pool.query(
      `INSERT INTO region_import_state (region_id, source_external_id) VALUES
         (9811, 'Q1000008'), (9812, 'Q1000006'), (9813, 'Q1000001'), (9814, 'Q1000004'),
         (9815, 'Q1000007'), (9816, 'Q1000001'), (9817, 'Q1000002')`,
    );

    const result = await build();

    expect(result.summary).toMatch(/; \d+ more have the union of their child regions' shapes, and \d+ with child regions have none, since a child has no shape\. /);
    expect(await rows(`SELECT wikidata_id, licence, composite_of, round(ST_Area(geom)::numeric, 2)::float AS area FROM wikidata_geoshapes
      WHERE wikidata_id IN ('Q1000006', 'Q1000007', 'Q1000008') ORDER BY wikidata_id`)).toEqual([
      { wikidata_id: 'Q1000006', licence: 'ODbL-1.0', composite_of: 2, area: 2 },
      { wikidata_id: 'Q1000008', licence: 'ODbL-1.0', composite_of: 1, area: 2 },
    ]);

    // The next build draws the coast itself: its own shape replaces the composite.
    rowsLoaded = [STONEHENGE, REGION, REGION_POINT, DISTRICT,
      ['R', 34, '{"natural":"coastline","wikidata":"Q1000006"}', 'Q1000006', 'MULTIPOLYGON(((10 10,10 13,13 13,13 10,10 10)))']];
    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    await build();
    expect(await rows(`SELECT wikidata_id, composite_of, round(ST_Area(geom)::numeric, 2)::float AS area FROM wikidata_geoshapes
      WHERE wikidata_id IN ('Q1000006', 'Q1000008') ORDER BY wikidata_id`)).toEqual([
      { wikidata_id: 'Q1000006', composite_of: null, area: 9 },
      { wikidata_id: 'Q1000008', composite_of: 1, area: 9 },
    ]);
  });

  it('keeps the layer it swapped in when the region shapes cannot be kept, and says so', async () => {
    drawnItems = { named: ['Q1000001'], listed: [], lined: [], surfaced: [], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, REGION];
    refillFails = true;

    const result = await build();

    expect(result.summary).not.toMatch(/region shape/);
    expect(notes).toContain("the region shapes were not refreshed from this layer, and the store keeps the last build's: store refused");
    expect(await rows('SELECT count(*)::int AS n FROM osm_objects')).toEqual([{ n: 2 }]);
    expect(await rows("SELECT 1 FROM wikidata_geoshapes WHERE wikidata_id = 'Q1000001'")).toEqual([]);
  });

  it('keeps whole the objects of each bridge Bridges & engineering marvels admits, and reads its line from them (ADR-0212)', async () => {
    drawnItems = { named: [], listed: [], lined: ['Q1000009'], surfaced: [], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, ['W', 40, '{"highway":"motorway","wikidata":"Q1000009"}', 'Q1000009', 'LINESTRING(12.0 55.6, 12.1 55.6)']];
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'A crossing (layer fixture)', ST_SetSRID(ST_MakePoint(12.05, 55.6), 4326))`, [BRIDGE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q1000009', 'auto', NOW() FROM experience_sources s WHERE s.id = 8`, [BRIDGE],
    );

    const result = await build();

    expect(drawnItemsFile).toBe('Q1000009\n');
    expect(result.summary).toMatch(/\. 1 bridges, tunnels and dams hold a line, and 1 lines changed\. \d+ streets and promenades hold a line, and 0 of their lines changed\. /);
    expect(await rows(`SELECT object_refs, read_at FROM record_geometries WHERE experience_id = ${BRIDGE} AND role = 'line'`)).toEqual([
      { object_refs: ['way/40'], read_at: new Date('2026-10-22T00:00:00Z') },
    ]);
  });

  it('keeps whole the objects of each street Squares & streets admits, and reads its line from its relation, never a house (ADR-0240)', async () => {
    // A street only its street relation carries, as Marata Street in St Petersburg: two carriageways and a house.
    drawnItems = { named: [], listed: [], lined: [], surfaced: [], streetLined: ['Q1000011'], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, ['R', 44, '{"type":"street","wikidata":"Q1000011"}', 'Q1000011',
      'GEOMETRYCOLLECTION(LINESTRING(15.0 55.6, 15.01 55.6), LINESTRING(15.01 55.6, 15.02 55.6), LINESTRING(15.005 55.601, 15.006 55.601, 15.006 55.6015, 15.005 55.601))']];
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'A street (layer fixture)', ST_SetSRID(ST_MakePoint(15.01, 55.6), 4326))`, [STREET],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q1000011', 'street', 'pending', NULL FROM experience_sources s WHERE s.id = 9`, [STREET],
    );

    const result = await build();

    expect(drawnItemsFile).toBe('Q1000011\n');
    expect(result.summary).toMatch(/\. 1 streets and promenades hold a line, and 1 of their lines changed\. /);
    expect(await rows(
      `SELECT object_refs, read_at, ST_AsText(geom) AS line FROM record_geometries WHERE experience_id = ${STREET} AND role = 'line'`,
    )).toEqual([{ object_refs: ['relation/44'], read_at: new Date('2026-10-22T00:00:00Z'), line: 'MULTILINESTRING((15 55.6,15.01 55.6,15.02 55.6))' }]);
  });

  it("keeps whole a World Heritage site's area tagged with its number, the areas among a site relation's members and a square's area, and reads them as their outlines (ADR-0232 decision 2, #2742)", async () => {
    // Fixture objects: an area tagged with the site's number, a site relation grouping a site's buildings,
    // whose members that are areas outline it, and the square's own area.
    drawnItems = { named: [], listed: [], lined: [], surfaced: ['Q1000010'], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [
      STONEHENGE,
      ['W', 41, '{"ref:whc":"9820","historic":"yes","name":"Una zona","name:en":"An area"}', null, 'POLYGON((12.0 55.6, 12.01 55.6, 12.01 55.61, 12.0 55.61, 12.0 55.6))'],
      ['R', 42, '{"type":"site","ref:whc":"9821","name":"The group"}', null, 'GEOMETRYCOLLECTION(LINESTRING(13.0 55.6, 13.01 55.6))'],
      // The grouped site's members that are areas, kept whole and naming the relation (#2742), and one that is a line, kept as a point.
      ['W', 44, '{"building":"yes","name":"One building"}', null, 'POLYGON((13.0 55.6, 13.002 55.6, 13.002 55.601, 13.0 55.601, 13.0 55.6))', null, '{relation/42}'],
      ['R', 45, '{"type":"multipolygon","building":"yes"}', null, 'MULTIPOLYGON(((13.004 55.6, 13.006 55.6, 13.006 55.601, 13.004 55.601, 13.004 55.6)))', null, '{relation/42}'],
      ['W', 46, '{"barrier":"fence"}', null, 'POINT(13.003 55.602)', null, '{relation/42}'],
      // The site with an area of its own is also grouped by a relation, whose member it does not take.
      ['R', 47, '{"type":"site","ref:whc":"9820"}', null, 'GEOMETRYCOLLECTION(LINESTRING(12.0 55.6, 12.01 55.6))'],
      ['W', 48, '{"building":"yes"}', null, 'POLYGON((12.02 55.6, 12.03 55.6, 12.03 55.61, 12.02 55.61, 12.02 55.6))', null, '{relation/47}'],
      ['R', 43, '{"type":"multipolygon","place":"square","wikidata":"Q1000010"}', 'Q1000010', 'MULTIPOLYGON(((14.0 55.6, 14.002 55.6, 14.002 55.601, 14.0 55.601, 14.0 55.6)))'],
    ];
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES
         ($1, 'A site (layer fixture)', ST_SetSRID(ST_MakePoint(12.005, 55.605), 4326)),
         ($2, 'A grouped site (layer fixture)', ST_SetSRID(ST_MakePoint(13.005, 55.6), 4326)),
         ($3, 'A square (layer fixture)', ST_SetSRID(ST_MakePoint(14.001, 55.6005), 4326))`,
      [SITE, GROUPED, SQUARE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
       SELECT p.id, s.kind_id, s.id, p.ref, p.type, 'auto', NOW()
         FROM (VALUES ($1::int, 1, '9820', NULL), ($2::int, 1, '9821', NULL), ($3::int, 9, 'Q1000010', 'square')) AS p(id, source, ref, type)
         JOIN experience_sources s ON s.id = p.source`,
      [SITE, GROUPED, SQUARE],
    );

    const result = await build();

    expect(drawnItemsFile).toBe('Q1000010\n');
    expect(result.summary).toMatch(/\. 3 World Heritage sites and squares hold an outline, and 3 outlines changed\. 0 parts of serial sites hold an outline, and 0 of them changed\. 0 other places hold an outline away from their source's point, and 0 of them changed$/);
    expect(await rows(
      `SELECT experience_id, object_refs, tag_read, object_names FROM record_geometries WHERE experience_id = ANY('{${SITE},${GROUPED},${SQUARE}}') ORDER BY experience_id`,
    // The members of a site relation are called what the relation is (ADR-0352).
    )).toEqual([
      { experience_id: SITE, object_refs: ['way/41'], tag_read: 'ref:whc=9820', object_names: ['An area', 'Una zona'] },
      { experience_id: GROUPED, object_refs: ['relation/45', 'way/44'], tag_read: 'type=site ref:whc=9821', object_names: ['The group'] },
      { experience_id: SQUARE, object_refs: ['relation/43'], tag_read: null, object_names: null },
    ]);
  });

  it("hands the style the parts' and the places' items apart from the drawn items, with the tags that keep an administrative boundary a point (ADR-0242, ADR-0357)", async () => {
    drawnItems = { named: ['Q1000001'], listed: [], lined: [], surfaced: [], streetLined: [], parts: ['Q1000012', 'Q1000013'], placed: ['Q1000013', 'Q1000014'] };

    await build();

    expect(drawnItemsFile).toBe('Q1000001\n');
    expect(areaItemsFile).toBe('Q1000012\nQ1000013\nQ1000014\n');
    expect(administrativeFile).toBe('admin_level\nboundary=administrative,cadastral\n');
  });

  it('writes no line whose placement fails, and the next build writes and places it (#2807, #3351)', async () => {
    drawnItems = { named: [], listed: [], lined: ['Q1000009'], surfaced: [], streetLined: [], parts: [], placed: [] };
    rowsLoaded = [STONEHENGE, ['W', 40, '{"highway":"motorway","wikidata":"Q1000009"}', 'Q1000009', 'LINESTRING(12.0 55.6, 12.1 55.6)']];
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Line fixture', false)`, [WORLD_VIEW]);
    const leaves = (await pool.query<{ id: number }>(
      `INSERT INTO regions (world_view_id, name, is_leaf, geom) VALUES
         ($1, 'Near shore', true, ST_Multi(ST_MakeEnvelope(11.5, 55.0, 12.06, 56.0, 4326))),
         ($1, 'Far shore', true, ST_Multi(ST_MakeEnvelope(12.06, 55.0, 12.5, 56.0, 4326))) RETURNING id`, [WORLD_VIEW],
    )).rows.map(row => row.id);
    const placedIn = async () => (await pool.query<{ region_id: number }>(
      'SELECT region_id FROM experience_regions WHERE experience_id = $1 AND region_id = ANY($2) ORDER BY 1', [BRIDGE, leaves],
    )).rows.map(row => row.region_id);
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'A crossing (layer fixture)', ST_SetSRID(ST_MakePoint(12.05, 55.6), 4326))`, [BRIDGE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q1000009', 'auto', NOW() FROM experience_sources s WHERE s.id = 8`, [BRIDGE],
    );
    expect(await placedIn()).toEqual([leaves[0]]);

    await pool.query(`ALTER TABLE experience_regions ADD CONSTRAINT layer_fixture_refuses CHECK (region_id <> ${leaves[1]}) NOT VALID`);
    try {
      const stopped = await build();
      expect(stopped.summary).not.toMatch(/bridges, tunnels and dams hold a line/);
      expect(notes.join('\n')).toMatch(/the lines of the bridges, tunnels and dams were not read from this layer, and their places keep the last build's: .*layer_fixture_refuses/);
    } finally {
      await pool.query('ALTER TABLE experience_regions DROP CONSTRAINT layer_fixture_refuses');
    }
    // Neither the line nor its regions: the two never part.
    expect(await rows(`SELECT 1 FROM record_geometries WHERE experience_id = ${BRIDGE}`)).toEqual([]);
    expect(await placedIn()).toEqual([leaves[0]]);

    await pool.query("UPDATE dump_builds SET status = 'success' WHERE id = $1", [buildId]);
    buildId = await newBuild();
    const next = await build();

    expect(next.summary).toMatch(/\. 1 bridges, tunnels and dams hold a line, and 1 lines changed\. /);
    expect(await placedIn()).toEqual(leaves);
  });

  it('reads the objects the catalogue names from the places as they are stored', async () => {
    await expect(pinnedObjects()).resolves.toEqual(expect.any(Array));
  });
});
