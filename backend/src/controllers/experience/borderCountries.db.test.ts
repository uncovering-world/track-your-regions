import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { answerBorderCountries, takeBackBorderCountries } from './borderAnswers.js';
import { queryBorderCountries } from './borderCountries.js';
import { getPlaceCountries } from './placeCountries.js';
import type { BorderQuestion } from '../../api/responses/borderQuestion.js';
import { assignRegionsForExperiences } from '../../services/sync/regionAssignmentService.js';

/**
 * Which places placement asks a curator the country of, the card that asks it,
 * the curate dialog's Countries field, a curator's answer from either and its
 * take-back (#2135, ADR-0251 decisions 6 and 8), against PostgreSQL.
 *
 * The fixture is a base-layer world view of its own, its leaves drawn as boxes
 * where the real borders run, each carrying the attribution GADM's loader
 * writes under GADM's point of view: Lombardia and Ticino at Monte San Giorgio,
 * 8 m apart; Nabatiyeh, Lebanon's, holding Tel Dan, with Israel's Golan 84 m
 * east and HaZafon 431 m south; Absheron and GADM's Caspian Sea, which names no
 * country, 123 m apart at the Maiden Tower; the Zambezi's two banks at Victoria
 * Falls; Jerusalem and the West Bank, 973 m from Dominus Flevit; South and
 * North Nicosia at the Cyprus Museum; Tulcea and Odesa, 18.7 km from the Danube
 * Delta's outline; West Bengal and Rajshahi at the Kotwali Darwaza, Gauḍa's gate
 * on the line. What each source names is as read off the development catalogue
 * on 2026-12-10, but for the gate's, which the fixture sets: no catalogue place
 * drawn as a point with an outline of its own is named a country its pin is not
 * in today. The places are 9060–9068, the divisions' GADM row ids 925000 on;
 * all are deleted before and after.
 */

const VIEW = 'Border questions fixture (#2135)';
const UID_FROM = 925000;
const ADMIN = 'border-questions-admin-2135';
const CURATOR = 'border-questions-curator-2135';
const PLACE = {
  monteSanGiorgio: 9060, telDan: 9061, maidenTower: 9062, victoriaFalls: 9063, dominusFlevit: 9064,
  cyprusMuseum: 9066, danubeDelta: 9067, kotwaliDarwaza: 9068,
} as const;
const ALL = Object.values(PLACE);

/** A leaf: name, the country GADM's point of view reads it as (a registry key, or null for none), and its box. */
type Leaf = [string, string | null, number, number, number, number];
const LEAVES: Leaf[] = [
  ['Lombardia', 'IT', 8.80, 45.85, 8.93, 45.95],
  ['Ticino', 'CH', 8.93, 45.85, 9.05, 45.95],
  ['Nabatiyeh', 'LB', 35.40, 33.2447, 35.6534, 33.40],
  ['HaZafon', 'IL', 35.40, 32.90, 35.6534, 33.2447],
  ['Golan', 'IL', 35.6534, 32.90, 35.80, 33.40],
  ['Absheron', 'AZ', 49.5, 40.2, 49.8357, 40.6],
  ['Caspian Sea', null, 49.8357, 39.5, 51.5, 40.6],
  ['Southern', 'ZM', 25.0, -17.9285, 26.5, -16.5],
  ['Matabeleland North', 'ZW', 25.0, -19.0, 26.5, -17.9285],
  ['Jerusalem', 'IL', 35.15, 31.70, 35.2317, 31.85],
  ['West Bank', 'PS', 35.2317, 31.70, 35.30, 31.85],
  ['South Nicosia', 'CY', 33.30, 35.10, 33.45, 35.17],
  ['North Nicosia', 'x-northern-cyprus', 33.30, 35.17, 33.45, 35.25],
  ['Tulcea', 'RO', 28.5, 44.5, 29.9, 45.2],
  ['Odesa', 'UA', 28.5, 45.2, 30.0, 46.0],
  ['West Bengal', 'IN', 87.9, 24.7, 88.14, 25.0],
  ['Rajshahi', 'BD', 88.14, 24.7, 88.4, 25.0],
];

let view = 0;
let adminId = 0;
let curatorId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid BETWEEN $1 AND $2', [UID_FROM, UID_FROM + 99]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN, CURATOR]]);
}

