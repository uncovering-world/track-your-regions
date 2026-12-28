import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { writeUnplacedWorks, type UnplacedWork } from './unplacedWorkWriter.js';
import { fetchStandingAlone } from '../services/sync/museum/unplacedWorks.js';
import type { SparqlFn } from '../services/sync/wikidataQueries.js';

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

async function clear(): Promise<void> {
  await pool.query("DELETE FROM unplaced_works WHERE item LIKE 'Q9397000%'");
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
