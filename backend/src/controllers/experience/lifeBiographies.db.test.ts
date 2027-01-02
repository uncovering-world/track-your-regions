import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { readFamousPeople } from '../../services/famousPeople/people.js';
import { askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceAsked } from '../../services/jev/jevClient.js';
import { upsertExperienceRecord } from '../../services/sync/experienceUpsert.js';
import { candidateHomes, heldHomes } from '../../services/sync/lifeHomes/pool.js';
import { syncLifeHomes } from '../../services/sync/lifeHomes/service.js';
import { getSyncStatus } from '../../services/sync/syncOrchestrator.js';
import { biographiesAre, clearBiographies } from '../../testSupport/biographyCopy.js';
import { clearCommonsCopy, commonsCopyOf } from '../../testSupport/commonsCopy.js';
import { articlesOf, clearArticles, clearSubset, FINCA, HEMINGWAY, HOUSES, subsetOf, type House } from '../../testSupport/houseCopies.js';
import { joinMarkers } from './lifeHouseJoin.js';

/**
 * Whole runs of Famous people's houses that read biographies too (ADR-0336),
 * against PostgreSQL: Picasso at the Bateau-Lavoir, which no source holds, and
 * Coco Chanel at the Ritz, whose own article tells of Hemingway alone. Jev
 * answers by a word of the text; `lifeHomes.db.test.ts` has the runs without a copy of them.
 */

const MONUMENTS_SOURCE_ID = 6;
const [PICASSO, CHANEL] = ['Q5593', 'Q45661'];
const [BATEAU, RITZ] = ['Q990033701', 'Q990033702'];
const PLACES: House[] = [
  { item: RITZ, label: 'Hôtel Ritz Paris', words: 'hotel in Paris', lat: 48.868, lon: 2.3286, titles: { enwiki: 'Hôtel Ritz Paris', frwiki: 'Hôtel Ritz (Paris)', dewiki: 'Hôtel Ritz' }, opening: 'The hotel where Ernest Hemingway lived.' },
  { item: BATEAU, label: 'Le Bateau-Lavoir', words: 'building in Paris', lat: 48.886, lon: 2.3379, titles: { enwiki: 'Le Bateau-Lavoir', frwiki: 'Bateau-Lavoir' }, opening: '' },
];
const HELD = [...HOUSES, PLACES[0]];
const BIOGRAPHIES = [
  { person: PICASSO, wikitext: 'He worked at [[Le Bateau-Lavoir]] from 1904.' },
  { person: CHANEL, wikitext: 'She visited [[Finca Vigía]] once.\nShe lived at the [[Hôtel Ritz Paris|Ritz]] and died there.' },
];
const runs: number[] = [];

vi.mock('../../services/jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../../services/sync/commonsCredits.js', () => ({ creditsForRun: vi.fn(async () => new Map()) }));
vi.mock('../../services/sync/lifeHomes/statements.js', () => ({ buildingsOfLives: vi.fn(async () => new Map()), namesOfPeople: vi.fn(async () => new Map()) }));

/** By a whole word of the text: a life where somebody lived or worked, and a yes to each act it names. */
async function byWord(state: Record<string, unknown>, questions: Record<string, JevChoiceAsked>) {
  const text = String(state.passage ?? state.text);
  const life = /\b(lived|worked)\b/.test(text);
  const fixed: Record<string, string> = { same: 'yes', tie: life ? 'life' : 'visit', whom: 'them', from: 'none', until: 'none', knownFor: 'deeds', comesFor: 'person' };
  // Of a house's article the question is whether they lived there, a person a key; else an act a key.
  const says = (key: string) => (state.people ? life : text.split(/\W+/).includes(key));
  const choiceOf = (key: string): string => fixed[key] ?? (says(key) ? 'yes' : 'no');
  return {
    answers: Object.fromEntries(Object.keys(questions).map(key => [key, { choice: choiceOf(key), confidence: 0.9, probabilities: { [choiceOf(key)]: 0.9 } }])),
    model: JEV_MODEL, inputTokens: 2000,
  };
}
const askedOfBiographies = () => vi.mocked(askJevChoices).mock.calls.filter(([state]) => 'passage' in state).length;

async function runHomes(options = {}): Promise<string> {
  await syncLifeHomes(null, options, joinMarkers);
  const logId = getSyncStatus(LIFE_HOMES_SOURCE_ID)!.logId!;
  runs.push(logId);
  const { rows: [log] } = await pool.query<{ status: string; line: string }>('SELECT status, status_message AS line FROM experience_sync_logs WHERE id = $1', [logId]);
  expect(log.status).toBe('success');
  return log.line;
}

/** Who is told of at a place of the kind, where it was read and what they did; undefined where the source does not offer it. */
async function livesAt(item: string): Promise<string[] | undefined> {
  const { rows } = await pool.query<{ life: string }>(
    `SELECT s.item || ' ' || s.read_from || ' ' || array_to_string(s.acts, ',') AS life
       FROM source_records m JOIN experience_subjects s ON s.experience_id = m.experience_id AND s.line = 'commemorates'
      WHERE m.source_id = $1 AND m.external_id = $2 AND m.admission = 'admitted' ORDER BY s.item`, [LIFE_HOMES_SOURCE_ID, item],
  );
  return rows.length === 0 ? undefined : rows.map(({ life }) => life);
}

