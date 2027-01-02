import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { copySourcePeriods, heldPeriodsOf, recordListOf, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { getDatedFacts } from './datedFactsController.js';
import { writeLifetime, type LifetimeView } from '../../services/sync/lifetimeWrites.js';
import { databaseArticleYears } from '../../services/sync/articleYears/readingStore.js';

/**
 * The year a place's article says it was finished (#3477, ADR-0362), written
 * through the gate against PostgreSQL: with its article on the place and on
 * the record, for every kind that follows the place, and kept while nobody can
 * read the article. The Blue Mosque in Istanbul, a place of worship and, in the
 * fixture, a tower, 1609 by its item and 1617 by its article. Ids
 * and the item are the fixture's own.
 */

const MOSQUE = 935640;
const OTHER = 935641;
const PLACES = [MOSQUE, OTHER];
const ITEM = 'Q935640001';
const UUID = '00000000-0000-4000-8000-000000935640';
const WORSHIP = 'Places of worship';
const TOWERS = 'Towers';
const ARTICLE = { url: 'https://en.wikipedia.org/wiki/Blue_Mosque,_Istanbul', revision: 1330000001 };
const STATEMENT = `${ITEM}$86777F83-2A4F-46AB-A85C-93356FF62E61`;

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate =>
  ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: STATEMENT, ...rest });
const open = (from: SourcedDate): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const read = (revision = ARTICLE.revision) => open(on(1617, { property: null, statement: null, article: { ...ARTICLE, revision } }));
const BEGUN = open(on(1609));
const view = (period: SourcedPeriod, rest: Partial<LifetimeView> = {}): LifetimeView => ({ built: true, place: { stood: [period] }, ...rest });

const sourceOf = async (name: string) =>
  (await pool.query<{ id: number; kind_id: number }>('SELECT id, kind_id FROM experience_sources WHERE name = $1', [name])).rows[0];
const recordOf = async (source: string) => (await pool.query<{ id: number; kindId: number }>(
  'SELECT r.id, r.kind_id AS "kindId" FROM source_records r JOIN experience_sources s ON s.id = r.source_id WHERE r.experience_id = $1 AND s.name = $2',
  [MOSQUE, source],
)).rows[0];

/** A run of one source reads the place's item, gated, on a place readers see. */
async function runReads(source: string, reading: LifetimeView) {
  const [record, { id }] = [await recordOf(source), await sourceOf(source)];
  return inTransaction(async (client) => {
    const locked = await lockExperience(client, MOSQUE);
    return writeLifetime(client, locked!.lock, record, reading, { sourceId: id, gated: true, held: true });
  });
}

/** Every start the place holds, its own and its kinds'. */
const starts = async (id = MOSQUE) => (await pool.query(
  `SELECT kind_id AS kind, from_year AS year, from_article AS url, from_revision::float8 AS revision, from_statement AS statement, from_property AS property
     FROM place_periods WHERE experience_id = $1 AND says = 'stood' ORDER BY kind_id NULLS FIRST, ordinal`, [id])).rows;
const FINISHED = { kind: null, year: 1617, ...ARTICLE, statement: null, property: null };
const STARTED = { kind: null, year: 1609, url: null, revision: null, statement: STATEMENT, property: 'P571' };
const recordStart = async () => (await recordListOf(pool, { recordId: (await recordOf(WORSHIP)).id, ofMembership: false, says: 'stood' }))[0];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [UUID]);
  await pool.query('DELETE FROM workbench.article_year_readings WHERE item = $1', [ITEM]);
}

