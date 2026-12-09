import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';

/**
 * A place is placed in the countries its sources agree on, and a minority
 * share of an outline or a line is held to the countries they name (#2135,
 * ADR-0251), against PostgreSQL.
 *
 * The fixture is a base-layer world view of its own, a root over leaves drawn
 * as boxes where the real borders run, each made of a division of its own and
 * carrying the attribution GADM's loader writes for it under GADM's point of
 * view, as the base layer's leaves do (`db/init/13-countries.sql`): Zambia's
 * Southern and Zimbabwe's Matabeleland North on the Zambezi at Victoria Falls;
 * the Yukon and Alaska at Kluane; Absheron, and GADM's Caspian Sea, which
 * names no country for its several holders, 36 km out to the Oil Rocks; the
 * Main-Tauber-Kreis, where the Limes Germanicus' item is pinned, and
 * Gelderland, over 300 km off; Lombardia and Ticino at Monte San Giorgio; Preah
 * Vihear and Si Sa Ket; West Bengal and Rajshahi at Gauḍa; Basel-Stadt, Grand
 * Est and Baden-Württemberg on the Rhine; Jerusalem and the West Bank;
 * Akrotiri, the United Kingdom's under GADM's point of view, and Limassol at
 * Kourion; Valle del Cauca, 455 km east of Malpelo, and Darién, 383 km
 * north-east of it; Calvados, a leaf of a France whose own box reaches the
 * sea at Juno Beach; and, as a shape of no real border, a pin at 61° north
 * with a Swedish leaf 20 km east and sixteen 32 km north. Each place carries
 * what its sources name, as read off the development catalogue on 2026-12-09
 * (the Limes Germanicus on 2026-12-10). Cambodia's point of view, a party's
 * of the fixture's own, reads Si Sa Ket as Cambodian, which placement, under
 * GADM's, does not read. The places are 9258–9272, the divisions' GADM row
 * ids 926000 on; all are deleted before and after.
 *
 * A second base-layer view is the same ground before `npm run
 * db:gadm-attributions` has written every leaf: Preah Vihear and Si Sa Ket,
 * the Zambezi's two banks and the Yukon carry none, British Columbia and
 * Alaska carry theirs. Its places are 9255–9257.
 */

const VIEW = 'Border countries fixture (#2135)';
const UNCODED_VIEW = 'Border countries fixture, codes not yet written (#2135)';
const UID_FROM = 926000;
/** A party's point of view of the fixture's own, Cambodia's, under which Si Sa Ket is Cambodian. */
const PARTY_VIEW = 'kh-fixture-2135';
const PLACE = {
  victoriaFalls: 9260, kluane: 9261, oilRocks: 9262, monteSanGiorgio: 9263, preahVihear: 9264, gauda: 9265,
  threeCountriesBridge: 9266, viaDolorosa: 9267, kourion: 9268, malpelo: 9269, highNorth: 9258, limes: 9270,
  junoBeach: 9271,
} as const;
const UNCODED = { preahVihear: 9255, victoriaFalls: 9256, kluane: 9257 } as const;

/** What GADM's point of view reads a leaf as: a country of the registry by its key, why it has none, or nothing. */
type Answer = string | { none: 'several_holders' } | null;
type Leaf = [string, Answer, number, number, number, number];

