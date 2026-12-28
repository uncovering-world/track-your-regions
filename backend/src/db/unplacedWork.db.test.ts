import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { writeUnplacedWorks, type UnplacedWork } from './unplacedWorkWriter.js';
import { fetchStandingAlone } from '../services/sync/museum/unplacedWorks.js';
import type { SparqlFn } from '../services/sync/wikidataQueries.js';
import { unplacedWorksKeysSql } from '../controllers/experience/unplacedWorkPredicates.js';
import { queryUnplacedWorks } from '../controllers/experience/unplacedWorks.js';
import { UnplacedWorkCard } from '../api/responses/unplacedWork.js';

/** The famous works a run places nowhere (`28-unplaced-works.sql`, #1751), against PostgreSQL. The items and both sources are the fixture's own: a write takes back every row of its source. */

const KELLS: UnplacedWork = {
  item: 'Q939700001', name: 'Book of Kells', type: 'illuminated manuscript', makers: [], sitelinks: 53,
  imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/KellsFol032vChristEnthroned.jpg',
  imageCredit: { author: null, license: 'Public domain', licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:KellsFol032vChristEnthroned.jpg' },
  statedAt: ['Library of Trinity College Dublin'],
};
const POLLOCK: UnplacedWork = {
  item: 'Q939700002', name: 'No. 5, 1948', type: 'painting', makers: ['Jackson Pollock'], imageUrl: null, imageCredit: null, sitelinks: 22, statedAt: [],
};
const SOURCES = ['Unplaced works test, museums', 'Unplaced works test, other'];
let MUSEUMS = 0;
let OTHER = 0;

const LIBRARY = 939710;

async function clear(): Promise<void> {
  await pool.query("DELETE FROM unplaced_works WHERE item LIKE 'Q9397000%'");
  await pool.query("DELETE FROM treasures WHERE external_id LIKE 'Q9397000%'");
  await pool.query('DELETE FROM experiences WHERE id = $1', [LIBRARY]);
  await pool.query("DELETE FROM wikidata_claims WHERE subject LIKE 'Q9397000%'");
  await pool.query("DELETE FROM wikidata_entities WHERE id LIKE 'Q9397000%'");
}
const clearSources = () => pool.query('DELETE FROM experience_sources WHERE name = ANY($1)', [SOURCES]);
const source = async (name: string) => (await pool.query<{ id: number }>(
  `INSERT INTO experience_sources (name, kind_id, id_scheme)
   SELECT $1, kind_id, 'wikidata' FROM experience_sources WHERE name = 'Art Museums' RETURNING id`, [name])).rows[0].id;
const rows = async () => (await pool.query(
  "SELECT item, source_id, name, makers, sitelinks_count, stated_at, image_credit, asked_at FROM unplaced_works WHERE item LIKE 'Q9397000%' ORDER BY item")).rows;

beforeAll(async () => {
  await clear();
  await clearSources();
  [MUSEUMS, OTHER] = [await source(SOURCES[0]), await source(SOURCES[1])];
});
beforeEach(clear);
afterAll(async () => {
  await clear();
  await clearSources();
  await pool.end();
});

describe('writeUnplacedWorks', () => {
  it('asks a work once, reads it again with its date kept, and takes back what the run no longer reads', async () => {
    expect(await writeUnplacedWorks(pool, MUSEUMS, null, [KELLS, POLLOCK])).toEqual({ asked: 2, withdrawn: 0 });
    const [first] = await rows();
    expect(first).toMatchObject({ name: 'Book of Kells', stated_at: ['Library of Trinity College Dublin'], sitelinks_count: 53, image_credit: KELLS.imageCredit });

    expect(await writeUnplacedWorks(pool, MUSEUMS, null, [{ ...KELLS, sitelinks: 54 }])).toEqual({ asked: 0, withdrawn: 1 });
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ item: KELLS.item, sitelinks_count: 54, asked_at: first.asked_at });
  });

  it('takes back, on our copy of Wikidata, only a work whose item the copy holds', async () => {
    await writeUnplacedWorks(pool, MUSEUMS, null, [KELLS, POLLOCK]);
    await pool.query("INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 22, '{}')", [POLLOCK.item]);
    expect(await writeUnplacedWorks(pool, MUSEUMS, null, [], true)).toEqual({ asked: 0, withdrawn: 1 });
    expect(await rows()).toMatchObject([{ item: KELLS.item }]);
  });

  it('leaves the questions of another source alone', async () => {
    await writeUnplacedWorks(pool, OTHER, null, [KELLS]);
    expect(await writeUnplacedWorks(pool, MUSEUMS, null, [{ ...KELLS, name: 'Another reading' }])).toEqual({ asked: 0, withdrawn: 0 });
    expect(await rows()).toMatchObject([{ source_id: OTHER, name: 'Book of Kells' }]);
  });
});

