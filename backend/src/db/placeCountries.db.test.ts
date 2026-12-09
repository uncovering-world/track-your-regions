import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { placeCountryNamesSql } from './placeRegionNames.js';

/**
 * A place's country, read from where it is placed (`place_countries()`,
 * ADR-0232 decision 5, #2135), against PostgreSQL: the GADM country code of
 * the divisions behind the deepest base-layer regions that hold it, named
 * after the country's division. The fixture's base layer is cut from GADM 4.1
 * as the loader leaves it: Australia's root, the merged continent and
 * country, over New South Wales; the United Kingdom over Jersey; Turkey filed
 * under Europe and under Asia; and GADM's Caspian Sea, a unit filed as a
 * country with none behind it. Ids are the fixture's own; its divisions are
 * told by their GADM row ids, and all are deleted before and after.
 */

const VIEW = 'Place countries fixture (base layer)';
const PLACES = { sydneyTower: 9790, maidenTower: 9791, bosphorusBridge: 9792, operaHouse: 9793, montOrgueil: 9794 } as const;
/** The fixture's divisions carry GADM row ids from here on, so a run that stopped leaves nothing it cannot find. */
const UID_FROM = 979000;
let uid = UID_FROM;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACES)]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
}

async function division(name: string, parent: number | null, code: string | null): Promise<number> {
  return (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, parent_id, gadm_uid, gadm_country) VALUES ($1, $2, $3, $4) RETURNING id',
    [name, parent, uid++, code],
  )).rows[0].id;
}

/** A region of the fixture's base-layer view, one division as its member. */
async function region(view: number, name: string, parent: number | null, member: number): Promise<number> {
  const id = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id', [view, name, parent],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [id, member]);
  return id;
}

async function placedIn(place: number, name: string, regions: number[]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(10, 10), 4326))`, [place, name],
  );
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) SELECT $1, unnest($2::int[]), 'manual'`,
    [place, regions],
  );
}

beforeEach(async () => {
  await clear();
  const australia = await division('Australia', null, 'AUS');
  const newSouthWales = await division('New South Wales', australia, 'AUS');
  const asia = await division('Asia', null, null);
  const caspian = await division('Caspian Sea', asia, 'XCA');
  const europe = await division('Europe', null, null);
  const turkeyInEurope = await division('Turkey', europe, 'TUR');
  const turkeyInAsia = await division('Turkey', asia, 'TUR');
  const unitedKingdom = await division('United Kingdom', europe, 'GBR');
  const jersey = await division('Jersey', unitedKingdom, 'JEY');

  const view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  // The view sets Australia's states straight under its root, as the base-layer import does.
  const australiaRegion = await region(view, 'Australia', null, australia);
  const asiaRegion = await region(view, 'Asia', null, asia);
  const europeRegion = await region(view, 'Europe', null, europe);
  const newSouthWalesRegion = await region(view, 'New South Wales', australiaRegion, newSouthWales);
  await placedIn(PLACES.sydneyTower, 'Sydney Tower', [australiaRegion, newSouthWalesRegion]);
  // A curator's assignment to one region, which holds none of the regions above it.
  await placedIn(PLACES.operaHouse, 'Sydney Opera House', [newSouthWalesRegion]);
  await placedIn(PLACES.maidenTower, 'Maiden Tower', [asiaRegion, await region(view, 'Caspian Sea', asiaRegion, caspian)]);
  const unitedKingdomRegion = await region(view, 'United Kingdom', europeRegion, unitedKingdom);
  await placedIn(PLACES.montOrgueil, 'Mont Orgueil', [europeRegion, unitedKingdomRegion, await region(view, 'Jersey', unitedKingdomRegion, jersey)]);
  await placedIn(PLACES.bosphorusBridge, 'Bosphorus Bridge', [
    europeRegion, await region(view, 'Turkey', europeRegion, turkeyInEurope),
    asiaRegion, await region(view, 'Turkey', asiaRegion, turkeyInAsia),
  ]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

async function countriesOf(place: number): Promise<Array<{ country: string; name: string }>> {
  return (await pool.query<{ country: string; name: string }>(
    'SELECT country, name FROM place_countries(ARRAY[$1]::int[]) ORDER BY country', [place],
  )).rows;
}

describe("a place's country, read from where it is placed (#2135)", () => {
  it('is the country its regions\' divisions belong to, never the state a view sets under its continent', async () => {
    // The base-layer view sets New South Wales one level under its root, where a reading by
    // the view's levels took it for the Sydney Tower's country.
    expect(await countriesOf(PLACES.sydneyTower)).toEqual([{ country: 'AUS', name: 'Australia' }]);
    const names = await pool.query<{ names: string[] }>(`SELECT ${placeCountryNamesSql(String(PLACES.sydneyTower))} AS names`);
    expect(names.rows[0].names).toEqual(['Australia']);
  });

  it('is read up to the country\'s division from a region below it, where the place is held in that region alone', async () => {
    expect(await countriesOf(PLACES.operaHouse)).toEqual([{ country: 'AUS', name: 'Australia' }]);
  });

  it('is the territory a place stands in, never the state GADM files it under too', async () => {
    expect(await countriesOf(PLACES.montOrgueil)).toEqual([{ country: 'JEY', name: 'Jersey' }]);
  });

  it('is one country where GADM files it under two continents', async () => {
    expect(await countriesOf(PLACES.bosphorusBridge)).toEqual([{ country: 'TUR', name: 'Turkey' }]);
  });

  it('reads a unit GADM files as a country with none behind it as that unit, which #2938 owns', async () => {
    // Old Baku's Maiden Tower lies in GADM's Caspian Sea: its country reads as the sea until
    // the base layer's non-country units are answered (#2938), not here.
    expect(await countriesOf(PLACES.maidenTower)).toEqual([{ country: 'XCA', name: 'Caspian Sea' }]);
  });
});
