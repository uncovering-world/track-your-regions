import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { countriesOfPoints, groundOfPoints } from '../../../db/countriesOfPoints.js';
import type { MarkerAddress } from './address.js';
import { addressesOf, replaceMarkerAddresses } from './addressStore.js';

/**
 * The address of each marker as the run of Famous people's places reads it
 * (ADR-0312), against PostgreSQL: the parts a build of the layer kept, in the
 * order of the country the marker stands in, which is known before the place
 * is written. The fixture's base layer holds a leaf in Dublin and one in Vienna.
 */

const VIEW = 'Marker addresses fixture (base layer)';
const UID_FROM = 931200;
const DUBLIN = { lon: -6.25, lat: 53.33 };
const VIENNA = { lon: 16.3631, lat: 48.2188 };
const AT_SEA = { lon: -30, lat: 45 };

async function clear(): Promise<void> {
  await pool.query('TRUNCATE workbench.life_marker_addresses, osm_layer_builds');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 9]);
}

async function leaf(view: number, uid: number, country: string, { lon, lat }: { lon: number; lat: number }): Promise<void> {
  const { rows: [division] } = await pool.query<{ id: number }>('INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [country, uid]);
  const { rows: [region] } = await pool.query<{ id: number }>('INSERT INTO regions (world_view_id, name, is_leaf) VALUES ($1, $2, true) RETURNING id', [view, country]);
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region.id, division.id]);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_Expand(ST_SetSRID(ST_MakePoint($2, $3), 4326), 0.1)) WHERE id = $1', [region.id, lon, lat]);
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = $2`, [region.id, country],
  );
}

const parts = (over: Partial<MarkerAddress>): MarkerAddress =>
  ({ street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: null, ...over });

beforeEach(async () => {
  await clear();
  const { rows: [view] } = await pool.query<{ id: number }>("INSERT INTO world_views (name, source_type) VALUES ($1, 'base_layer') RETURNING id", [VIEW]);
  await leaf(view.id, UID_FROM, 'IE', DUBLIN);
  await leaf(view.id, UID_FROM + 1, 'AT', VIENNA);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the addresses the run reads', () => {
  it('says the country of each point in the order asked, and none at sea', async () => {
    expect(await countriesOfPoints([VIENNA, AT_SEA, DUBLIN, VIENNA])).toEqual(['AT', null, 'IE', 'AT']);
    expect(await countriesOfPoints([])).toEqual([]);
  });

  it('says none where only a region above the leaves holds the point, though it was a leaf and keeps its country', async () => {
    await pool.query("UPDATE regions SET is_leaf = false WHERE name = 'IE' AND world_view_id = (SELECT id FROM world_views WHERE name = $1)", [VIEW]);
    expect(await countriesOfPoints([DUBLIN, VIENNA])).toEqual([null, 'AT']);
  });

  it('tells a leaf of no one country from the sea', async () => {
    await pool.query("DELETE FROM attributions WHERE region_id IN (SELECT r.id FROM regions r JOIN world_views v ON v.id = r.world_view_id WHERE r.name = 'IE' AND v.name = $1)", [VIEW]);
    expect(await groundOfPoints([DUBLIN, AT_SEA, VIENNA])).toEqual([
      { onLand: true, country: null }, { onLand: false, country: null }, { onLand: true, country: 'AT' },
    ]);
  });

  it('writes each as its country does, with the day the map was current to', async () => {
    const { rows: [build] } = await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id");
    await pool.query(
      `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned)
       VALUES ($1, 'planet.osm.pbf', '2026-12-22', '2026-12-21T23:59:59Z', 1, 0)`, [build.id],
    );
    await replaceMarkerAddresses(new Map([
      ['node/1', parts({ street: 'Sandymount Avenue', houseNumber: '13', readFrom: 'way/11' })],
      ['node/2', parts({ street: 'Berggasse', streetEn: 'Mountain Lane', houseNumber: '19', readFrom: 'way/12' })],
      ['node/3', parts({})],
    ]), build.id);
    const markers = [{ ref: 'node/1', ...DUBLIN }, { ref: 'node/2', ...VIENNA }, { ref: 'node/3', ...VIENNA }, { ref: 'node/4', ...VIENNA }];
    // The third was looked at and has no address; the fourth nobody has looked at yet.
    expect(await addressesOf(markers)).toEqual(new Map([
      ['node/1', { text: '13 Sandymount Avenue', textEn: null, readFrom: 'way/11', readAt: '2026-12-21' }],
      ['node/2', { text: 'Berggasse 19', textEn: 'Mountain Lane 19', readFrom: 'way/12', readAt: '2026-12-21' }],
      ['node/3', null],
    ]));
  });
});