/** The leaves: name, what GADM's point of view reads it as, and the box west, south, east, north. */
const LEAVES: Leaf[] = [
  ['Southern', 'ZM', 25.0, -17.9285, 26.5, -16.5],
  ['Matabeleland North', 'ZW', 25.0, -19.0, 26.5, -17.9285],
  ['Yukon', 'CA', -141.0, 60.0, -136.0, 62.0],
  ['Alaska', 'US', -145.0, 59.0, -141.0, 62.0],
  ['Absheron', 'AZ', 49.5, 40.2, 50.4, 40.6],
  ['Caspian Sea', { none: 'several_holders' }, 50.4, 39.5, 51.5, 40.6],
  ['Main-Tauber-Kreis', 'DE', 9.3, 49.35, 9.9, 49.8],
  ['Gelderland', 'NL', 5.8, 51.8, 6.8, 52.5],
  ['Lombardia', 'IT', 8.80, 45.85, 8.93, 45.95],
  ['Ticino', 'CH', 8.93, 45.85, 9.05, 45.95],
  ['Preah Vihear', 'KH', 104.60, 14.30, 104.75, 14.395],
  ['Si Sa Ket', 'TH', 104.60, 14.395, 104.75, 14.50],
  ['West Bengal', 'IN', 88.05, 24.80, 88.1412, 25.00],
  ['Rajshahi', 'BD', 88.1412, 24.80, 88.25, 25.00],
  ['Basel-Stadt', 'CH', 7.55, 47.57, 7.5816, 47.61],
  ['Grand Est', 'FR', 7.5816, 47.57, 7.5926, 47.61],
  ['Baden-Württemberg', 'DE', 7.5926, 47.57, 7.62, 47.61],
  ['Jerusalem', 'IL', 35.20, 31.76, 35.2295, 31.79],
  ['West Bank', 'PS', 35.2295, 31.76, 35.26, 31.79],
  ['Akrotiri', 'GB', 32.85, 34.60, 32.8864, 34.70],
  ['Limassol', 'CY', 32.8864, 34.60, 32.95, 34.70],
  ['Valle del Cauca', 'CO', -77.5, 3.0, -76.0, 4.5],
  ['Darién', 'PA', -78.5, 5.5, -77.2, 8.5],
  // At 61° north a degree of longitude is half a degree of latitude: sixteen small Swedish leaves
  // 0.29° north of the pin are 32 km off, and the one 0.38° east only 20 km.
  ['Innlandet', 'NO', 9.0, 60.0, 10.02, 61.02],
  ...Array.from({ length: 16 }, (_, n): Leaf => [`Dalarna north ${n + 1}`, 'SE', 9.92 + n * 0.01, 61.29, 9.925 + n * 0.01, 61.30]),
  ['Dalarna east', 'SE', 10.38, 60.99, 10.43, 61.01],
];

/** The second view's leaves, most of them carrying no attribution yet. */
const UNCODED_LEAVES: Leaf[] = [
  ['Preah Vihear', null, 104.60, 14.30, 104.75, 14.395],
  ['Si Sa Ket', null, 104.60, 14.395, 104.75, 14.50],
  ['Southern', null, 25.0, -17.9285, 26.5, -16.5],
  ['Matabeleland North', null, 25.0, -19.0, 26.5, -17.9285],
  ['Yukon', null, -141.0, 60.5, -136.0, 62.0],
  ['British Columbia', 'CA', -141.0, 59.0, -136.0, 60.5],
  ['Alaska', 'US', -145.0, 59.0, -141.0, 62.0],
];

let view = 0;
let uncodedView = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[...Object.values(PLACE), ...Object.values(UNCODED)]]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = ANY($1))', [[VIEW, UNCODED_VIEW]]);
  await pool.query('DELETE FROM world_views WHERE name = ANY($1)', [[VIEW, UNCODED_VIEW]]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
  await pool.query('DELETE FROM points_of_view WHERE key = $1', [PARTY_VIEW]);
}

/**
 * A leaf of a view, made of a division of its own, with what GADM's point of view reads it as; its
 * geometry is written after its member, which clears it.
 */
async function leaf(inView: number, parent: number, [name, answer, west, south, east, north]: Leaf, uid: number): Promise<number> {
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid],
  )).rows[0].id;
  const region = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, true) RETURNING id', [inView, name, parent],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region, division]);
  await pool.query(
    'UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)) WHERE id = $1', [region, west, south, east, north],
  );
  if (answer !== null) {
    await pool.query(
      `INSERT INTO attributions (pov_id, region_id, country_id, no_country_basis)
       SELECT p.id, $1, (SELECT c.id FROM countries c WHERE c.key = $2), $3 FROM points_of_view p WHERE p.key = 'gadm'`,
      [region, typeof answer === 'string' ? answer : null, typeof answer === 'string' ? null : answer.none],
    );
  }
  return region;
}

/**
 * A place a reader is shown, at a coordinate, with a kind record of each
 * source naming the countries it names: a World Heritage site's number, a
 * Wikidata item otherwise.
 */
