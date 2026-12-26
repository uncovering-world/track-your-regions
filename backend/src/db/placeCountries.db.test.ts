import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { neutralPovSql, placeCountryNamesSql } from './placeRegionNames.js';
import { repoFile } from '../testSupport/repoFile.js';

/**
 * A place's country, read under a point of view from where it is placed
 * (`place_countries()`, ADR-0232 decision 5, #2135), against PostgreSQL: the
 * attributions of the base-layer leaves that hold it, never a region above
 * them. The fixture's base layer is cut from GADM 4.1 as the base-layer import
 * builds it on the development database: Australia's root over New South
 * Wales; Africa over Zambia's Southern province; North America over Canada's
 * Yukon and the United States' Alaska; the United Kingdom over Jersey; Turkey
 * filed under Europe and under Asia; China over Aksai Chin, GADM's `Z03`; and
 * GADM's Caspian Sea, a leaf under Asia with no country behind it. Each leaf
 * carries the attribution GADM's loader writes for it (`db/init-db.py`,
 * `db/gadm_countries.py`), and a party's point of view, India's, the fixture's
 * own, reads Aksai Chin otherwise. Ids are the fixture's own, and all are
 * deleted before and after.
 */

const VIEW = 'Place countries fixture (base layer)';
const PARTY = 'spec-party-india';
const PLACES = {
  sydneyTower: 9790, maidenTower: 9791, bosphorusBridge: 9792, operaHouse: 9793, montOrgueil: 9794,
  victoriaFalls: 9795, kluane: 9796, aksaiChinLake: 9797,
} as const;
/** The fixture's divisions carry GADM row ids from here on, so a run that stopped leaves nothing it cannot find. */
const UID_FROM = 979000;
let uid = UID_FROM;
let view: number;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACES)]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
  await pool.query('DELETE FROM points_of_view WHERE key = $1', [PARTY]);
}

/** A region of the fixture's base-layer view, over a division of its own. */
async function region(name: string, parent: number | null): Promise<number> {
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid++],
  )).rows[0].id;
  const id = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id', [view, name, parent],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [id, division]);
  return id;
}

type Answer = { key: string } | { basis: string };

/** The statement that writes a leaf's country under a point of view: a registry key, or why it has none. */
const ATTRIBUTE_SQL = `
  INSERT INTO attributions (pov_id, region_id, country_id, no_country_basis)
  SELECT p.id, $2, (SELECT id FROM countries WHERE key = $3), $4 FROM points_of_view p WHERE p.key = $1`;

