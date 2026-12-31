import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarkerAddress } from '../../sync/lifeMarkers/address.js';
import type { StreetItem } from './layerStreets.js';

/**
 * The addresses of the listed people's markers, written by a build of the
 * OpenStreetMap layer (#3462, ADR-0309): the real osmium cuts a small planet
 * drawn here, the real osm2pgsql loads it, and nothing is asked of the host.
 *
 * The planet holds a street item's street, and three kilometres east of it a
 * plaque on number 5 of a street of the same name. That street bends round the
 * item, so its box reaches the item's point though none of its nodes comes
 * near: cut with the item's ground it would be loaded as the item's line.
 */

const ITEM: StreetItem = { qid: 'Q1000101', lat: 51.5, lon: 0, names: ['High Street'] };
/** This machine's own free room says nothing about the build under test (#3873). */
vi.mock('../localCopies.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../localCopies.js')>(),
  diskOf: async () => ({ device: 1, blocks: 1, bsize: 1, free: 500 * 1024 ** 3 }),
}));
vi.mock('./layerStreets.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./layerStreets.js')>(),
  streetItems: vi.fn(async () => (noStreets ? [] : [ITEM])),
}));
/** Whether no street is looked for, as where the kept copy of Wikidata holds none. */
let noStreets = false;
/** Whether `osmium export` fails, as on a full disk. */
let exportFails = false;
/** The files each extract of the build read. */
const extracted: string[] = [];
vi.mock('./tools.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./tools.js')>();
  return {
    ...real,
    runTool: vi.fn(async (...call: Parameters<typeof real.runTool>) => {
      if (call[1][0] === 'extract') extracted.push(basename(call[1].find((each, i) => i > 0 && each.endsWith('.osm.pbf'))!));
      if (exportFails && call[1][0] === 'export') throw new Error('osmium export failed (1): no space left on device');
      return real.runTool(...call);
    }),
  };
});

const { pool } = await import('../../../db/index.js');
const { updateLayer } = await import('./layerBuild.js');
const { CURRENT_PLANET } = await import('./planetCurrent.js');
const { OSMIUM, runTool } = await import('./tools.js');

/** A plaque that names George Washington (Q23), who is listed. */
const PLAQUE_TAGS = { historic: 'memorial', memorial: 'plaque', 'subject:wikidata': 'Q23' };
const opl = (tags: Record<string, string>) => Object.entries(tags).map(([key, value]) => `${key}=${value.replaceAll(' ', '%20%')}`).join(',');
const node = (id: number, lon: number, lat: number, tags = {}) => `n${id} v1 dV c1 t2026-12-01T00:00:00Z i1 utest T${opl(tags)} x${lon} y${lat}`;
const way = (id: number, nodes: number[], tags: Record<string, string>) => `w${id} v1 dV c1 t2026-12-01T00:00:00Z i1 utest T${opl(tags)} Nn${nodes.join(',n')}`;
const PLANET = [
  node(1, -0.001, 51.5), node(2, 0.001, 51.5),
  // The street of the plaque: past its house, north, and back west over the item.
  node(11, 0.0495, 51.5001), node(12, 0.0505, 51.5001), node(13, 0.0505, 51.53), node(14, -0.05, 51.53),
  // The house, 5 High Street, with the plaque on its south wall, and the house next door.
  node(21, 0.0499, 51.5002), node(22, 0.0501, 51.5002), node(23, 0.0501, 51.5003), node(24, 0.0499, 51.5003),
  node(25, 0.0503, 51.5002), node(26, 0.0503, 51.5003),
  node(100, 0.05, 51.5002, PLAQUE_TAGS),
  way(1, [1, 2], { highway: 'residential', name: 'High Street' }),
  way(2, [11, 12, 13, 14], { highway: 'residential', name: 'High Street' }),
  way(3, [21, 22, 23, 24, 21], { building: 'yes', name: 'The House', 'addr:housenumber': '5' }),
  way(4, [22, 25, 26, 23, 22], { building: 'yes', 'addr:housenumber': '7' }),
].join('\n');

let dumpsDir = '';
const notes: string[] = [];

