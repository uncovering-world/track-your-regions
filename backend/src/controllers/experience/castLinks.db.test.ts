import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeCasts, type CastWrite } from '../../db/castWriter.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { moveCastVisits } from '../../db/visitWriter.js';
import { upsertExperienceRecord } from '../../services/sync/experienceUpsert.js';
import { castMuseumsJsonSql, otherCastsJsonSql } from './castLinks.js';

/**
 * The work's card and the museum's work name each other's casts (ADR-0355),
 * against PostgreSQL: *The Burghers of Calais*, whose casts in Calais and at
 * Stanford have pins, with one more at a museum the catalogue holds. Ids and
 * items are the fixture's own, deleted before and after.
 */

const ITEM = 'Q99390001';
const MUSEUM = 99391;
const OTHER_MUSEUM = 99392;
const TRAVELLER = '00000000-0000-4000-8000-000000099391';
const VENUES = [MUSEUM, OTHER_MUSEUM];
const CALAIS: CastWrite = { key: 'Q99390002$1', name: 'Calais', lon: 1.8536, lat: 50.9513 };
const STANFORD: CastWrite = { key: 'Q99390003$1', name: 'Stanford University', lon: -122.1702, lat: 37.4329 };

let work = 0;
let treasure = 0;
let artSource = 0;

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE external_id = ANY($2::text[]))`,
    [VENUES, [CALAIS.key, STANFORD.key, ITEM]],
  );
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [ITEM]);
}

async function museum(id: number, name: string): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(2.3158, 48.8553), 4326))', [id, name],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, 'Q' || $1::int, 'auto', NOW(), ST_SetSRID(ST_MakePoint(2.3158, 48.8553), 4326)
       FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Art Museums' ORDER BY s.id LIMIT 1`,
    [id],
  );
}

const museums = async (place: number) =>
  (await pool.query<{ held: { name: string }[] }>(`SELECT ${castMuseumsJsonSql('$1::int')} AS held`, [place])).rows[0].held.map(v => v.name);
const others = async (venue: number) =>
  (await pool.query<{ casts: { work: { id: number }; stands_at: string[] } | null }>(`SELECT ${otherCastsJsonSql('$1::int', '$2::int')} AS casts`, [treasure, venue])).rows[0].casts;

beforeEach(async () => {
  await clear();
  const { rows } = await pool.query<{ id: number }>("SELECT s.id FROM experience_sources s JOIN experience_kinds k ON k.id = s.kind_id WHERE k.name = 'Public art' ORDER BY s.id LIMIT 1");
  const sourceId = rows[0].id;
  artSource = sourceId;
  work = (await upsertExperienceRecord({
    sourceId, externalId: ITEM, name: 'The Burghers of Calais (fixture)', nameLocal: {}, subtitle: null, description: null,
    type: null, tags: [], lon: CALAIS.lon, lat: CALAIS.lat, imageUrl: null, metadata: {},
  })).experienceId;
  // Passed, as a reader finds it.
  await pool.query(`UPDATE ${MEMBERSHIPS} SET curation_state = 'verified', published_at = NOW() WHERE external_id = $1`, [ITEM]);
  await writeCasts(work, [CALAIS, STANFORD], { sourceId, syncLogId: null });
  await museum(MUSEUM, 'Fixture Rodin museum');
  treasure = (await pool.query<{ id: number }>(
    "INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, 'The Burghers of Calais', 'sculpture', 'auto') RETURNING id", [ITEM],
  )).rows[0].id;
  await pool.query("INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto')", [MUSEUM, treasure]);
});


afterAll(async () => {
  await clear();
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
  await pool.end();
});