async function place(id: number, name: string, lon: number, lat: number, named: Array<[string, string[] | null]>): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
  );
  for (const [source, countries] of named) {
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_countries)
       SELECT $1, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $4 ELSE 'Q' || $4 || '001' END, 'auto', NOW(),
              (SELECT array_agg(c.id ORDER BY c.id) FROM countries c WHERE c.key = ANY($3::text[]))
         FROM experience_sources s WHERE s.name = $2`,
      [id, source, countries, String(id)],
    );
  }
}

/** The place's own outline (a box) or line (west to east), on its first kind record, as a run writes it; the place's copy follows. */
async function drawn(id: number, role: 'outline' | 'line', west: number, south: number, east: number, north: number): Promise<void> {
  const geom = role === 'outline'
    ? 'ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326))'
    : 'ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint($2, $3), ST_MakePoint($4, $5)), 4326))';
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $6, ${geom}, '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL ORDER BY r.id LIMIT 1`,
    [id, west, south, east, north, role],
  );
}

/** The leaves of a view a place is listed in for readers, by name. */
async function placedIn(id: number, inView = view): Promise<string[]> {
  const result = await pool.query<{ name: string }>(
    `SELECT r.name FROM experience_regions er
       JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
      WHERE er.experience_id = $1 AND er.listing = 'offered'
      ORDER BY r.name`,
    [id, inView],
  );
  return result.rows.map(row => row.name);
}

/** What placed the place in a leaf of the view. */
async function basesOf(id: number, leafName: string): Promise<string[]> {
  const result = await pool.query<{ basis: string }>(
    `SELECT esr.basis FROM experience_shape_regions esr
       JOIN regions r ON r.id = esr.region_id AND r.world_view_id = $2 AND r.name = $3
      WHERE esr.experience_id = $1 ORDER BY esr.basis`,
    [id, view, leafName],
  );
  return result.rows.map(row => row.basis);
}

const UNESCO = 'UNESCO World Heritage Sites';

/** A base-layer view of these leaves under one root, their divisions' GADM row ids from `uid`. */
async function baseLayer(name: string, leaves: Leaf[], uid: number): Promise<number> {
  const id = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [name],
  )).rows[0].id;
  const root = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, NULL) RETURNING id', [id, 'World'],
  )).rows[0].id;
  for (const [n, row] of leaves.entries()) await leaf(id, root, row, uid + n);
  return id;
}