beforeEach(async () => {
  await clear();
  for (const id of PLACES) {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Blue Mosque', ST_Point(28.9768, 41.0054, 4326))", [id]);
  }
  for (const name of [WORSHIP, TOWERS]) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, kind_id, id, $2, 'auto', NOW() FROM experience_sources WHERE name = $3`, [MOSQUE, ITEM, name],
    );
    await runReads(name, view(BEGUN));
  }
  expect(await starts()).toEqual([STARTED]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a start an article moves', () => {
  it('is written unasked on a gated source\'s place, with its article on the place and on the record', async () => {
    const decision = await runReads(WORSHIP, view(read()));
    expect(decision.changes).toMatchObject([{ field: 'stood', passedTheGate: 'article-date' }]);
    expect(decision.asked).toEqual([]);
    expect(await starts()).toEqual([FINISHED]);
    expect(await recordStart()).toEqual(read());
  });

  it('is every kind\'s that follows the place, whichever run read it, and no later run of another moves it', async () => {
    await runReads(WORSHIP, view(read()));
    const second = await runReads(TOWERS, view(read()));
    expect(second.changes).toEqual([]);
    expect(await starts()).toEqual([FINISHED]);
    await runReads(TOWERS, view(BEGUN));
    expect(await starts()).toEqual([STARTED]);
  });

  it('stays while the article cannot be read, and goes back once it no longer says so', async () => {
    await runReads(WORSHIP, view(read()));
    const silent = await runReads(WORSHIP, view(BEGUN, { articleUnread: true }));
    expect(silent.changes).toEqual([]);
    expect(await starts()).toEqual([FINISHED]);
    expect(await recordStart()).toEqual(read());
    await runReads(WORSHIP, view(BEGUN));
    expect(await starts()).toEqual([STARTED]);
  });

  it('leaves a curator\'s start', async () => {
    const curator = (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id", [UUID])).rows[0].id;
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, MOSQUE);
      await writePlacePeriods(client, locked!.lock, 'stood', [open(on(1616, { property: null, statement: null }))], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
    });
    const decision = await runReads(WORSHIP, view(read()));
    expect(decision.asked).toEqual([]);
    expect((await starts()).filter(({ kind }) => kind === null)).toMatchObject([{ year: 1616, url: null }]);
  });

  it('takes a later revision of the article on the record, and answers no question by it', async () => {
    await runReads(WORSHIP, view(read()));
    const { id } = await recordOf(WORSHIP);
    await pool.query(
      `INSERT INTO record_period_questions (record_id, of_membership, says, asked_at, refused_at) VALUES ($1, false, 'stood', NOW(), NOW())
       ON CONFLICT (record_id, of_membership, says) DO UPDATE SET refused_at = NOW()`, [id]);
    await runReads(WORSHIP, view(read(1330000002)));
    expect((await recordStart()).from?.article?.revision).toBe(1330000002);
    const { rows } = await pool.query("SELECT refused_at FROM record_period_questions WHERE record_id = $1 AND says = 'stood'", [id]);
    expect(rows).toMatchObject([{ refused_at: expect.any(Date) }]);
  });

  it('keeps its article where the periods are copied to another place, and on the curator\'s screen', async () => {
    await runReads(WORSHIP, view(read()));
    const { id: source } = await sourceOf(WORSHIP);
    await inTransaction(async (client) => {
      const [from, to] = [await lockExperience(client, MOSQUE), await lockExperience(client, OTHER)];
      await copySourcePeriods(client, from!.lock, to!.lock, source);
    });
    expect(await starts(OTHER)).toEqual([FINISHED]);
    expect((await heldPeriodsOf(pool, OTHER)).stood?.periods).toEqual([read()]);
    const { facts } = await getDatedFacts({ params: { id: MOSQUE }, caller: { id: 1, role: 'admin' } as Express.User });
    expect(facts.find(({ fact }) => fact === 'stood')?.periods[0].from).toMatchObject({ year: 1617, article: ARTICLE });
  });

  it('is refused by the schema beside a statement, or with no revision', async () => {
    const set = (sql: string) => pool.query(`UPDATE place_periods SET updated_at = NOW(), ${sql} WHERE experience_id = $1`, [MOSQUE]);
    await expect(set(`from_article = '${ARTICLE.url}', from_revision = 5`)).rejects.toThrow('place_periods_from_article_read');
    await expect(set(`from_statement = NULL, from_article = '${ARTICLE.url}'`)).rejects.toThrow('place_periods_from_article_read');
    await expect(set("from_statement = NULL, from_article = 'javascript:alert(1)', from_revision = 5")).rejects.toThrow('place_periods_from_article_read');
  });
});

describe('the answers kept', () => {
  const asked = { item: ITEM, key: 'a'.repeat(64), question: 1, model: 'jev-1', title: 'Blue Mosque', revision: 7, inputTokens: 900 };

  it('are found again by what was asked, the newest of them, and a refused one is asked again', async () => {
    await databaseArticleYears.keep({ ...asked, answer: { answer: 'y1609', sure: 0.5 } });
    await databaseArticleYears.keep({ ...asked, answer: { answer: 'y1617', sure: 0.97 }, revision: 8 });
    await databaseArticleYears.keep({ ...asked, key: 'b'.repeat(64), answer: null });
    expect(await databaseArticleYears.kept([ITEM], 1, 'jev-1')).toEqual(new Map([[asked.key, { answer: 'y1617', sure: 0.97, revision: 8 }]]));
    expect((await databaseArticleYears.kept([ITEM], 2, 'jev-1')).size).toBe(0);
    expect((await databaseArticleYears.kept([ITEM], 1, 'jev-2')).size).toBe(0);
  });
});