async function leaf(parent: number, [name, country, west, south, east, north]: Leaf, uid: number): Promise<void> {
  const division = (await pool.query<{ id: number }>(
    'INSERT INTO administrative_divisions (name, gadm_uid) VALUES ($1, $2) RETURNING id', [name, uid],
  )).rows[0].id;
  const region = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, $3, true) RETURNING id', [view, name, parent],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region, division]);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)) WHERE id = $1', [region, west, south, east, north]);
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id, no_country_basis)
     SELECT p.id, $1, (SELECT c.id FROM countries c WHERE c.key = $2), CASE WHEN $2::text IS NULL THEN 'several_holders' END
       FROM points_of_view p WHERE p.key = 'gadm'`,
    [region, country],
  );
}

/** A place a reader is shown, at a coordinate, with a kind record of each source naming what it names. */
async function place(id: number, name: string, lon: number, lat: number, named: Array<[string, string[] | null]>): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat]);
  for (const [source, countries] of named) {
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_countries)
       SELECT $1, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $4 ELSE 'Q' || $4 || '002' END, 'auto', NOW(),
              (SELECT array_agg(c.id ORDER BY c.id) FROM countries c WHERE c.key = ANY($3::text[]))
         FROM experience_sources s WHERE s.name = $2`,
      [id, source, countries, String(id)],
    );
  }
}

/** The outline a place's kind record reads from the OpenStreetMap layer: a box. */
async function outline(id: number, west: number, south: number, east: number, north: number): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)), '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [id, west, south, east, north],
  );
}

const UNESCO = 'UNESCO World Heritage Sites';

beforeAll(async () => {
  await clear();
  view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  const root = (await pool.query<{ id: number }>(
    'INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, $2, NULL) RETURNING id', [view, 'World'],
  )).rows[0].id;
  for (const [n, row] of LEAVES.entries()) await leaf(root, row, UID_FROM + n);
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
});

/** Every fixture place made again as the development catalogue holds it, and placed. */
beforeEach(async () => {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ALL]);
  // 8 m west of Ticino; UNESCO names both, Wikidata Switzerland alone.
  await place(PLACE.monteSanGiorgio, 'Monte San Giorgio', 8.9299, 45.90, [[UNESCO, ['CH', 'IT']], ['Archaeology', ['CH']]]);
  // 84 m inside GADM's Lebanon; Wikidata names Israel.
  await place(PLACE.telDan, 'Dan', 35.6525, 33.2486, [['Archaeology', ['IL']]]);
  // In GADM's Caspian Sea, 123 m off Absheron's shore; Wikidata names Azerbaijan.
  await place(PLACE.maidenTower, 'Maiden Tower', 49.8372, 40.3662, [['Towers', ['AZ']]]);
  // 78 m north of the Zambezi, in Zambia; both banks are the site.
  await place(PLACE.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', 25.857, -17.9278, [[UNESCO, ['ZM', 'ZW']]]);
  // On the Mount of Olives, 973 m from Israel's leaf; its sources name nothing.
  await place(PLACE.dominusFlevit, 'Dominus Flevit', 35.2420, 31.7786, [['Places of worship', null]]);
  // 222 m inside GADM's Northern Cyprus; Wikidata names Cyprus.
  await place(PLACE.cyprusMuseum, 'Cyprus Museum', 33.356, 35.1720, [['Archaeology', ['CY']]]);
  // Its outline 18.7 km from Ukraine; UNESCO names Romania.
  await place(PLACE.danubeDelta, 'Danube Delta', 29.3, 44.9, [[UNESCO, ['RO']]]);
  await outline(PLACE.danubeDelta, 29.0, 44.8, 29.7, 45.03);
  // A point drawn with its outline, under a hectare: its pin in West Bengal, 11 % of its outline there
  // and the rest in Rajshahi; a source names Bangladesh.
  await place(PLACE.kotwaliDarwaza, 'Kotwali Darwaza', 88.1395, 24.8656, [['Archaeology', ['BD']]]);
  await outline(PLACE.kotwaliDarwaza, 88.1399, 24.8652, 88.1408, 24.8660);
  await assignRegionsForExperiences([...ALL], view);
});

/** The country question placement left about each place, by reason. */
async function asked(): Promise<Record<number, { reason: string; countries: string[] }>> {
  const rows = await pool.query<{ experience_id: number; reason: string; countries: string[] }>(
    `SELECT q.experience_id, q.reason,
            ARRAY(SELECT c.key FROM unnest(q.countries) WITH ORDINALITY u(id, n) JOIN countries c ON c.id = u.id ORDER BY u.n) AS countries
       FROM placement_asks q WHERE q.world_view_id = $1 AND q.experience_id = ANY($2::int[])`,
    [view, ALL],
  );
  return Object.fromEntries(rows.rows.map(r => [r.experience_id, { reason: r.reason, countries: r.countries }]));
}