async function clearPlaces(): Promise<void> {
  const { rows } = await pool.query<{ id: number }>('SELECT DISTINCT experience_id AS id FROM source_records WHERE source_id = ANY($1::int[]) OR external_id = $2', [[LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID], BATEAU]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [rows.map(({ id }) => id)]);
  await clearArticles();
  await clearBiographies();
  await pool.query('DELETE FROM person_portraits');
  await pool.query('TRUNCATE life_home_readings, life_home_act_readings, life_captivity_readings');
}

beforeAll(async () => { await commonsCopyOf({ 'place/0': [0, 0] }, []); });

beforeEach(async () => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockReset().mockImplementation(byWord);
  await clearPlaces();
  await subsetOf([...HOUSES, ...PLACES]);
  // No build looked for the article about the Bateau-Lavoir, which nothing but a biography leads to.
  await articlesOf(HELD);
  await biographiesAre(BIOGRAPHIES);
});

afterAll(async () => {
  await clearPlaces();
  await clearSubset();
  await clearCommonsCopy();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [runs]);
  await pool.end();
});

describe('the places the biographies tell of (ADR-0336)', () => {
  it('gives Picasso the Bateau-Lavoir and Chanel the Ritz beside Hemingway, and not the house she visited once', async () => {
    expect(await runHomes()).toContain('. Places the biographies of famous people name: 3, 2 of them part of the life, for less than $0.01.');
    expect(await livesAt(BATEAU)).toEqual([`${PICASSO} biography worked`]);
    expect(await livesAt(RITZ)).toEqual([`${HEMINGWAY} article lived`, `${CHANEL} biography lived,died`]);
    expect(await livesAt(FINCA)).toEqual([`${HEMINGWAY} article lived`]);
    const { rows } = await pool.query('SELECT person, item, life, acts, input_tokens FROM life_biography_readings ORDER BY item');
    expect(rows).toEqual([
      { person: CHANEL, item: FINCA, life: false, acts: [], input_tokens: 2000 },
      { person: PICASSO, item: BATEAU, life: true, acts: ['worked'], input_tokens: 2000 },
      { person: CHANEL, item: RITZ, life: true, acts: ['lived', 'died'], input_tokens: 2000 },
    ].sort((a, b) => (a.item < b.item ? -1 : 1)));
  });

  it('asks nothing it has asked and changes nothing the second time, and asks again of a text that changed', async () => {
    await runHomes();
    expect(askedOfBiographies()).toBe(3);
    expect(await runHomes()).toMatch(/0 created, 0 updated, \d+ unchanged.*2 of them part of the life\..*Jev was asked nothing/);
    await biographiesAre([BIOGRAPHIES[1], { person: PICASSO, wikitext: 'He saw [[Le Bateau-Lavoir]] in 1904.' }]);
    await runHomes();
    expect(askedOfBiographies()).toBe(4);
    expect(await livesAt(BATEAU)).toBeUndefined();
  });

  it('unites what the house\'s article and the biography say of one person, whose house it stays by the article', async () => {
    await biographiesAre([{ person: HEMINGWAY, wikitext: 'He worked at the [[Hôtel Ritz Paris|Ritz]].' }]);
    await runHomes();
    expect(await livesAt(RITZ)).toEqual([`${HEMINGWAY} article lived,worked`]);
    // Nothing says that he did not work there, where the copy of the biographies is gone.
    await pool.query('TRUNCATE person_articles, person_article_builds');
    await runHomes();
    expect(await livesAt(RITZ)).toEqual([`${HEMINGWAY} article lived,worked`]);
    // A newer reading that says no stands over the older yes.
    await pool.query(
      `INSERT INTO life_biography_readings (person, item, place, text_sha256, question, model, life, acts, answers, input_tokens, asked_at)
       SELECT person, item, place, repeat('0', 64), question, model, false, '{}', answers, input_tokens, asked_at + interval '1 day'
         FROM life_biography_readings WHERE person = $1 AND item = $2`, [HEMINGWAY, RITZ],
    );
    await runHomes();
    expect(await livesAt(RITZ)).toEqual([`${HEMINGWAY} article lived`]);
  });

  it('says of a prisoner that they were held, and not that they lived or worked there, once it is read and only at a prison (#3910)', async () => {
    const typeOf = async () => (await pool.query<{ type: string }>(
      'SELECT type FROM source_records WHERE source_id = $1 AND external_id = $2', [LIFE_HOMES_SOURCE_ID, BATEAU])).rows[0].type;
    await biographiesAre([{ person: PICASSO, wikitext: 'He lived and worked, held by guards, at [[Le Bateau-Lavoir]].' }]);
    await runHomes();
    expect(await livesAt(BATEAU)).toEqual([`${PICASSO} biography lived,worked`]);

    await pool.query(
      `WITH prison AS (INSERT INTO wikidata_class_closure (class, ancestor) VALUES ('Q40357', 'Q40357'))
       INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item) VALUES ($1, 'P31', $1 || '$3', 0, 'Q40357')`, [BATEAU]);
    vi.mocked(askJevChoices).mockImplementation(async (state, questions) => {
      if ('held' in questions) throw new Error('Jev is down');
      return byWord(state, questions);
    });
    expect(await runHomes()).toMatch(/What the people did at the houses left unread, as [^:]+: 1, which the next run reads/);
    expect(await livesAt(BATEAU)).toEqual([`${PICASSO} biography lived,worked`]);

    vi.mocked(askJevChoices).mockImplementation(byWord);
    await runHomes();
    expect([await livesAt(BATEAU), await typeOf()]).toEqual([[`${PICASSO} biography held`], 'place-of-imprisonment']);
    const asked = vi.mocked(askJevChoices).mock.calls.length;
    expect(await runHomes()).toContain('Jev was asked nothing');
    expect(vi.mocked(askJevChoices).mock.calls).toHaveLength(asked);
    expect((await pool.query('SELECT person, captive, free FROM life_captivity_readings')).rows).toEqual([{ person: PICASSO, captive: true, free: false }]);
  });

  it('is one place with one record more where another kind holds it', async () => {
    const { experienceId } = await upsertExperienceRecord({
      sourceId: MONUMENTS_SOURCE_ID, externalId: BATEAU, name: 'Le Bateau-Lavoir', nameLocal: { en: 'Le Bateau-Lavoir' }, subtitle: null, description: null,
      type: null, tags: [], lon: 2.3379, lat: 48.886, imageUrl: null, metadata: { wikidataQid: BATEAU }, subjects: undefined,
    });
    await runHomes();
    const { rows } = await pool.query('SELECT source_id, experience_id FROM source_records WHERE external_id = $1 ORDER BY source_id', [BATEAU]);
    expect(rows).toEqual([{ source_id: MONUMENTS_SOURCE_ID, experience_id: experienceId }, { source_id: LIFE_HOMES_SOURCE_ID, experience_id: experienceId }]);
  });

  it('writes nothing in a dry run, and keeps the answers', async () => {
    await runHomes({ dryRun: true });
    expect(await livesAt(BATEAU)).toBeUndefined();
    await runHomes();
    expect(askedOfBiographies()).toBe(3);
    expect(await livesAt(BATEAU)).toBeDefined();
  });

  it('leaves the places held by them standing where the copy of the texts is gone, says so, and reads the houses as before', async () => {
    await runHomes();
    await pool.query('TRUNCATE person_articles, person_article_builds');
    expect(await runHomes()).toContain('The biographies of famous people were not read, as their copy is not built under Public Dumps');
    expect(await livesAt(BATEAU)).toEqual([`${PICASSO} biography worked`]);
    expect(await livesAt(RITZ)).toHaveLength(2);
  });

  it('leaves a place held for somebody the copy has no article of standing, and lets go of one a text no longer names', async () => {
    await runHomes();
    await biographiesAre([{ person: PICASSO, wikitext: 'He was a painter.' }]);
    await runHomes();
    expect(await livesAt(BATEAU)).toBeUndefined();
    expect(await livesAt(RITZ)).toHaveLength(2);
  });

  it('leaves a new place waiting and a held one standing where Jev does not answer', async () => {
    await runHomes();
    const silent = async (state: Record<string, unknown>, questions: Record<string, JevChoiceAsked>) => {
      if ('passage' in state) throw new Error('Jev is down');
      return byWord(state, questions);
    };
    vi.mocked(askJevChoices).mockImplementation(silent);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await biographiesAre(BIOGRAPHIES.map(({ person, wikitext }) => ({ person, wikitext: `${wikitext} A new edition.` })));
    await runHomes();
    expect(await livesAt(BATEAU)).toEqual([`${PICASSO} biography worked`]);
    expect(await livesAt(RITZ)).toHaveLength(2);

    await clearPlaces();
    await articlesOf(HELD);
    await biographiesAre(BIOGRAPHIES);
    expect(await runHomes()).toMatch(/Of them 3 left for the next run.*New places left unread, as Jev did not answer: 1, which the next run reads/);
    expect(await livesAt(BATEAU)).toBeUndefined();
    // The house's own article was read, so the Ritz enters for Hemingway and gains her later.
    expect(await livesAt(RITZ)).toEqual([`${HEMINGWAY} article lived`]);
  });

  it('are no places whose article the build of the houses\' articles looks for, unless something else leads there', async () => {
    await runHomes();
    const listed = readFamousPeople();
    const held = await heldHomes();
    expect([...held.keys()]).toEqual(expect.arrayContaining([BATEAU, RITZ]));
    const run = { wikidata: { sparql: vi.fn(), phase: vi.fn(), step: vi.fn() }, onPhase: vi.fn() };
    const looked = (await candidateHomes(listed, held, run)).map(({ item }) => item);
    expect(looked).toContain(RITZ);
    expect(looked).not.toContain(BATEAU);
  });
});