beforeAll(async () => {
  await clear();
  view = await baseLayer(VIEW, LEAVES, UID_FROM);
  uncodedView = await baseLayer(UNCODED_VIEW, UNCODED_LEAVES, UID_FROM + 50);
  // France holds the beach at Courseulles-sur-Mer, and its leaf Calvados stops 1 km inland of it,
  // as a coast leaves a pin a few dozen metres out to sea in its country and in no leaf of it.
  const root = (await pool.query<{ id: number }>(
    'SELECT id FROM regions WHERE world_view_id = $1 AND parent_region_id IS NULL', [view],
  )).rows[0].id;
  const france = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, $3) RETURNING id', [view, 'France', root],
  )).rows[0].id;
  await leaf(view, france, ['Calvados', 'FR', -1.2, 48.8, 0.0, 49.33], UID_FROM + 45);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(-1.2, 48.8, 0.0, 49.45, 4326)) WHERE id = $1', [france]);
  // Cambodia reads the temple's promontory, which GADM files under Thailand's Si Sa Ket, as its own.
  await pool.query(
    `INSERT INTO points_of_view (key, kind, party_country_id, source)
     SELECT $1, 'party', c.id, 'spec fixture' FROM countries c WHERE c.key = 'KH'`, [PARTY_VIEW],
  );
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, r.id, c.id FROM points_of_view p, regions r, countries c
      WHERE p.key = $1 AND r.world_view_id = $2 AND r.name = 'Si Sa Ket' AND c.key = 'KH'`, [PARTY_VIEW, view],
  );

  // 78 m north of the Zambezi's line, in Zambia; both banks are the site.
  await place(PLACE.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', 25.857, -17.9278, [[UNESCO, ['ZM', 'ZW']]]);
  // 540 m east of Alaska, in the Yukon.
  await place(PLACE.kluane, 'Kluane / Wrangell-St. Elias / Glacier Bay / Tatshenshini-Alsek', -140.99, 61.0,
    [[UNESCO, ['CA', 'US']]]);
  // In GADM's Caspian Sea, which names no country, 36 km off Absheron.
  await place(PLACE.oilRocks, 'Oil Rocks', 50.83, 40.22, [['Towers', ['AZ']]]);
  // The whole frontier's item, pinned in Germany; its P17 names Germany and the Netherlands.
  await place(PLACE.limes, 'Limes Germanicus', 9.5, 49.5, [['Archaeology', ['DE', 'NL']]]);
  // The Juno Beach Centre at Courseulles-sur-Mer, on the beach: in France, and in no leaf of it.
  await place(PLACE.junoBeach, 'Juno Beach', -0.4609, 49.3366, [['Monuments & memorials', ['FR']]]);
  // 8 m from Ticino, in Lombardia: UNESCO names both, the item Switzerland alone.
  await place(PLACE.monteSanGiorgio, 'Monte San Giorgio', 8.9299, 45.90, [[UNESCO, ['CH', 'IT']], ['Archaeology', ['CH']]]);
  // 14.8 % of the temple's outline lies north of GADM's line, in Thailand.
  await place(PLACE.preahVihear, 'Temple of Preah Vihear', 104.68, 14.388, [[UNESCO, ['KH']]]);
  await drawn(PLACE.preahVihear, 'outline', 104.67, 14.38, 104.69, 14.3976);
  // 6.4 % of the city's outline lies in Bangladesh, which its item names.
  await place(PLACE.gauda, 'Gauḍa', 88.12, 24.87, [['Archaeology', ['BD', 'IN']]]);
  await drawn(PLACE.gauda, 'outline', 88.10, 24.86, 88.144, 24.88);
  // From Huningue to Weil am Rhein: 55 % in France, 37 % in Germany, 8 % in Basel-Stadt.
  await place(PLACE.threeCountriesBridge, 'Three Countries Bridge', 7.585, 47.59, [['Bridges & engineering marvels', ['DE', 'FR']]]);
  await drawn(PLACE.threeCountriesBridge, 'line', 7.58, 47.59, 7.60, 47.59);
  // A line whose sources name no country: 3.1 % in Jerusalem, the rest in the West Bank.
  await place(PLACE.viaDolorosa, 'Via Dolorosa', 35.235, 31.779, [['Squares & streets', null]]);
  await drawn(PLACE.viaDolorosa, 'line', 35.229, 31.779, 35.245, 31.779);
  // 82 % of the site in the British base of Akrotiri, the sources naming Cyprus.
  await place(PLACE.kourion, 'Kourion', 32.875, 34.665, [['Archaeology', ['CY']]]);
  await drawn(PLACE.kourion, 'outline', 32.87, 34.66, 32.89, 34.67);
  // In Norway, its sources naming Norway and Sweden.
  await place(PLACE.highNorth, 'Border fixture at 61° north', 10.0, 61.0, [[UNESCO, ['NO', 'SE']]]);
  // 455 km from Valle del Cauca, nearer Darién; held by no region.
  await place(PLACE.malpelo, 'Malpelo Fauna and Flora Sanctuary', -81.606, 4.003, [[UNESCO, ['CO']]]);

  await assignRegionsForExperiences(Object.values(PLACE), view);

  await place(UNCODED.preahVihear, 'Temple of Preah Vihear', 104.68, 14.388, [[UNESCO, ['KH']]]);
  await drawn(UNCODED.preahVihear, 'outline', 104.67, 14.38, 104.69, 14.3976);
  await place(UNCODED.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', 25.857, -17.9278, [[UNESCO, ['ZM', 'ZW']]]);
  // In the Yukon, which has no attribution yet, 5 km from British Columbia, which has.
  await place(UNCODED.kluane, 'Kluane / Wrangell-St. Elias / Glacier Bay / Tatshenshini-Alsek', -140.99, 60.55,
    [[UNESCO, ['CA', 'US']]]);
  await assignRegionsForExperiences(Object.values(UNCODED), uncodedView);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a point-only place in the countries its sources agree on (ADR-0251)', () => {
  it('is in the nearest leaf of each named country its pin is not in, as Victoria Falls is in Zambia and Zimbabwe', async () => {
    expect(await placedIn(PLACE.victoriaFalls)).toEqual(['Matabeleland North', 'Southern']);
    expect(await basesOf(PLACE.victoriaFalls, 'Matabeleland North')).toEqual(['source']);
    expect(await basesOf(PLACE.victoriaFalls, 'Southern')).toEqual(['point']);
    expect(await placedIn(PLACE.kluane)).toEqual(['Alaska', 'Yukon']);
  });

  it('gains nothing from a named country past 25 km, as the Limes Germanicus gains no Dutch leaf', async () => {
    expect(await placedIn(PLACE.limes)).toEqual(['Main-Tauber-Kreis']);
    // Nor from a leaf that names no country: the Oil Rocks gain no Absheron.
    expect(await placedIn(PLACE.oilRocks)).toEqual(['Caspian Sea']);
  });

  it('gains nothing where its pin lies in a region and in no leaf of it, as Juno Beach gains no Calvados', async () => {
    expect(await placedIn(PLACE.junoBeach)).toEqual([]);
    expect(await basesOf(PLACE.junoBeach, 'France')).toEqual(['point']);
  });

  it('is placed by its pin alone where its sources disagree, as Monte San Giorgio stays in Lombardia', async () => {
    expect(await placedIn(PLACE.monteSanGiorgio)).toEqual(['Lombardia']);
  });

  it('measures every leaf within reach on the sphere, not the pieces nearest in degrees, at 61° north', async () => {
    expect(await placedIn(PLACE.highNorth)).toEqual(['Dalarna east', 'Innlandet']);
  });

  it('is in the named country at any distance where no region holds its ground, as Malpelo is in Colombia', async () => {
    expect(await placedIn(PLACE.malpelo)).toEqual(['Valle del Cauca']);
    expect(await basesOf(PLACE.malpelo, 'Valle del Cauca')).toEqual(['source']);
  });
});

describe('a minority share of an outline or a line held to the sources (ADR-0251)', () => {
  it('places a country holding less than the most only where a source names it, as Preah Vihear is not in Thailand', async () => {
    expect(await placedIn(PLACE.preahVihear)).toEqual(['Preah Vihear']);
    expect(await placedIn(PLACE.gauda)).toEqual(['Rajshahi', 'West Bengal']);
  });

  it('reads a leaf\'s country under GADM\'s point of view alone, not under Cambodia\'s, which reads Si Sa Ket as its own', async () => {
    expect(await placedIn(PLACE.preahVihear)).toEqual(['Preah Vihear']);
  });

  it('keeps a line in Germany, named, and not in Basel-Stadt, not named, as the Three Countries Bridge', async () => {
    expect(await placedIn(PLACE.threeCountriesBridge)).toEqual(['Baden-Württemberg', 'Grand Est']);
  });

  it('keeps every share of 1 % or more where the sources name no country, as the Via Dolorosa', async () => {
    expect(await placedIn(PLACE.viaDolorosa)).toEqual(['Jerusalem', 'West Bank']);
  });

  it('keeps the country holding the most of it whatever the sources name, as Kourion in Akrotiri', async () => {
    expect(await placedIn(PLACE.kourion)).toEqual(['Akrotiri', 'Limassol']);
  });
});

describe('a base layer whose attributions are not all written yet (ADR-0251)', () => {
  it('keeps every share of 1 % or more in a leaf with no country, as Preah Vihear in Si Sa Ket', async () => {
    expect(await placedIn(UNCODED.preahVihear, uncodedView)).toEqual(['Preah Vihear', 'Si Sa Ket']);
  });

  it('adds no leaf to a place whose pin lies in a leaf with no country, as Victoria Falls and Kluane', async () => {
    expect(await placedIn(UNCODED.victoriaFalls, uncodedView)).toEqual(['Southern']);
    expect(await placedIn(UNCODED.kluane, uncodedView)).toEqual(['Yukon']);
  });
});