describe('a work cast more than once, from both ends', () => {
  it('names the museum on the work, and the other casts on the museum\'s work', async () => {
    expect(await museums(work)).toEqual(['Fixture Rodin museum']);
    expect(await others(MUSEUM)).toMatchObject({ work: { id: work }, stands_at: ['Calais', 'Stanford University'] });
  });

  it('names a second museum\'s cast after those with a pin', async () => {
    await museum(OTHER_MUSEUM, 'Another fixture museum');
    await pool.query("INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto')", [OTHER_MUSEUM, treasure]);
    expect(await museums(work)).toEqual(['Another fixture museum', 'Fixture Rodin museum']);
    expect((await others(MUSEUM))?.stands_at).toEqual(['Calais', 'Stanford University', 'Another fixture museum']);
  });

  it('names no museum whose cast nobody has passed', async () => {
    await pool.query("UPDATE experience_treasures SET curation_state = 'pending' WHERE experience_id = $1", [MUSEUM]);
    expect(await museums(work)).toEqual([]);
  });

  it('sends no reader to a work its kind has turned down', async () => {
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE external_id = $1`, [ITEM]);
    expect(await others(MUSEUM)).toBeNull();
  });

  it('says nothing of a work that stands in one place', async () => {
    await pool.query(`DELETE FROM experiences WHERE id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE external_id = ANY($1::text[]))`, [[CALAIS.key, STANFORD.key]]);
    expect(await museums(work)).toEqual([]);
    expect(await others(MUSEUM)).toBeNull();
  });
});

describe('a cast whose museum joined (ADR-0355 decision 4)', () => {
  let user = 0;
  let cast = 0;

  beforeEach(async () => {
    await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
    user = (await pool.query<{ id: number }>("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Fixture traveller', 'user') RETURNING id", [TRAVELLER])).rows[0].id;
    cast = (await pool.query<{ id: number }>(`SELECT experience_id AS id FROM ${MEMBERSHIPS} WHERE external_id = $1`, [STANFORD.key])).rows[0].id;
    const visit = (await pool.query<{ id: number }>("INSERT INTO user_visits (user_id, experience_id, marked_at, notes) VALUES ($1, $2, '2024-05-01', 'in the rain') RETURNING id", [user, cast])).rows[0].id;
    await pool.query('INSERT INTO user_visit_trips (visit_id, year, first_day, last_day) VALUES ($1, 2024, date_first(2024, NULL, NULL, NULL), date_last(2024, NULL, NULL, NULL))', [visit]);
  });

  const visits = async () => (await pool.query(
    `SELECT v.experience_id AS place, v.treasure_id AS work, v.notes, (SELECT count(*)::int FROM user_visit_trips t WHERE t.visit_id = v.id) AS trips
       FROM user_visits v WHERE v.user_id = $1`, [user],
  )).rows;
  const giveUpItsPin = () => writeCasts(work, [CALAIS], { sourceId: artSource, syncLogId: null });

  it('leaves a visit on a cast a reader is still shown', async () => {
    expect(await moveCastVisits(ITEM, [STANFORD.key])).toBe(0);
    expect(await visits()).toMatchObject([{ place: cast, work: null }]);
  });

  it('moves the visit with its note and trip to the museum\'s work, once', async () => {
    await giveUpItsPin();
    expect(await moveCastVisits(ITEM, [STANFORD.key])).toBe(1);
    expect(await visits()).toEqual([{ place: null, work: treasure, notes: 'in the rain', trips: 1 }]);
    expect(await moveCastVisits(ITEM, [STANFORD.key])).toBe(0);
  });

  it('joins it to the visit of a traveller who had seen the work at a museum', async () => {
    await pool.query("INSERT INTO user_visits (user_id, treasure_id, marked_at) VALUES ($1, $2, '2025-01-01')", [user, treasure]);
    await giveUpItsPin();
    await moveCastVisits(ITEM, [STANFORD.key]);
    expect(await visits()).toEqual([{ place: null, work: treasure, notes: 'in the rain', trips: 1 }]);
  });

  it('waits while no museum a reader is shown holds the work', async () => {
    await giveUpItsPin();
    await pool.query('UPDATE experience_treasures SET missing_since = NOW() WHERE treasure_id = $1', [treasure]);
    expect(await moveCastVisits(ITEM, [STANFORD.key])).toBe(0);
  });
});