describe('fetchStandingAlone on our copy of Wikidata', () => {
  const claim = (item: string, property: string, rank: number, valueItem: string | null, value: object | null) => pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
     VALUES ($1, $2::text, $1 || '$' || $2::text || $3::int, $3, $4, $5)`,
    [item, property, rank, valueItem, value && JSON.stringify(value)]);

  it('reads what the live door reads: a real coordinate, and the preferred class alone', async () => {
    const [placed, noValue, person, statue] = [1, 2, 3, 4].map(n => `Q93970000${n}`);
    await claim(placed, 'P625', 0, null, { latitude: 52.1, longitude: 4.3 });
    await claim(noValue, 'P625', 0, null, { novalue: true });
    await claim(person, 'P31', 0, 'Q5', null);
    await claim(statue, 'P31', 1, 'Q179700', null);
    await claim(statue, 'P31', 0, 'Q5', null);
    const door = Object.assign(async () => [], { reader: 'subset' }) as unknown as SparqlFn;
    expect([...await fetchStandingAlone(door, [placed, noValue, person, statue])].sort()).toEqual([placed, person]);
  });
});

describe('which works are asked about', () => {
  const asked = async () => (await pool.query<{ id: number; name: string }>(
    `SELECT k.id, k.name FROM (${unplacedWorksKeysSql(1, true)}) k(kind, rank, id, name, source_ids, run_id, asked_at, subs)
      WHERE k.name = ANY($1) ORDER BY k.id`, [[KELLS.name, POLLOCK.name]])).rows;
  const library = (item: string | null) => pool.query(
    `WITH place AS (INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Library', ST_SetSRID(ST_MakePoint(-6.2567, 53.3439), 4326)) RETURNING id)
     INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
     SELECT place.id, s.kind_id, s.id, COALESCE($2, 'Q939700009'), 'auto' FROM place, experience_sources s WHERE s.name = 'Public art'`,
    [LIBRARY, item]);

  beforeEach(() => writeUnplacedWorks(pool, MUSEUMS, null, [KELLS, POLLOCK]));

  it('lists the best known first, under a number no place has', async () => {
    const rows = await asked();
    expect(rows.map(row => row.name)).toEqual([KELLS.name, POLLOCK.name]);
    expect(rows.every(row => row.id < 0)).toBe(true);
  });

  it('asks nothing about a work another run links to a place, or one that is a place itself', async () => {
    await library(POLLOCK.item);
    expect((await asked()).map(row => row.name)).toEqual([KELLS.name]);
    await pool.query(
      `WITH work AS (INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, $2, 'manuscript') RETURNING id)
       INSERT INTO experience_treasures (experience_id, treasure_id) SELECT $3, id FROM work`, [KELLS.item, KELLS.name, LIBRARY]);
    expect(await asked()).toEqual([]);

    // A link a run withdrew, or a curator refused, shows the work nowhere: it is asked about again.
    const mark = (set: string) => pool.query(`UPDATE experience_treasures SET ${set} WHERE experience_id = $1`, [LIBRARY]);
    await mark('missing_since = NOW()');
    expect((await asked()).map(row => row.name)).toEqual([KELLS.name]);
    await mark('missing_since = NULL');
    expect(await asked()).toEqual([]);
    await mark("refused_at = NOW(), curation_state = 'pending'");
    expect((await asked()).map(row => row.name)).toEqual([KELLS.name]);
  });

  it('asks an answered work no more, and a run that stops reading it leaves the answer', async () => {
    await pool.query("UPDATE unplaced_works SET answer = 'nowhere', answered_at = NOW() WHERE item = $1", [POLLOCK.item]);
    expect((await asked()).map(row => row.name)).toEqual([KELLS.name]);
    expect(await writeUnplacedWorks(pool, MUSEUMS, null, [])).toEqual({ asked: 0, withdrawn: 1 });
    expect((await rows()).map(row => row.item)).toEqual([POLLOCK.item]);
  });

  it('reads the card by the number the queue lists, and none for a work answered meanwhile', async () => {
    const [kells, pollock] = await asked();
    const cards = await queryUnplacedWorks([kells.id, pollock.id]);
    expect(cards.map(card => UnplacedWorkCard.parse(card))).toMatchObject([
      { id: kells.id, item: KELLS.item, wikipedias: 53, statedAt: KELLS.statedAt, imageUrl: KELLS.imageUrl, imageCredit: KELLS.imageCredit },
      { id: pollock.id, makers: ['Jackson Pollock'], imageUrl: null, imageCredit: null },
    ]);
    await pool.query("UPDATE unplaced_works SET answer = 'nowhere', answered_at = NOW() WHERE item = $1", [POLLOCK.item]);
    expect((await queryUnplacedWorks([kells.id, pollock.id])).map(card => card.name)).toEqual([KELLS.name]);
  });
});