async function clear(): Promise<void> {
  await pool.query('TRUNCATE workbench.life_marker_addresses, osm_layer_builds, osm_objects');
  await pool.query('DROP TABLE IF EXISTS workbench.osm_objects_next, workbench.osm2pgsql_properties');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

async function build(): Promise<{ buildId: number; summary: string }> {
  const buildId = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'running') RETURNING id`,
  )).rows[0].id;
  const { summary } = await updateLayer({
    buildId, dumpsDir, asKept: true, signal: new AbortController().signal, onPhase: () => undefined, onNote: note => notes.push(note),
  });
  // As the worker ends it, so the next one may start.
  await pool.query(`UPDATE dump_builds SET status = 'success', finished_at = now() WHERE id = $1`, [buildId]);
  return { buildId, summary: summary ?? '' };
}

const addresses = async () => (await pool.query('SELECT * FROM workbench.life_marker_addresses ORDER BY marker')).rows;
const aboutAddresses = () => notes.filter(note => note.includes('addresses'));

beforeEach(async () => {
  exportFails = false;
  noStreets = false;
  extracted.length = 0;
  notes.length = 0;
  await clear();
  await rm(dumpsDir || join(tmpdir(), 'osm-markers-none'), { recursive: true, force: true });
  dumpsDir = await mkdtemp(join(tmpdir(), 'osm-markers-'));
  await writeFile(join(dumpsDir, 'planet.osm.opl'), `${PLANET}\n`);
  await runTool(OSMIUM, ['cat', join(dumpsDir, 'planet.osm.opl'), '-o', join(dumpsDir, CURRENT_PLANET)], { signal: new AbortController().signal });
  await writeFile(join(dumpsDir, 'planet-current.state.json'), JSON.stringify({ sequence: 5205, timestamp: '2026-12-13T00:00:00.000Z', base: 'planet-261019.osm.pbf' }));
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

/** The layer in place, holding the plaque as the build before left it. */
const plaqueInPlace = () => pool.query(
  `INSERT INTO osm_objects (osm_type, osm_id, tags, geom) VALUES ('N', 100, $1, ST_SetSRID(ST_MakePoint(0.05, 51.5002), 4326))`,
  [JSON.stringify(PLAQUE_TAGS)],
);

describe('the addresses a build of the layer writes', () => {
  it('reads the address of a marker of the layer before, and adds no way to the street lines', async () => {
    await plaqueInPlace();
    const { buildId, summary } = await build();
    expect(await addresses()).toEqual([{
      marker: 'node/100', street: 'High Street', street_en: null, house_number: '5', house_name: 'The House', house_name_en: null,
      read_from: 'way/3', build_id: buildId,
    }]);
    expect(aboutAddresses()).toEqual([]);
    expect(summary).toContain('. 1 of the 1 markers of famous people have a street and a house number.');
    // The plaque's own street and houses never enter the layer.
    expect((await pool.query('SELECT osm_type, osm_id::int AS id, street_item FROM osm_objects ORDER BY osm_type, osm_id')).rows).toEqual([
      { osm_type: 'N', id: 100, street_item: null }, { osm_type: 'W', id: 1, street_item: ITEM.qid },
    ]);
  });

  it('gives a marker new in this build its address at the next one', async () => {
    await build();
    expect(await addresses()).toEqual([]);
    const { buildId } = await build();
    expect(await addresses()).toMatchObject([{ marker: 'node/100', house_number: '5', build_id: buildId }]);
  });

  it('leaves the addresses as they were where the read fails, says so, and keeps the layer', async () => {
    await plaqueInPlace();
    const before = (await build()).buildId;
    exportFails = true;
    const { buildId, summary } = await build();
    expect(await addresses()).toMatchObject([{ marker: 'node/100', house_number: '5', build_id: before }]);
    expect(aboutAddresses()).toEqual([expect.stringContaining('were not read from this layer, and they keep the last build\'s: osmium export failed (1): no space left on device')]);
    expect(summary).not.toContain('markers of famous people');
    expect((await pool.query('SELECT max(build_id) AS id FROM osm_layer_builds')).rows).toEqual([{ id: buildId }]);
  });

  it('reads the planet for no marker alone: with no street looked for, it says so and leaves the addresses as they were', async () => {
    await plaqueInPlace();
    const before = (await build()).buildId;
    // Of the planet once, and then of what that wrote.
    expect(extracted).toEqual([CURRENT_PLANET, 'near-both.osm.pbf', 'near-both.osm.pbf']);
    extracted.length = 0;
    noStreets = true;
    const { buildId } = await build();
    expect(extracted).toEqual([]);
    expect(aboutAddresses()).toEqual([expect.stringContaining('were not read from this layer, and they keep the last build\'s: no street or square was looked for')]);
    expect(await addresses()).toMatchObject([{ marker: 'node/100', house_number: '5', build_id: before }]);
    expect((await pool.query('SELECT max(build_id) AS id FROM osm_layer_builds')).rows).toEqual([{ id: buildId }]);
  });

  it('writes all the addresses or none', async () => {
    await plaqueInPlace();
    const before = (await build()).buildId;
    const { replaceMarkerAddresses } = await import('../../sync/lifeMarkers/addressStore.js');
    const none: MarkerAddress = { street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: null };
    // A number with no street to it, which the table refuses.
    await expect(replaceMarkerAddresses(new Map([['node/1', none], ['node/2', { ...none, houseNumber: '5' }]]), before)).rejects.toThrow(/number_on_a_street/);
    expect(await addresses()).toMatchObject([{ marker: 'node/100', build_id: before }]);
    await replaceMarkerAddresses(new Map([['node/1', none]]), before);
    expect(await addresses()).toMatchObject([{ marker: 'node/1', street: null, read_from: null }]);
  });
});