async function attribute(pov: string, leaf: number, answer: Answer): Promise<void> {
  await pool.query(ATTRIBUTE_SQL, [pov, leaf, 'key' in answer ? answer.key : null, 'basis' in answer ? answer.basis : null]);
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

let leaves: Record<'newSouthWales' | 'zambiaSouthern' | 'yukon' | 'alaska' | 'jersey' | 'turkeyInEurope' | 'turkeyInAsia' | 'aksaiChin' | 'caspian', number>;

beforeEach(async () => {
  await clear();
  uid = UID_FROM;
  view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO points_of_view (key, kind, party_country_id, source) SELECT $1, 'party', id, 'spec' FROM countries WHERE key = 'IN'`, [PARTY],
  );
  const australia = await region('Australia', null);
  const africa = await region('Africa', null);
  const northAmerica = await region('North America', null);
  const europe = await region('Europe', null);
  const asia = await region('Asia', null);
  leaves = {
    newSouthWales: await region('New South Wales', australia),
    zambiaSouthern: await region('Southern', await region('Zambia', africa)),
    yukon: await region('Yukon', await region('Canada', northAmerica)),
    alaska: await region('Alaska', await region('United States', northAmerica)),
    jersey: await region('Jersey', await region('United Kingdom', europe)),
    turkeyInEurope: await region('Turkey', europe),
    turkeyInAsia: await region('Turkey', asia),
    aksaiChin: await region('Aksai Chin', await region('China', asia)),
    caspian: await region('Caspian Sea', asia),
  };
  const gadm: Array<[number, Answer]> = [
    [leaves.newSouthWales, { key: 'AU' }], [leaves.zambiaSouthern, { key: 'ZM' }], [leaves.yukon, { key: 'CA' }],
    [leaves.alaska, { key: 'US' }], [leaves.jersey, { key: 'JE' }], [leaves.turkeyInEurope, { key: 'TR' }],
    [leaves.turkeyInAsia, { key: 'TR' }], [leaves.aksaiChin, { key: 'CN' }], [leaves.caspian, { basis: 'several_holders' }],
  ];
  for (const [leaf, answer] of gadm) await attribute('gadm', leaf, answer);
  await attribute(PARTY, leaves.aksaiChin, { key: 'IN' });

  await placedIn(PLACES.sydneyTower, 'Sydney Tower', [australia, leaves.newSouthWales]);
  // Placed in the root alone, as a curator's assignment might: no leaf holds it.
  await placedIn(PLACES.operaHouse, 'Sydney Opera House', [australia]);
  await placedIn(PLACES.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', [africa, leaves.zambiaSouthern]);
  await placedIn(PLACES.kluane, 'Kluane / Wrangell-St. Elias', [leaves.yukon, leaves.alaska]);
  await placedIn(PLACES.montOrgueil, 'Mont Orgueil', [europe, leaves.jersey]);
  await placedIn(PLACES.bosphorusBridge, 'Bosphorus Bridge', [leaves.turkeyInEurope, leaves.turkeyInAsia]);
  await placedIn(PLACES.aksaiChinLake, 'Aksai Chin Lake', [asia, leaves.aksaiChin]);
  await placedIn(PLACES.maidenTower, 'Maiden Tower', [asia, leaves.caspian]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** The registry's keys of a place's countries under a point of view, with the reason where a leaf has none. */
async function countriesOf(place: number, pov = 'gadm'): Promise<Array<{ key: string | null; basis: string | null }>> {
  return (await pool.query<{ key: string | null; basis: string | null }>(
    `SELECT c.key, pc.no_country_basis AS basis
       FROM place_countries(ARRAY[$1]::int[], (SELECT id FROM points_of_view WHERE key = $2)) pc
       LEFT JOIN countries c ON c.id = pc.country_id
      ORDER BY c.key`, [place, pov],
  )).rows;
}

async function namesOf(place: number): Promise<string[] | null> {
  return (await pool.query<{ names: string[] | null }>(`SELECT ${placeCountryNamesSql(String(place))} AS names`)).rows[0].names;
}

describe("a place's country, read under a point of view from where it is placed (#2135)", () => {
  it("is the country of the leaf that holds it, under GADM's point of view", async () => {
    expect(await countriesOf(PLACES.victoriaFalls)).toEqual([{ key: 'ZM', basis: null }]);
    expect(await countriesOf(PLACES.kluane)).toEqual([{ key: 'CA', basis: null }, { key: 'US', basis: null }]);
    expect(await namesOf(PLACES.kluane)).toEqual(['Canada', 'United States']);
  });

  it('is read through the leaf, and never from a region above it', async () => {
    expect(await countriesOf(PLACES.sydneyTower)).toEqual([{ key: 'AU', basis: null }]);
    expect(await namesOf(PLACES.sydneyTower)).toEqual(['Australia']);
    // Held by the root alone, which carries no attribution of its own.
    expect(await countriesOf(PLACES.operaHouse)).toEqual([]);
    expect(await namesOf(PLACES.operaHouse)).toBeNull();
  });

  it('is the territory a place stands in, never the state above it', async () => {
    expect(await countriesOf(PLACES.montOrgueil)).toEqual([{ key: 'JE', basis: null }]);
  });

  it('is one country where GADM files it under two continents', async () => {
    expect(await namesOf(PLACES.bosphorusBridge)).toEqual(['Turkey']);
  });

  it("is what the point of view reads: Aksai Chin China's under GADM, India's under India's", async () => {
    expect(await countriesOf(PLACES.aksaiChinLake)).toEqual([{ key: 'CN', basis: null }]);
    expect(await countriesOf(PLACES.aksaiChinLake, PARTY)).toEqual([{ key: 'IN', basis: null }]);
    // The default every reader passes is GADM's until there is a neutral view.
    expect(await namesOf(PLACES.aksaiChinLake)).toEqual(['China']);
    expect((await pool.query(`SELECT key FROM points_of_view WHERE id = ${neutralPovSql}`)).rows).toEqual([{ key: 'gadm' }]);
  });

  it('reads no country where the leaf has none, with the reason, which #2938 owns for the Caspian', async () => {
    expect(await countriesOf(PLACES.maidenTower)).toEqual([{ key: null, basis: 'several_holders' }]);
    expect(await namesOf(PLACES.maidenTower)).toBeNull();
    // A point of view that states nothing of a leaf reads nothing there.
    expect(await countriesOf(PLACES.maidenTower, PARTY)).toEqual([]);
  });

  it('reads a region only while it is a leaf: Ladakh, once Aksai Chin is moved under it, answers nothing of its own', async () => {
    // A curator files Aksai Chin under Ladakh, as India does; Ladakh's row from GADM stays until the pass runs again.
    const ladakh = await region('Ladakh', await region('India', null));
    await attribute('gadm', ladakh, { key: 'IN' });
    await pool.query('UPDATE regions SET parent_region_id = $1 WHERE id = $2', [ladakh, leaves.aksaiChin]);
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`, [PLACES.aksaiChinLake, ladakh],
    );
    expect(await countriesOf(PLACES.aksaiChinLake)).toEqual([{ key: 'CN', basis: null }]);
  });
});