/** The leaves of the view a place is listed in for readers, by name. */
async function placedIn(id: number): Promise<string[]> {
  const result = await pool.query<{ name: string }>(
    `SELECT r.name FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.is_leaf AND r.world_view_id = $2
      WHERE er.experience_id = $1 AND er.listing = 'offered' ORDER BY r.name`,
    [id, view],
  );
  return result.rows.map(row => row.name);
}

const regionId = async (name: string) =>
  (await pool.query<{ id: number }>('SELECT id FROM regions WHERE world_view_id = $1 AND name = $2', [view, name])).rows[0].id;
const countryId = async (key: string) =>
  (await pool.query<{ id: number }>('SELECT id FROM countries WHERE key = $1', [key])).rows[0].id;

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);
type Body = Parameters<typeof answerBorderCountries>[0]['body'];
const answer = (id: number, body: Body, caller = admin()) => answerBorderCountries({ params: { id }, body, caller });

/** The card of a place as the queue reads it. */
async function card(id: number): Promise<BorderQuestion> {
  const read = await queryBorderCountries([id], { params: [adminId], membershipSourceFilter: '', scopeFilter: 'TRUE' });
  return read.rows[0].border_question as BorderQuestion;
}

describe('the country questions placement leaves to a curator', () => {
  it('asks a place a source names a country its own ground is not in, whether or not its sources placed it there', async () => {
    const questions = await asked();
    // Placement reached Israel by its source, in Golan; the pin's own ground is Lebanon's.
    expect(await placedIn(PLACE.telDan)).toEqual(['Golan', 'Nabatiyeh']);
    expect(questions[PLACE.telDan]).toEqual({ reason: 'named', countries: ['IL'] });
    // The sea is no country, so it counts in none.
    expect(questions[PLACE.maidenTower]).toEqual({ reason: 'named', countries: ['AZ'] });
  });

  it('asks nothing of a place its ground puts in a country named, an outline, or sources naming none or its pin\'s', async () => {
    const questions = await asked();
    expect(questions[PLACE.victoriaFalls]).toBeUndefined();
    expect(questions[PLACE.danubeDelta]).toBeUndefined();
    // Its outline places it in Bangladesh, which its pin is not in.
    expect(await placedIn(PLACE.kotwaliDarwaza)).toEqual(['Rajshahi', 'West Bengal']);
    expect(questions[PLACE.kotwaliDarwaza]).toBeUndefined();
    expect(questions[PLACE.dominusFlevit]).toBeUndefined();
    // UNESCO names Italy, where its pin is, beside Switzerland.
    expect(questions[PLACE.monteSanGiorgio]).toBeUndefined();
  });

  it('asks nothing on a line two points of view dispute (ADR-0251 decision 8)', async () => {
    expect((await asked())[PLACE.cyprusMuseum]).toBeUndefined();
  });

  it('asks nothing where its pin\'s leaf has no country read yet, as before the attributions are written', async () => {
    const nabatiyeh = await regionId('Nabatiyeh');
    const kept = await pool.query('DELETE FROM attributions WHERE region_id = $1 RETURNING *', [nabatiyeh]);
    try {
      await assignRegionsForExperiences([PLACE.telDan], view);
      expect((await asked())[PLACE.telDan]).toBeUndefined();
    } finally {
      await pool.query(
        'INSERT INTO attributions (pov_id, region_id, country_id, no_country_basis) VALUES ($1, $2, $3, $4)',
        [kept.rows[0].pov_id, nabatiyeh, kept.rows[0].country_id, kept.rows[0].no_country_basis],
      );
    }
  });
});