describe('the registry, the points of view and the attributions refuse what the model refuses (#2135)', () => {
  const zambia = (country: string | null, basis: string | null) => pool.query(ATTRIBUTE_SQL, ['gadm', leaves.zambiaSouthern, country, basis]);

  it('hold one answer per leaf and point of view: a country, or why none', async () => {
    await pool.query('DELETE FROM attributions WHERE region_id = $1', [leaves.zambiaSouthern]);
    await expect(zambia(null, null)).rejects.toThrow(/attributions_one_answer/);
    await expect(zambia('ZM', 'unclaimed')).rejects.toThrow(/attributions_one_answer/);
    await expect(zambia(null, 'disputed')).rejects.toThrow(/attributions_no_country_basis_check/);
    await zambia('ZM', null);
    await expect(zambia('ZW', null)).rejects.toThrow(/attributions_pkey/);
  });

  it('key a country by an ISO alpha-2 code or an x- key, never a provider code, and an item once', async () => {
    const country = (key: string, item: string | null) =>
      pool.query(`INSERT INTO countries (key, item, name, kind) VALUES ($1, $2, 'Spec', 'historical_state')`, [key, item]);
    await expect(country('XCA', null)).rejects.toThrow(/countries_key_check/);
    await expect(country('zm', null)).rejects.toThrow(/countries_key_check/);
    await expect(country('x-spec', 'P17')).rejects.toThrow(/countries_item_check/);
    await expect(country('x-spec', 'Q953')).rejects.toThrow(/countries_item/);
  });

  it('are seeded again by every db:migrate without spending an id on a row they hold', async () => {
    const ids = async () => (await pool.query<{ countries: string | null; povs: string | null }>(
      `SELECT pg_sequence_last_value(pg_get_serial_sequence('countries', 'id')::regclass)::text AS countries,
              pg_sequence_last_value(pg_get_serial_sequence('points_of_view', 'id')::regclass)::text AS povs`,
    )).rows[0];
    const before = await ids();
    await pool.query(readFileSync(repoFile('db', 'init', '13-countries.sql'), 'utf8'));
    expect(await ids()).toEqual(before);
  });

  it("name a party's country and only a party's, and hold one neutral view", async () => {
    await expect(pool.query(`INSERT INTO points_of_view (key, kind, source) VALUES ('spec-party', 'party', 'spec')`))
      .rejects.toThrow(/points_of_view_party_names_its_country/);
    await expect(pool.query(
      `INSERT INTO points_of_view (key, kind, party_country_id, source) SELECT 'spec-provider', 'provider', id, 'spec' FROM countries WHERE key = 'IN'`,
    )).rejects.toThrow(/points_of_view_party_names_its_country/);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO points_of_view (key, kind, source) VALUES ('spec-neutral-1', 'neutral', 'spec')`);
      await expect(client.query(`INSERT INTO points_of_view (key, kind, source) VALUES ('spec-neutral-2', 'neutral', 'spec')`))
        .rejects.toThrow(/points_of_view_one_neutral/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