describe('the border card and a curator\'s answer', () => {
  it('reads what placement read, and offers each country with the leaves it would stand in', async () => {
    const question = await card(PLACE.telDan);
    expect(question.reason).toBe('named');
    expect(question.sources).toEqual([{ scheme: 'wikidata', externalId: 'Q9061002', countries: [{ id: await countryId('IL'), name: 'Israel' }] }]);
    expect(question.pin?.name).toBe('Nabatiyeh');
    expect(question.now.map(l => l.name).sort()).toEqual(['Golan', 'Nabatiyeh']);
    expect(question.choices.map(c => [c.country.name, c.pinned, c.leaves.map(l => [l.name, Math.round(l.metres / 10) * 10])])).toEqual([
      ['Israel', false, [['Golan', 80], ['HaZafon', 430]]],
      ['Lebanon', true, [['Nabatiyeh', 0]]],
    ]);
  });

  it('places Tel Dan answered Israel, in HaZafon, there alone, and asks no more', async () => {
    await answer(PLACE.telDan, { countryIds: [await countryId('IL')], regionIds: [await regionId('HaZafon')], reasonCode: 'been-there' });
    expect(await placedIn(PLACE.telDan)).toEqual(['HaZafon']);
    expect((await asked())[PLACE.telDan]).toBeUndefined();
    const logged = await pool.query(
      "SELECT reason_code, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'countries_answered'", [PLACE.telDan],
    );
    expect(logged.rows).toEqual([{
      reason_code: 'been-there',
      details: { countries: ['Israel'], regions: ['HaZafon'], was: ['Israel', 'Lebanon'], asked: true, note: null },
    }]);
  });

  it('keeps the pin\'s leaf where its country is chosen, out of the leaf its source reached', async () => {
    await answer(PLACE.telDan, { countryIds: [await countryId('LB')], reasonCode: 'official-map' });
    expect(await placedIn(PLACE.telDan)).toEqual(['Nabatiyeh']);
  });

  it('takes the Maiden Tower out of the sea into Azerbaijan', async () => {
    await answer(PLACE.maidenTower, { countryIds: [await countryId('AZ')], reasonCode: 'official-map' });
    expect(await placedIn(PLACE.maidenTower)).toEqual(['Absheron']);
  });

  it('takes the answer back from the history: placement reads the sources, and asks again', async () => {
    await answer(PLACE.telDan, { countryIds: [await countryId('IL')], regionIds: [await regionId('HaZafon')], reasonCode: 'been-there' });
    const act = (await pool.query<{ id: number }>(
      "SELECT id FROM experience_curation_log WHERE experience_id = $1 AND action = 'countries_answered'", [PLACE.telDan],
    )).rows[0].id;
    await takeBackBorderCountries({ params: { id: PLACE.telDan }, body: { answerLogId: act }, caller: admin() });
    expect(await placedIn(PLACE.telDan)).toEqual(['Golan', 'Nabatiyeh']);
    expect((await asked())[PLACE.telDan]?.reason).toBe('named');
    await expect(takeBackBorderCountries({ params: { id: PLACE.telDan }, body: { answerLogId: act }, caller: admin() }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses what the card did not offer, a place its outline places, and a curator whose scope does not reach the place', async () => {
    const israel = await countryId('IL');
    await expect(answer(PLACE.telDan, { countryIds: [await countryId('CH')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(answer(PLACE.telDan, { countryIds: [israel], regionIds: [await regionId('Nabatiyeh')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(answer(PLACE.telDan, { countryIds: [await countryId('LB')], regionIds: [await regionId('Golan')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(answer(PLACE.telDan, { countryIds: [israel], regionIds: [await regionId('Golan'), await regionId('HaZafon')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 400 });
    // Its outline places it: no curator sets its countries.
    await expect(answer(PLACE.danubeDelta, { countryIds: [await countryId('RO')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 409 });
    await expect(answer(PLACE.telDan, { countryIds: [israel], reasonCode: 'other' }, { id: curatorId, role: 'curator' } as Express.User))
      .rejects.toMatchObject({ statusCode: 403 });
    expect((await asked())[PLACE.telDan]?.reason).toBe('named');
    expect(await pool.query('SELECT 1 FROM curator_claims WHERE experience_id = $1', [PLACE.telDan])).toMatchObject({ rowCount: 0 });
  });
});

describe('the curate dialog\'s Countries field', () => {
  const read = (id: number, caller = admin()) => getPlaceCountries({ params: { id }, caller });

  it('offers Victoria Falls, never asked, Zambia by its pin and Zimbabwe 80 m off, both of which UNESCO names', async () => {
    const field = await read(PLACE.victoriaFalls);
    expect(field).toMatchObject({ worldViewId: view, ground: 'pin', disputed: false, stated: false, largest: null });
    expect(field.countries.map(c => c.name)).toEqual(['Zambia', 'Zimbabwe']);
    expect(field.choices.map(c => [c.country.name, c.pinned, c.leaves.map(l => l.name)])).toEqual([
      ['Zambia', true, ['Southern']],
      ['Zimbabwe', false, ['Matabeleland North']],
    ]);
    // 78 m to the real line; the fixture's box edge is a great circle 1.5° long, which bows 150 m south.
    expect(field.choices[1].leaves[0].metres).toBeGreaterThan(70);
    expect(field.choices[1].leaves[0].metres).toBeLessThan(300);
  });

  it('offers the Cyprus Museum Cyprus beside GADM\'s Northern Cyprus, on a line the points of view dispute', async () => {
    const field = await read(PLACE.cyprusMuseum);
    expect(field.disputed).toBe(true);
    expect(field.pin?.country?.name).toBe('Northern Cyprus');
    expect(field.choices.map(c => [c.country.name, c.pinned, c.leaves.map(l => l.name)])).toEqual([
      ['Cyprus', false, ['South Nicosia']],
      ['Northern Cyprus', true, ['North Nicosia']],
    ]);
  });

  it('reads the Danube Delta and the Kotwali Darwaza as placed by their outlines, and offers nothing to set', async () => {
    const field = await read(PLACE.danubeDelta);
    expect(field).toMatchObject({ ground: 'outline', choices: [], largest: { name: 'Tulcea', country: { name: 'Romania' } } });
    expect(field.countries.map(c => c.name)).toEqual(['Romania']);
    // A point drawn with its outline keeps its pin, and its outline still places it: Gauḍa's gate.
    const gate = await read(PLACE.kotwaliDarwaza);
    expect(gate).toMatchObject({ ground: 'outline', choices: [], largest: { name: 'Rajshahi', country: { name: 'Bangladesh' } } });
    expect(gate.countries.map(c => c.name)).toEqual(['Bangladesh', 'India']);
    await expect(answer(PLACE.kotwaliDarwaza, { countryIds: [await countryId('BD')], reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('sets a place never asked, says what it was in, and a take-back asks nothing', async () => {
    expect((await asked())[PLACE.cyprusMuseum]).toBeUndefined();
    // Wikidata names Cyprus, whose South Nicosia lies 222 m off: placement lists it in both.
    expect(await placedIn(PLACE.cyprusMuseum)).toEqual(['North Nicosia', 'South Nicosia']);
    await answer(PLACE.cyprusMuseum, { countryIds: [await countryId('CY')], reasonCode: 'official-map' });
    expect(await placedIn(PLACE.cyprusMuseum)).toEqual(['South Nicosia']);
    // Its pin still stands in North Nicosia, which the menu still offers as its pin's, with no region to pick.
    const set = await read(PLACE.cyprusMuseum);
    expect(set).toMatchObject({ stated: true, pin: { name: 'North Nicosia', country: { name: 'Northern Cyprus' } } });
    expect(set.countries.map(c => c.name)).toEqual(['Cyprus']);
    expect(set.choices.map(c => [c.country.name, c.pinned, c.leaves.map(l => [l.name, Math.round(l.metres)])])).toEqual([
      ['Cyprus', false, [['South Nicosia', 219]]],
      ['Northern Cyprus', true, [['North Nicosia', 0]]],
    ]);
    const act = (await pool.query<{ id: number; details: Record<string, unknown> }>(
      "SELECT id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'countries_answered'", [PLACE.cyprusMuseum],
    )).rows[0];
    expect(act.details).toEqual({ countries: ['Cyprus'], regions: [], was: ['Cyprus', 'Northern Cyprus'], asked: false, note: null });
    await takeBackBorderCountries({ params: { id: PLACE.cyprusMuseum }, body: { answerLogId: act.id }, caller: admin() });
    expect(await placedIn(PLACE.cyprusMuseum)).toEqual(['North Nicosia', 'South Nicosia']);
    expect((await asked())[PLACE.cyprusMuseum]).toBeUndefined();
    const back = await pool.query(
      "SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'countries_taken_back'", [PLACE.cyprusMuseum],
    );
    expect(back.rows).toEqual([{ details: { countries: ['Cyprus'], asked: false } }]);
  });

  it('closes the open question when the dialog answers a place the card asks', async () => {
    expect((await asked())[PLACE.telDan]?.reason).toBe('named');
    // Tel Dan's field offers what its card does.
    expect((await read(PLACE.telDan)).choices.map(c => c.country.name)).toEqual(['Israel', 'Lebanon']);
    await answer(PLACE.telDan, { countryIds: [await countryId('LB')], reasonCode: 'been-there' });
    expect((await asked())[PLACE.telDan]).toBeUndefined();
  });

  it('refuses a curator whose scope does not reach the place', async () => {
    await expect(read(PLACE.victoriaFalls, { id: curatorId, role: 'curator' } as Express.User)).rejects.toMatchObject({ statusCode: 403 });
    await expect(answer(PLACE.victoriaFalls, { countryIds: [await countryId('ZM')], reasonCode: 'other' }, { id: curatorId, role: 'curator' } as Express.User))
      .rejects.toMatchObject({ statusCode: 403 });
  });
});
