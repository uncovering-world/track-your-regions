import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID, placeInSentence } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { writeRecordAddress } from '../../db/recordAddressWriter.js';
import { askJevChoice, askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceAsked, type JevChoiceQuestion } from '../../services/jev/jevClient.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../../services/sync/experienceUpsert.js';
import { syncLifeHomes } from '../../services/sync/lifeHomes/service.js';
import { buildingsOfLives } from '../../services/sync/lifeHomes/statements.js';
import { replaceMarkerAddresses } from '../../services/sync/lifeMarkers/addressStore.js';
import { syncLifeMarkers } from '../../services/sync/lifeMarkers/service.js';
import { getSyncStatus } from '../../services/sync/syncOrchestrator.js';
import { clearCommonsCopy, commonsCopyOf } from '../../testSupport/commonsCopy.js';
import {
  articlesOf, BUILDING, CASA_AZUL, clearArticles, clearSubset, DUMP_DAY, FINCA, GAGARIN, HEMINGWAY, HEMINGWAY_PLAQUE, HOUSES, KAHLO, KAHLO_PLAQUE, KLUSHINO, mapPlaque, opening, STATION, subsetOf, SUTTNER_PLAQUE, type House,
} from '../../testSupport/houseCopies.js';
import { creditsForRun } from '../../services/sync/commonsCredits.js';
import { editExperience } from './curationEditController.js';
import { editExperienceBodySchema } from '../../types/index.js';
import { getExperience } from './experienceQueryController.js';
import { joinMarkers } from './lifeHouseJoin.js';
import { keepOutUnderLock } from './keepOutController.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { answerTimeProposalUnderLock, queryTimeProposals } from './timeProposals.js';

/**
 * Whole runs of Famous people's houses (ADR-0293) over a small subset, against
 * PostgreSQL. Jev, Wikipedia, Commons and the questions to live Wikidata are
 * the only things not run: Jev answers by a word of the text. The houses are
 * `testSupport/houseCopies.ts`'s.
 */

const MONUMENTS_SOURCE_ID = 6;
const ADMIN = '00000000-0000-4000-8000-000000033491';
const SITE = '990033';
const HEMINGWAY_GARDEN_PLAQUE = 990033490004;

/** The one point a copy of Commons was looked through for that says nothing of the houses. */
const NOWHERE: Parameters<typeof commonsCopyOf>[0] = { 'place/0': [0, 0] };
const plaqueRef = (id: number) => `node/${id}`;
const runs: number[] = [];
let adminId = 0;

vi.mock('../../services/jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoice: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../../services/sync/commonsCredits.js', () => ({ creditsForRun: vi.fn(async () => new Map()) }));
vi.mock('../../services/sync/lifeHomes/statements.js', () => ({
  buildingsOfLives: vi.fn(), namesOfPeople: vi.fn(async () => new Map()),
}));

const textOf = (state: Record<string, unknown>) => String(state.inscription ?? state.text);

/** A life where the text says the person lived or studied there, by its own word. */
async function answerByWord({ state }: JevChoiceQuestion) {
  const choice = /lived|studied/.test(textOf(state)) ? 'life' : 'none';
  return { choice, confidence: 0.9, probabilities: { [choice]: 0.9 }, model: JEV_MODEL, inputTokens: 600 };
}

/** The people an article means somebody else by, as "Prince at Kensington Palace". */
const namesakes = new Set<string>();
/** What a call about whose home an article says it was costs, in tokens. */
let openingTokens = 600;

/** A yes to each act the text holds the word of, no year, a namesake where one is set, and that a traveller would come for whoever is on no list. */
async function actsByWord(state: Record<string, unknown>, questions: Record<string, JevChoiceAsked>) {
  // An article's own question: of each person it names, whether the place was part of their life.
  if (state.people) {
    const choice = /lived|studied/.test(textOf(state)) ? 'yes' : 'no';
    return { answers: Object.fromEntries(Object.keys(questions).map(key => [key, { choice, confidence: 0.9, probabilities: { [choice]: 0.9 } }])), model: JEV_MODEL, inputTokens: openingTokens };
  }
  const answers = Object.fromEntries(Object.keys(questions).map((key) => {
    // By the whole word: "studied" holds "died".
    const said = textOf(state).split(/\W+/).includes(key) ? 'yes' : 'no';
    const whom = namesakes.has(`${state.person} at ${state.place}`) ? 'another' : 'them';
    const choice = { from: 'none', until: 'none', whom, knownFor: 'deeds', comesFor: 'person' }[key] ?? said;
    return [key, { choice, confidence: 0.9, probabilities: { [choice]: 0.9 } }];
  }));
  return { answers, model: JEV_MODEL, inputTokens: 1180 };
}

async function clearPlaces(): Promise<void> {
  const { rows } = await pool.query<{ id: number }>(
    `SELECT e.id FROM experiences e
      WHERE COALESCE(e.merged_into_id, e.id) IN (SELECT experience_id FROM source_records WHERE source_id = ANY($1::int[]) OR external_id = ANY($2::text[]))
         OR e.id IN (SELECT experience_id FROM source_records WHERE source_id = ANY($1::int[]))`,
    [[LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID], [CASA_AZUL, SITE]],
  );
  const ids = rows.map(({ id }) => id);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1::int[]) OR separated_id = ANY($1::int[])', [ids]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [ids]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [ids]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ids]);
  await clearArticles();
  await pool.query('DELETE FROM person_portraits');
  await pool.query('TRUNCATE life_home_readings, life_home_act_readings, life_marker_readings, life_act_readings');
}

/** The closing line of the run a source just made. */
async function lineOf(sourceId: number, status = 'success'): Promise<string> {
  const logId = getSyncStatus(sourceId)!.logId!;
  runs.push(logId);
  const { rows } = await pool.query<{ status: string; line: string }>('SELECT status, status_message AS line FROM experience_sync_logs WHERE id = $1', [logId]);
  expect(rows[0].status).toBe(status);
  return rows[0].line;
}
const runHomes = async (options = {}, status?: string) => { await syncLifeHomes(null, options, joinMarkers); return lineOf(LIFE_HOMES_SOURCE_ID, status); };
const runMarkers = async () => { await syncLifeMarkers(null, {}, joinMarkers); return lineOf(LIFE_MARKERS_SOURCE_ID); };

/** The kind's records, each with its place and whether it is offered. */
async function kindHolds(): Promise<Record<string, { place: number; admission: string }>> {
  const { rows } = await pool.query<{ external_id: string; experience_id: number; admission: string }>(
    'SELECT external_id, experience_id, admission FROM source_records WHERE source_id = ANY($1::int[]) ORDER BY external_id', [[LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID]],
  );
  return Object.fromEntries(rows.map(row => [row.external_id, { place: row.experience_id, admission: row.admission }]));
}
const placeOf = async (ref: string) => (await kindHolds())[ref]?.place;
const card = (id: number) => getExperience({ params: { id }, caller: { id: adminId, role: 'admin' } as Express.User });
const visit = (id: number) => pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [adminId, id]);
const visited = async () => (await pool.query<{ experience_id: number }>('SELECT experience_id FROM user_visits WHERE user_id = $1 ORDER BY 1', [adminId])).rows.map(row => row.experience_id);

/** The Casa Azul as a run of Monuments & memorials writes it, naming whoever it read there. */
const monument = (subjects: ExperienceUpsertParams['subjects'] = undefined): ExperienceUpsertParams => ({
  sourceId: MONUMENTS_SOURCE_ID, externalId: CASA_AZUL, name: 'Frida Kahlo Museum', nameLocal: { en: 'Frida Kahlo Museum' }, subtitle: 'house museum in Mexico City', description: null,
  type: null, tags: [], lon: -99.1625, lat: 19.3551, imageUrl: null, metadata: { wikidataQid: CASA_AZUL }, subjects,
});

beforeAll(async () => {
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  adminId = (await pool.query<{ id: number }>("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN])).rows[0].id;
});

beforeEach(async () => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoice).mockReset().mockImplementation(answerByWord);
  vi.mocked(askJevChoices).mockReset().mockImplementation(actsByWord);
  vi.mocked(buildingsOfLives).mockReset().mockResolvedValue(new Map());
  namesakes.clear();
  openingTokens = 600;
  await clearPlaces();
  await subsetOf(HOUSES);
  await commonsCopyOf(NOWHERE, []);
});

afterAll(async () => {
  await clearPlaces();
  await clearSubset();
  await clearCommonsCopy();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [runs]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  await pool.end();
});

describe("a run of famous people's houses (ADR-0293)", () => {
  it('admits each house by its article, under its own name, and not the museum nobody lived in', async () => {
    expect(await runHomes()).toMatch(/3 created.*Articles read of places that may be a home: 4/);
    expect(Object.keys(await kindHolds())).toEqual([CASA_AZUL, FINCA, KLUSHINO]);
    const { rows } = await pool.query(
      `SELECT e.name, m.type, k.name AS kind, m.curation_state, m.admission_code, m.admission_evidence, l.via, s.item, s.read_from, s.acts,
              e.metadata->>'wikipediaUrl' AS article
         FROM source_records m JOIN experiences e ON e.id = m.experience_id JOIN experience_kinds k ON k.id = m.kind_id
         JOIN experience_subject_lines l ON l.experience_id = e.id JOIN experience_subjects s ON s.experience_id = e.id AND s.line = l.line
        WHERE m.external_id = $1`, [KLUSHINO],
    );
    expect(rows).toEqual([{
      name: 'Yuri Gagarin House Museum', type: 'birthplace', kind: "Famous people's places", curation_state: 'auto',
      admission_code: 'famous-life', admission_evidence: { list: 'world', people: [GAGARIN] },
      via: 'life-house', item: GAGARIN, read_from: 'article', acts: ['born', 'lived'], article: 'https://en.wikipedia.org/wiki/Gagarin_House_(Klushino)',
    }]);
  });

  it('shows a house Wikidata names no picture of by a photo of Commons whose credit names somebody, and leaves another source\'s picture (#3463)', async () => {
    const photoUrl = 'http://commons.wikimedia.org/wiki/Special:FilePath/Yuri%20Gagarin%20in%20Klushino.jpg';
    const credited = (author: string | null) => vi.mocked(creditsForRun).mockImplementation(async urls => new Map([...urls].flatMap(url =>
      (url ? [[url, { author, license: null, licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:X.jpg' }] as const] : []))));
    const shown = async (ref: string) => (await pool.query(
      `SELECT e.image_url AS url, r.photo, e.metadata->'imageCredit'->>'author' AS author FROM source_records m JOIN experiences e ON e.id = m.experience_id
         LEFT JOIN record_rule_reads r ON r.record_id = m.id WHERE m.source_id = $1 AND m.external_id = $2`, [LIFE_HOMES_SOURCE_ID, ref],
    )).rows[0];
    const none = { url: null, photo: null, author: null };
    // The Casa Azul is read by Monuments & memorials too, off the same item, and Finca Vigía has the picture of a World Heritage site.
    const siteUrl = 'http://commons.wikimedia.org/wiki/Special:FilePath/Finca%20Vig%C3%ADa.jpg';
    await upsertExperienceRecord(monument());
    const { experienceId: site } = await upsertExperienceRecord({
      ...monument(), sourceId: 1, externalId: SITE, name: 'Finca Vigía', nameLocal: { en: 'Finca Vigía' }, lon: -82.2964, lat: 23.0678, imageUrl: siteUrl, metadata: { wikidataQid: FINCA },
    });
    await pool.query(
      `INSERT INTO place_identifiers (experience_id, scheme, value, identifies, claims_identity, basis)
       VALUES ($1, 'wikidata', $2, true, true, '{site-items}') ON CONFLICT (experience_id, scheme, value) DO UPDATE SET identifies = true, claims_identity = true`,
      [site, FINCA],
    );
    try {
      await runHomes();
      const [klushino, casa, finca] = [await placeOf(KLUSHINO), await placeOf(CASA_AZUL), await placeOf(FINCA)];
      await commonsCopyOf({ [`place/${klushino}`]: [34.7394, 55.6711], [`place/${casa}`]: [-99.1625, 19.3551], [`place/${finca}`]: [-82.2964, 23.0678] }, [
        { file: 'Yuri Gagarin in Klushino.jpg', lon: 34.7394, lat: 55.6711, metres: 20 },
        { file: 'Frida Kahlo Museum 1.jpg', lon: -99.1625, lat: 19.3551, metres: 5 },
        { file: 'Ernest Hemingway at home.jpg', lon: -82.2964, lat: 23.0678, metres: 5 },
      ]);
      credited(null);
      expect(await runHomes()).toContain('as their source names no picture: 0');
      expect(await shown(KLUSHINO)).toEqual(none);

      credited('A photographer');
      expect(await runHomes()).toContain('as their source names no picture: 1');
      const given = { url: photoUrl, photo: 'Yuri Gagarin in Klushino.jpg', author: 'A photographer' };
      expect(await shown(KLUSHINO)).toEqual(given);
      expect(await shown(CASA_AZUL)).toEqual(none);
      expect(await shown(FINCA)).toMatchObject({ url: siteUrl, photo: null });

      // A copy that did not look there, and Commons does not answer: the photo stands with the credit it has.
      await commonsCopyOf(NOWHERE, []);
      vi.mocked(creditsForRun).mockResolvedValue(new Map());
      expect(await runHomes()).toContain('as their source names no picture: 1. Places without a picture that copy was not looked through for: ');
      expect(await shown(KLUSHINO)).toEqual(given);
    } finally {
      vi.mocked(creditsForRun).mockReset().mockResolvedValue(new Map());
    }
  }, 30_000);

  it('says who each person was and links their article, on a list or not (#3363)', async () => {
    const DAUGHTER = 'Q990033492';
    const [ESTATE, UNHEARD_OF] = ['Q990033496', 'Q990033497'];
    // Hemingway is no longer named there, so the house is of somebody on no list. Of the two other links, one is
    // an estate, which the Wikidata copy says is no person, and one the copy does not hold.
    await articlesOf(
      opening(({ item }) => (item === FINCA ? 'The house where Greta Holm lived, on the Lookout Estate. Lena Dahl built it.' : undefined)),
      { [FINCA]: { 'Greta Holm': DAUGHTER, 'Lookout Estate': ESTATE, 'Lena Dahl': UNHEARD_OF } },
    );
    await pool.query("INSERT INTO wikidata_entities (id, sitelink_count, entity) SELECT unnest($1::text[]), 1, '{}'", [[DAUGHTER, ESTATE]]);
    await pool.query(
      "INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item) VALUES ($1, 'P31', $1 || '$1', 0, 'Q5'), ($2, 'P31', $2 || '$1', 0, $3)",
      [DAUGHTER, ESTATE, BUILDING],
    );
    await pool.query(
      `INSERT INTO wikidata_labels (id, language, label, description) VALUES
         ($1, 'en', 'Yuri Gagarin', 'Soviet cosmonaut (1934–1968)'), ($2, 'en', 'Greta Holm', 'Danish painter (1880–1950)')`, [GAGARIN, DAUGHTER],
    );
    await pool.query("INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', 'Yuri Gagarin'), ($2, 'dawiki', 'Greta Holm')", [GAGARIN, DAUGHTER]);
    expect(await runHomes()).toContain('Linked articles not asked about, as the Wikidata copy does not hold them: 1');
    const { rows } = await pool.query(
      'SELECT item, article_url, description FROM experience_subjects WHERE item = ANY($1) ORDER BY item', [[GAGARIN, DAUGHTER]],
    );
    expect(rows).toEqual([
      { item: GAGARIN, article_url: 'https://en.wikipedia.org/wiki/Yuri_Gagarin', description: 'Soviet cosmonaut (1934–1968)' },
      { item: DAUGHTER, article_url: 'https://da.wikipedia.org/wiki/Greta_Holm', description: 'Danish painter (1880–1950)' },
    ]);

    // The next Wikidata copy no longer holds her: nobody can say whether she is a person, so her house stands.
    await pool.query('DELETE FROM wikidata_claims WHERE subject = $1', [DAUGHTER]);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [DAUGHTER]);
    expect(await runHomes()).toContain('. Houses left as they are, as this run could not tell whose they were: 1');
    expect((await kindHolds())[FINCA].admission).toBe('admitted');
  });

  it('brings its people\'s portraits up to date, as a run of the markers does (ADR-0313)', async () => {
    const pictured = (file: string) => pool.query(
      `INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2) ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity`,
      [GAGARIN, JSON.stringify({ claims: { P18: [{ id: `${GAGARIN}$1`, value: file }] } })],
    );
    const portrait = async () => (await pool.query('SELECT image_url FROM person_portraits WHERE item = $1', [GAGARIN])).rows[0]?.image_url;
    await pictured('Yuri Gagarin.jpg');
    await runHomes({ dryRun: true });
    expect(await portrait()).toBeUndefined();
    await runHomes();
    expect(await portrait()).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Yuri%20Gagarin.jpg');
    await pictured('Gagarin in Sweden.jpg');
    await runMarkers();
    expect(await portrait()).toBe('http://commons.wikimedia.org/wiki/Special:FilePath/Gagarin%20in%20Sweden.jpg');
  });

  it('leaves out a school the person only studied at, and keeps their museum in one (ADR-0294)', async () => {
    const [SCHOOL, SCHOOL_MUSEUM] = ['Q990033493', 'Q990033494'];
    const at = { words: 'where Yuri Gagarin went to school', lat: 51.53, lon: 46.03, opening: 'The school where Yuri Gagarin studied until 1955.' };
    const houses = [...HOUSES,
      { ...at, item: SCHOOL, label: 'Industrial School', titles: { enwiki: 'Saratov Industrial School' } },
      { ...at, item: SCHOOL_MUSEUM, label: 'Gagarin Museum', titles: { enwiki: 'Gagarin Museum (Saratov)' } }];
    await subsetOf(houses);
    expect(await runHomes()).toContain('Places where the person only studied, left out: 1');
    expect(Object.keys(await kindHolds())).toEqual([CASA_AZUL, FINCA, KLUSHINO, SCHOOL_MUSEUM]);
    expect((await card(await placeOf(SCHOOL_MUSEUM))).commemorates).toMatchObject([{ qid: GAGARIN, acts: ['studied'] }]);
  });

  it('counts in a dry run the house the run could not write', async () => {
    vi.mocked(buildingsOfLives).mockResolvedValue(new Map([[STATION, [{ person: GAGARIN, act: 'worked', statement: 'no id' }]]]));
    expect(await runHomes({ dryRun: true }, 'partial')).toContain(', 1 errors');
    expect(await runHomes({}, 'partial')).toContain(', 1 errors');
    expect(Object.keys(await kindHolds())).not.toContain(STATION);
  });

  it('asks nothing it has asked and changes nothing the second time', async () => {
    await runHomes();
    const asked = [askJevChoice, askJevChoices].map(ask => vi.mocked(ask).mock.calls.length);
    expect(await runHomes()).toMatch(/0 created, 0 updated, 3 unchanged.*\. Jev was asked nothing/);
    expect([askJevChoice, askJevChoices].map(ask => vi.mocked(ask).mock.calls.length)).toEqual(asked);
  });

  it('writes nothing in a dry run, and keeps what it read', async () => {
    await runMarkers();
    const before = await kindHolds();
    await runHomes({ dryRun: true });
    expect(await kindHolds()).toEqual(before);
    // Gagarin is asked about twice at the station, whose opening does not admit him: of it, and of the article further.
    expect((await pool.query('SELECT count(*)::int AS kept FROM life_home_readings')).rows[0].kept).toBe(5);
  });

  it('admits a house by the person\'s own statement where its article says nothing, an early statement too', async () => {
    vi.mocked(buildingsOfLives).mockResolvedValue(new Map([[STATION, [{ person: GAGARIN, act: 'worked', statement: 'q7327$1' }]]]));
    await runHomes();
    const { commemorates } = await card(await placeOf(STATION));
    expect(commemorates).toMatchObject([{ qid: GAGARIN, acts: ['worked'] }]);
    const { rows } = await pool.query('SELECT read_from, statement FROM experience_subjects WHERE experience_id = $1', [await placeOf(STATION)]);
    expect(rows).toEqual([{ read_from: 'statement', statement: 'Q7327$1' }]);
  });

  it('leaves a house it holds standing where the copy has no article of it, and takes off one whose article stopped saying so', async () => {
    await runHomes();
    await pool.query('DELETE FROM house_articles');
    vi.mocked(buildingsOfLives).mockResolvedValueOnce(new Map([[STATION, [{ person: GAGARIN, act: 'worked', statement: 'Q7327$2' }]]]));
    // Partial: a run that could not read most of what it holds sweeps nothing away.
    expect(await runHomes({}, 'partial')).toContain('. Houses left as they are, as this run could not tell whose they were: 3');
    expect(Object.values(await kindHolds()).map(({ admission }) => admission)).toEqual(['admitted', 'admitted', 'admitted', 'admitted']);

    await articlesOf(opening(({ item }) => (item === KLUSHINO ? 'A museum.' : 'The house where Frida Kahlo and Ernest Hemingway lived.')));
    await runHomes();
    const { [KLUSHINO]: left, ...stay } = await kindHolds();
    expect(left.admission).not.toBe('admitted');
    expect([stay[CASA_AZUL], stay[FINCA]].map(({ admission }) => admission)).toEqual(['admitted', 'admitted']);
  });

  it('does not start without a whole copy of the articles, and says what to build', async () => {
    await pool.query("DELETE FROM house_article_editions WHERE wiki = 'fawiki'");
    await expect(runHomes()).rejects.toThrow('The copy of the articles about houses is missing or not whole');
    expect(await kindHolds()).toEqual({});
  });

  it('does not start without a whole copy of what Commons says of its pictures, a preview neither, and says what to build', async () => {
    const refused = 'The copy of the pictures on Wikimedia Commons is missing or not whole: start its build under Public Dumps';
    // The build's record outlives its rows, then goes too.
    await pool.query('TRUNCATE commons_files_sought');
    await expect(runHomes()).rejects.toThrow(refused);
    await clearCommonsCopy();
    await expect(runHomes()).rejects.toThrow(refused);
    await expect(runHomes({ dryRun: true })).rejects.toThrow(refused);
    expect(await kindHolds()).toEqual({});
  });

  it('honours a curator\'s refusal in every later run', async () => {
    await runHomes();
    const { rows: [house] } = await pool.query<{ id: number; experience_id: number }>('SELECT id, experience_id FROM source_records WHERE external_id = $1', [KLUSHINO]);
    await keepOutUnderLock(house.experience_id, adminId, null, { membershipId: house.id, reasonCode: 'not-worth-a-visit' });
    await runHomes();
    expect((await kindHolds())[KLUSHINO].admission).toBe('refused');
  });
});

describe('a namesake at a house (ADR-0317)', () => {
  const [KENSINGTON, PAISLEY] = ['Q207385', 'Q2380643'];
  const [PRINCE, VICTORIA] = ['Q7542', 'Q9439'];
  const at = { words: 'royal residence', lat: 51.505, lon: -0.188 };
  const RESIDENCES: House[] = [
    { ...at, item: KENSINGTON, label: 'Kensington Palace', titles: { enwiki: 'Kensington Palace', dewiki: 'Kensington Palace', frwiki: 'Palais de Kensington' }, opening: 'The home of the Prince Regent, where Queen Victoria was born and lived.' },
    { item: PAISLEY, label: 'Paisley Park', words: 'estate in Minnesota', lat: 44.8615, lon: -93.5605, titles: { enwiki: 'Paisley Park', dewiki: 'Paisley Park', frwiki: 'Paisley Park' }, opening: 'The estate where the musician Prince lived and died in 2016.' },
  ];
  const sayWho = () => pool.query(
    `INSERT INTO wikidata_labels (id, language, label, description) VALUES
       ($1, 'en', 'Prince', 'American musician (1958–2016)'), ($2, 'en', 'Victoria', 'Queen of the United Kingdom (1819–1901)')`, [PRINCE, VICTORIA],
  );
  const peopleAt = async (item: string) => (await pool.query<{ item: string }>(
    `SELECT s.item FROM experience_subjects s JOIN source_records m ON m.experience_id = s.experience_id
      WHERE m.external_id = $1 AND s.line = 'commemorates' ORDER BY s.item`, [item],
  )).rows.map(row => row.item);

  it('gives Kensington Palace to Queen Victoria alone and Paisley Park to Prince, and asks no more the second time', async () => {
    await subsetOf(RESIDENCES);
    await sayWho();
    namesakes.add('Prince at Kensington Palace');
    expect(await runHomes()).toMatch(/2 created.*\. Times an article meant somebody else of a person's name: 1.*\. Jev was asked 5 times for less than \$0\.01/);
    expect([await peopleAt(KENSINGTON), await peopleAt(PAISLEY)]).toEqual([[VICTORIA], [PRINCE]]);
    const asked = vi.mocked(askJevChoices).mock.calls;
    expect(asked.find(([state]) => state.person === 'Prince')?.[0]).toMatchObject({ who: 'American musician (1958–2016)' });
    // From the answers kept.
    expect(await runHomes()).toMatch(/0 created, 0 updated, 2 unchanged.*somebody else of a person's name: 1.*Jev was asked nothing/);
  });

  it('takes off a house held for a namesake alone, and one asked about before anything said who the person was', async () => {
    await subsetOf([{ ...RESIDENCES[0], opening: 'The home where the Prince Regent lived.' }, RESIDENCES[1]]);
    await runHomes();
    expect(await peopleAt(KENSINGTON)).toEqual([PRINCE]);
    await sayWho();
    namesakes.add('Prince at Kensington Palace');
    await runHomes();
    const { [KENSINGTON]: left, [PAISLEY]: stays } = await kindHolds();
    expect(left.admission).not.toBe('admitted');
    expect(stays.admission).toBe('admitted');
  });
});

describe("the houses' own spending limit (ADR-0317)", () => {
  /** Tokens four calls of which cost more than a run may spend, and three less. */
  const DEAR = 3_500_000;

  it('leaves new houses for the next run, which goes on from what was answered', async () => {
    openingTokens = DEAR;
    const line = await runHomes({}, 'partial');
    // The four openings; not what the station's article says further, nor what anybody did.
    expect(line).toMatch(/0 created.*\. New places left unread, as this run spent all it may: 4, which the next run reads\. Jev was asked 4 times for \$0\.59, of the \$0\.50/);
    expect(await kindHolds()).toEqual({});
    openingTokens = 600;
    expect(await runHomes()).toMatch(/3 created.*\. Jev was asked 4 times for less than \$0\.01/);
  });

  it('leaves held houses as they are where it is reached before what the people did is read', async () => {
    await runHomes();
    const before = await kindHolds();
    await articlesOf(HOUSES.map(house => ({ ...house, opening: `${house.opening} It has a garden.` })));
    openingTokens = DEAR;
    expect(await runHomes({}, 'partial')).toContain('. Houses left as they are, as this run could not tell whose they were: 3');
    expect(await kindHolds()).toEqual(before);
    openingTokens = 600;
    expect(await runHomes()).toMatch(/0 created, 0 updated, 3 unchanged/);
  });
});

describe('a curator who corrects a house', () => {
  it('saves what the person did there and when in the dialog of a marker, and no run writes over it', async () => {
    await runHomes();
    const house = await placeOf(KLUSHINO);
    const body = { commemorates: [{ item: GAGARIN, label: 'Yuri Gagarin', articleUrl: null, acts: ['born'], near: false, fromYear: 1934, untilYear: 1945 }] };
    await editExperience({ params: { id: house }, caller: { id: adminId, role: 'admin' } as Express.User, body: editExperienceBodySchema.parse(body) });
    await runHomes();
    expect((await card(house)).commemorates).toMatchObject([{ qid: GAGARIN, acts: ['born'], from_year: 1934, until_year: 1945 }]);
    const { rows } = await pool.query('SELECT type FROM source_records WHERE external_id = $1', [KLUSHINO]);
    expect(rows).toEqual([{ type: 'birthplace' }]);
  });
});

describe('a house another kind holds already', () => {
  it('is the same place with one more membership, keeping its visits', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await visit(experienceId);
    await runHomes();
    expect(await placeOf(CASA_AZUL)).toBe(experienceId);
    const { rows } = await pool.query('SELECT source_id FROM source_records WHERE experience_id = $1 ORDER BY source_id', [experienceId]);
    expect(rows).toEqual([{ source_id: MONUMENTS_SOURCE_ID }, { source_id: LIFE_HOMES_SOURCE_ID }]);
    expect(await visited()).toEqual([experienceId]);
    expect(await runHomes()).toMatch(/0 created, 0 updated, 3 unchanged/);
  });

  it('keeps the name, the text and the page a World Heritage site has from its list', async () => {
    const listed = { ...monument(), sourceId: 1, externalId: SITE, name: 'House of Kahlo', nameLocal: { en: 'House of Kahlo' }, description: 'The text of the list.', metadata: { wikidataQid: CASA_AZUL, unescoUrl: 'https://whc.unesco.org/en/list/990033' } };
    const { experienceId } = await upsertExperienceRecord(listed);
    // The site's own item, as World Heritage's run finds it (Luis Barragán House and Studio is Q1046414).
    await pool.query(
      `INSERT INTO place_identifiers (experience_id, scheme, value, identifies, claims_identity, basis)
       VALUES ($1, 'wikidata', $2, true, true, '{site-items}') ON CONFLICT (experience_id, scheme, value) DO UPDATE SET identifies = true, claims_identity = true`,
      [experienceId, CASA_AZUL],
    );
    await runHomes();
    expect(await placeOf(CASA_AZUL)).toBe(experienceId);
    const { rows: [place] } = await pool.query("SELECT name, name_local->>'en' AS en, description, metadata->>'unescoUrl' AS page FROM experiences WHERE id = $1", [experienceId]);
    expect(place).toEqual({ name: 'House of Kahlo', en: 'House of Kahlo', description: 'The text of the list.', page: 'https://whc.unesco.org/en/list/990033' });
  });

  it('keeps whose house it was where that kind\'s run reads somebody else, for as long as it is offered as one', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await runHomes();
    const reading = { commemorates: { via: 'commemorates' as const, subjects: [{ item: 'Q5593', label: 'Pablo Picasso', articleUrl: null, readFrom: 'statement' as const }] }, depicts: null };
    await upsertExperienceRecord(monument(reading));
    expect((await card(experienceId)).commemorates).toMatchObject([{ qid: KAHLO, acts: ['born', 'lived', 'died'] }]);
    expect(await runHomes()).toMatch(/0 created, 0 updated, 3 unchanged/);
  });
});

describe('the address of a house (#1193, ADR-0312)', () => {
  /** What Wikidata states of the address of a house. */
  const wikidataSays = (item: string, ...texts: string[]) => pool.query(
    "UPDATE wikidata_entities SET entity = jsonb_set(entity, '{claims,P6375}', $2::jsonb) WHERE id = $1",
    [item, JSON.stringify(texts.map((text, n) => ({ id: `${item}$${n + 6}`, value: { text, language: 'ru' } })))],
  );
  /** What the map's build read of a plaque, the one at the gate of the Finca Vigía where none is named. */
  const mapSays = async (street: string | null, houseNumber: string | null = null, plaque = HEMINGWAY_PLAQUE) => {
    const { rows: [build] } = await pool.query<{ id: number }>("SELECT id FROM dump_builds WHERE dump = 'osm-planet'");
    const address = { street, streetEn: null, houseNumber, houseName: null, houseNameEn: null, readFrom: street && 'way/990018841' };
    await replaceMarkerAddresses(new Map([[plaqueRef(plaque), address]]), build.id);
  };
  const held = async (item: string) => (await pool.query(
    `SELECT a.origin, a.text, a.read_from, a.read_at::text AS read_at, e.address
       FROM source_records m JOIN record_addresses a ON a.record_id = m.id JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND m.external_id = $2 ORDER BY a.origin`, [LIFE_HOMES_SOURCE_ID, item],
  )).rows;
  const wikidatas = (text: string) => ({ origin: 'wikidata', text, read_from: KLUSHINO, read_at: DUMP_DAY, address: text });
  const maps = (text: string) => ({ origin: 'osm', text, read_from: 'way/990018841', read_at: DUMP_DAY, address: text });

  it("is Wikidata's, without its town, asked of no curator, and follows it until it states none", async () => {
    await wikidataSays(KLUSHINO, 'Смоленская обл., с. Клушино, ул. Гагарина, д. 9');
    expect(await runHomes({ dryRun: true })).toContain('. Addresses from Wikidata: 1 new, 0 changed, 0 removed');
    expect(await kindHolds()).toEqual({});
    await runHomes();
    expect(await held(KLUSHINO)).toEqual([wikidatas('ул. Гагарина, д. 9')]);
    expect(await runHomes()).not.toContain('Addresses');

    await wikidataSays(KLUSHINO, 'ул. Гагарина, д. 10');
    expect(await runHomes({ dryRun: true })).toContain('. Addresses from Wikidata: 0 new, 1 changed, 0 removed');
    expect(await held(KLUSHINO)).toEqual([wikidatas('ул. Гагарина, д. 9')]);
    // Beside a run's report: the address is no change of the place.
    expect(await runHomes()).toMatch(/0 updated, 3 unchanged/);
    expect(await held(KLUSHINO)).toEqual([wikidatas('ул. Гагарина, д. 10')]);

    await wikidataSays(KLUSHINO, 'с. Клушино');
    expect(await runHomes()).toContain('. Addresses from Wikidata: 0 new, 0 changed, 1 removed');
    expect(await held(KLUSHINO)).toEqual([]);
  });

  it("is on every record of the house's item, and the map's on the house's own alone", async () => {
    const sources = async (origin: string) => (await pool.query<{ source_id: number }>(
      `SELECT m.source_id FROM record_addresses a JOIN source_records m ON m.id = a.record_id
        WHERE m.external_id = $1 AND a.origin = $2 ORDER BY m.source_id`, [CASA_AZUL, origin],
    )).rows.map(({ source_id }) => source_id);
    await upsertExperienceRecord(monument());
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runHomes();
    expect(await sources('wikidata')).toEqual([MONUMENTS_SOURCE_ID, LIFE_HOMES_SOURCE_ID]);
    await writeRecordAddress(pool, { sourceId: LIFE_HOMES_SOURCE_ID, externalId: CASA_AZUL, origin: 'osm' }, { text: 'Londres 247', textEn: null, readFrom: 'way/1', readAt: DUMP_DAY });
    expect(await sources('osm')).toEqual([LIFE_HOMES_SOURCE_ID]);

    await wikidataSays(CASA_AZUL);
    await runHomes();
    expect(await sources('wikidata')).toEqual([]);
  });

  it("is the monuments' run's to renew on the monument that was a house, and is taken away on the bridge that was one", async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runHomes();
    const shown = async () => (await pool.query<{ address: string | null }>('SELECT address FROM experiences WHERE id = $1', [experienceId])).rows[0].address;
    await articlesOf(opening(({ item }) => (item === CASA_AZUL ? 'A blue building in Mexico City.' : undefined)));
    await wikidataSays(CASA_AZUL, 'Londres 249');
    await runHomes();
    expect((await kindHolds())[CASA_AZUL]?.admission).not.toBe('admitted');
    expect(await shown()).toBe('Londres 247');

    await pool.query(
      `UPDATE source_records r SET source_id = s.id, kind_id = s.kind_id FROM experience_sources s
        WHERE s.id = 8 AND r.experience_id = $1 AND r.source_id = $2`, [experienceId, MONUMENTS_SOURCE_ID]);
    await runHomes({ dryRun: true });
    expect(await shown()).toBe('Londres 247');
    await runHomes();
    expect(await shown()).toBeNull();
  });

  it('is told from its town by the places the house lies in, and not from its street or its building, which it may lie in too', async () => {
    const lies: Array<[item: string, property: string, label: string, is: string]> = [
      ['Q990033492', 'P131', 'Kluschino', 'Q532'], ['Q990033493', 'P276', 'Obere Hauptstraße', 'Q79007'],
      ['Q990033494', 'P276', 'Berggasse 19', BUILDING],
    ];
    for (const [item, property, label, is] of lies) {
      await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 0, $2)',
        [item, JSON.stringify({ id: item, labels: { de: label }, claims: { P31: [{ id: `${item}$1`, value: is }] }, sitelinks: {} })]);
      await pool.query('INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item) VALUES ($1, $2, $3, 0, $4)',
        [KLUSHINO, property, `${KLUSHINO}$${item}`, item]);
    }
    await wikidataSays(KLUSHINO, 'Obere Hauptstraße, Kluschino 25');
    await runHomes();
    expect(await held(KLUSHINO)).toEqual([wikidatas('Obere Hauptstraße 25')]);
    await wikidataSays(KLUSHINO, 'Berggasse 19');
    await runHomes();
    expect(await held(KLUSHINO)).toEqual([wikidatas('Berggasse 19')]);
  });

  it("stays at a house the copy of Wikidata does not hold", async () => {
    await upsertExperienceRecord(monument());
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runHomes();
    const kept = await held(CASA_AZUL);
    expect(kept).toHaveLength(1);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [CASA_AZUL]);
    await syncLifeHomes(null, {}, joinMarkers);
    expect((await kindHolds())[CASA_AZUL].admission).toBe('admitted');
    expect(await held(CASA_AZUL)).toEqual(kept);
  });

  it('is none at a World Heritage site held by its number alone, the first time the house is read', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await pool.query("INSERT INTO source_records (experience_id, source_id, kind_id, external_id, wikidata_items) VALUES ($1, 1, 1, '990033491', $2)", [experienceId, [CASA_AZUL]]);
    await pool.query('DELETE FROM source_records WHERE source_id = $1 AND external_id = $2', [MONUMENTS_SOURCE_ID, CASA_AZUL]);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    expect(await runHomes()).not.toContain('Addresses');
    expect(await placeOf(CASA_AZUL)).toBe(experienceId);
    expect(await held(CASA_AZUL)).toEqual([]);
  });

  it("is not the map's either once the house is a World Heritage site", async () => {
    await mapSays('Calle Vigía', '1');
    await runMarkers();
    await runHomes();
    expect(await held(FINCA)).toEqual([maps('Calle Vigía 1')]);
    await pool.query("INSERT INTO source_records (experience_id, source_id, kind_id, external_id) VALUES ($1, 1, 1, '990033491')", [await placeOf(FINCA)]);
    expect(await runHomes()).toContain('. Addresses from the map: 0 new, 0 changed, 1 removed');
    expect(await held(FINCA)).toEqual([]);
  });

  it('is not of a marker a curator set apart from the place that becomes the house', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await mapSays('Calle Londres', '247', KAHLO_PLAQUE);
    await runMarkers();
    await pool.query("INSERT INTO experience_separations (original_id, separated_id, separated_by, moved) VALUES ($1, $2, $3, '{}')", [experienceId, await placeOf(plaqueRef(KAHLO_PLAQUE)), adminId]);
    await runHomes();
    expect(await placeOf(CASA_AZUL)).toBe(experienceId);
    expect(await held(CASA_AZUL)).toEqual([]);
  });

  it('is asked of the place the house itself is, beside another place that holds its item', async () => {
    await runHomes();
    // The monument a curator set apart from it, which holds the item too and is a World Heritage site.
    const { rows: [other] } = await pool.query<{ id: number }>("INSERT INTO experiences (name, location) VALUES ('Frida Kahlo Museum', ST_SetSRID(ST_MakePoint(-99.1625, 19.3551), 4326)) RETURNING id");
    await pool.query("INSERT INTO source_records (experience_id, source_id, kind_id, external_id) VALUES ($1, $2, $2, $3), ($1, 1, 1, '990033491')", [other.id, MONUMENTS_SOURCE_ID, CASA_AZUL]);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runHomes();
    expect((await held(CASA_AZUL)).filter(({ origin }) => origin === 'wikidata')).toHaveLength(1);
  });

  it("leaves a curator's own as it is", async () => {
    await wikidataSays(KLUSHINO, 'ул. Гагарина, д. 9');
    await runHomes();
    const place = await placeOf(KLUSHINO);
    await pool.query("UPDATE experiences SET address = 'улица Гагарина, 9А', address_en = NULL, curated_fields = array_append(curated_fields, 'address') WHERE id = $1", [place]);
    await wikidataSays(KLUSHINO, 'ул. Гагарина, д. 10');
    await runHomes();
    expect(await held(KLUSHINO)).toEqual([{ ...wikidatas('ул. Гагарина, д. 10'), address: 'улица Гагарина, 9А' }]);
    await wikidataSays(KLUSHINO);
    await runHomes();
    expect((await pool.query('SELECT address FROM experiences WHERE id = $1', [place])).rows).toEqual([{ address: 'улица Гагарина, 9А' }]);
  });

  it("is the map's of the marker that became the house, read again by every run, and gone where the map gives none", async () => {
    await mapSays('Calle Vigía', '1');
    await runMarkers();
    await runHomes();
    expect(await kindHolds()).not.toHaveProperty([plaqueRef(HEMINGWAY_PLAQUE)]);
    expect(await held(FINCA)).toEqual([maps('Calle Vigía 1')]);

    await mapSays('Calle Vigía', '2');
    await runHomes({ dryRun: true });
    expect(await held(FINCA)).toEqual([maps('Calle Vigía 1')]);
    expect(await runHomes()).toContain('. Addresses from the map: 0 new, 1 changed, 0 removed');
    expect(await held(FINCA)).toEqual([maps('Calle Vigía 2')]);

    await mapSays(null);
    expect(await runHomes()).toContain('. Addresses from the map: 0 new, 0 changed, 1 removed');
    expect(await held(FINCA)).toEqual([]);
  });

  it('is given to a house whose marker the map gave no address before', async () => {
    await runMarkers();
    const plaque = await placeOf(plaqueRef(HEMINGWAY_PLAQUE));
    await runHomes();
    expect(await placeOf(FINCA)).toBe(plaque);
    expect(await held(FINCA)).toEqual([]);
    await mapSays('Calle Vigía', '1');
    expect(await runHomes()).toContain('. Addresses from the map: 1 new, 0 changed, 0 removed');
    expect(await held(FINCA)).toEqual([maps('Calle Vigía 1')]);
  });
});

describe('a marker and the house it stands at (ADR-0293 decision 6)', () => {
  it('makes the first of two markers the house and puts the second behind it, in one run', async () => {
    // Some 170 m from the plaque at the gate, so the markers' run offers both, and 130 m from the house.
    await mapPlaque([HEMINGWAY_GARDEN_PLAQUE, HEMINGWAY, 'Ernest Hemingway lived here', -82.2968, 23.0667]);
    await runMarkers();
    const [gate, garden] = [await placeOf(plaqueRef(HEMINGWAY_PLAQUE)), await placeOf(plaqueRef(HEMINGWAY_GARDEN_PLAQUE))];
    await visit(garden);
    expect(await runHomes()).toMatch(/1 created/);
    const once = await kindHolds();
    expect(once[FINCA]).toEqual({ place: gate, admission: 'admitted' });
    expect(once[plaqueRef(HEMINGWAY_GARDEN_PLAQUE)]).toEqual({ place: garden, admission: 'refused' });
    // It says beside which place, and the markers' own next run says the same (#3887).
    const whyOut = async () => (await pool.query('SELECT admission_code AS code, admission_evidence AS evidence FROM source_records WHERE external_id = $1', [plaqueRef(HEMINGWAY_GARDEN_PLAQUE)])).rows[0];
    const beside = { code: 'beside-their-place', evidence: { into: FINCA, intoLabel: 'Finca Vigía', metres: expect.any(Number), offered: true } };
    expect(await whyOut()).toEqual(beside);
    const acts = () => pool.query(
      'SELECT experience_id, action, actor, sync_log_id IS NOT NULL AS in_run, details FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [[gate, garden]],
    );
    const said = { experience_id: garden, action: 'admission_changed', actor: 'catalogue', in_run: true, details: { systemNote: 'It stands at Finca Vigía, which is in the list instead' } };
    expect((await acts()).rows).toEqual([said]);
    // The place that became the house says so by its change of name.
    const { rows: changes } = await pool.query(
      "SELECT f.new FROM experience_sync_changes c JOIN experience_sync_change_fields f ON f.change_id = c.id WHERE c.experience_id = $1 AND f.field = 'name'", [gate],
    );
    expect(changes).toEqual([{ new: 'Finca Vigía' }]);
    expect(await visited()).toEqual([gate, garden].sort((a, b) => a - b));
    await runMarkers();
    expect(await whyOut()).toEqual(beside);
    await runHomes();
    expect(await kindHolds()).toEqual(once);
    expect((await acts()).rows).toEqual([said]);
  });

  it('says the house a marker stands behind is kept out, where a curator keeps it out (#3887)', async () => {
    await mapPlaque([HEMINGWAY_GARDEN_PLAQUE, HEMINGWAY, 'Ernest Hemingway lived here', -82.2968, 23.0667]);
    await runMarkers();
    await runHomes();
    // The marker offered again beside the house refused since: by a curator it stays out, by a sweep this run lets it in.
    for (const [pins, offered] of [['{admission}', false], ['{}', true]] as const) {
      await pool.query("UPDATE source_records SET admission = 'refused', curated_fields = $2 WHERE external_id = $1", [FINCA, pins]);
      await pool.query("UPDATE source_records SET admission = 'admitted' WHERE external_id = $1", [plaqueRef(HEMINGWAY_GARDEN_PLAQUE)]);
      await runHomes();
      const { rows } = await pool.query('SELECT admission, admission_evidence AS evidence FROM source_records WHERE external_id = $1', [plaqueRef(HEMINGWAY_GARDEN_PLAQUE)]);
      expect(rows[0]).toMatchObject({ admission: 'refused', evidence: { into: FINCA, offered } });
    }
  });

  it('makes a refused marker\'s place the house, which a curator then has kept out already', async () => {
    // One place, so a curator's word on it stands whichever source finds it next.
    await runMarkers();
    const ref = plaqueRef(HEMINGWAY_PLAQUE);
    const { rows: [marker] } = await pool.query<{ id: number; experience_id: number }>('SELECT id, experience_id FROM source_records WHERE external_id = $1', [ref]);
    await keepOutUnderLock(marker.experience_id, adminId, null, { membershipId: marker.id, reasonCode: 'not-worth-a-visit' });
    await runHomes();
    const once = await kindHolds();
    expect(once[FINCA]).toEqual({ place: marker.experience_id, admission: 'refused' });
    expect(once).not.toHaveProperty([ref]);
    await runMarkers();
    await runHomes();
    expect(await kindHolds()).toEqual(once);
  });

  /** The address the map gives a marker, which its record takes along to the house (ADR-0312). */
  const addressed = (marker: number, text: string) => writeRecordAddress(
    pool, { sourceId: LIFE_MARKERS_SOURCE_ID, externalId: plaqueRef(marker), origin: 'osm' }, { text, textEn: null, readFrom: 'way/1', readAt: '2026-12-22' },
  );
  const addressAt = async (id: number) => (await pool.query<{ address: string | null }>('SELECT address FROM experiences WHERE id = $1', [id])).rows[0].address;

  it('makes the marker\'s place the house, with its visits, and no run undoes it', async () => {
    await runMarkers();
    const plaque = await placeOf(plaqueRef(HEMINGWAY_PLAQUE));
    await addressed(HEMINGWAY_PLAQUE, 'Finca Vigía');
    await visit(plaque);
    await runHomes();
    const once = await kindHolds();
    expect(once[FINCA].place).toBe(plaque);
    expect(once).not.toHaveProperty([plaqueRef(HEMINGWAY_PLAQUE)]);
    expect((await pool.query('SELECT name FROM experiences WHERE id = $1', [plaque])).rows).toEqual([{ name: 'Finca Vigía' }]);
    expect(await visited()).toEqual([plaque]);

    expect(await runMarkers()).toMatch(/0 created/);
    expect(await runHomes()).toMatch(/0 created, 0 updated, 3 unchanged/);
    expect(await kindHolds()).toEqual(once);
    expect(await addressAt(plaque)).toBe('Finca Vigía');
  });

  it('folds the marker\'s place into the one another kind holds the house by', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await runMarkers();
    const plaque = await placeOf(plaqueRef(KAHLO_PLAQUE));
    expect(plaque).not.toBe(experienceId);
    await addressed(KAHLO_PLAQUE, 'Londres 247');
    await visit(plaque);
    await runHomes();
    const once = await kindHolds();
    expect(once[CASA_AZUL]).toEqual({ place: experienceId, admission: 'admitted' });
    expect(once).not.toHaveProperty([plaqueRef(KAHLO_PLAQUE)]);
    // The folded place keeps its own, for the merge's undo.
    expect(await visited()).toEqual([experienceId, plaque].sort((a, b) => a - b));
    await runMarkers();
    await runHomes();
    expect(await kindHolds()).toEqual(once);
    expect(await addressAt(experienceId)).toBe('Londres 247');
  });

  /** The plaque beside the Casa Azul and the place Monuments & memorials holds the house by, once `say` has set them apart. */
  async function afterACuratorSaidTwo(say: (plaque: number, house: number) => Promise<void>) {
    const { experienceId } = await upsertExperienceRecord(monument());
    await runMarkers();
    const plaque = await placeOf(plaqueRef(KAHLO_PLAQUE));
    await say(plaque, experienceId);
    await runHomes();
    const once = await kindHolds();
    expect(once[CASA_AZUL]).toEqual({ place: experienceId, admission: 'admitted' });
    expect(once[plaqueRef(KAHLO_PLAQUE)]).toEqual({ place: plaque, admission: 'admitted' });
    // The markers' run would put the plaque behind the house, and then choose none beside it.
    await runMarkers();
    await runHomes();
    expect(await kindHolds()).toEqual(once);
  }

  const answerTwo = async (plaque: number, house: number): Promise<void> => {
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, reach_m, answer, answered_by, answered_at)
       VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), 45, 0.5, 150, 'two', $3, now())
       ON CONFLICT (place_a, place_b) DO UPDATE SET answer = 'two', answered_by = EXCLUDED.answered_by, answered_at = now()`, [plaque, house, adminId],
    );
  };

  it('leaves two places a curator answered are two', () => afterACuratorSaidTwo(answerTwo));

  it('leaves two places a curator answers are two after the run has read them', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await runMarkers();
    const plaque = await placeOf(plaqueRef(KAHLO_PLAQUE));
    await visit(plaque);
    await syncLifeHomes(null, {}, async (houses, markers, logId) => {
      // Read before the answer, as every marker of the run is.
      expect(markers.every(({ apartFrom }) => apartFrom.length === 0)).toBe(true);
      await answerTwo(plaque, experienceId);
      return joinMarkers(houses, markers, logId);
    });
    const once = await kindHolds();
    expect(once[CASA_AZUL]).toEqual({ place: experienceId, admission: 'admitted' });
    expect(once[plaqueRef(KAHLO_PLAQUE)]).toEqual({ place: plaque, admission: 'admitted' });
    expect(await visited()).toEqual([plaque]);
  });

  it('leaves two places a curator answered are two, once that curator is deleted', () => afterACuratorSaidTwo(async (plaque, house) => {
    // What deleting the account leaves: `answered_by` is ON DELETE SET NULL.
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, reach_m, answer, answered_at)
       VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), 45, 0.5, 150, 'two', now())
       ON CONFLICT (place_a, place_b) DO UPDATE SET answer = 'two', answered_by = NULL, answered_at = now()`, [plaque, house],
    );
  }));

  it('leaves two places whose merge a curator undid', () => afterACuratorSaidTwo(async (plaque, house) => {
    const { result } = await mergePlaces({ survivorId: house, foldedId: plaque, mergedBy: adminId, reason: 'curator' });
    expect((await undoMerge(result!.mergeId, adminId)).refusal).toBeUndefined();
  }));

  it('leaves two places a curator separated', () => afterACuratorSaidTwo(async (plaque, house) => {
    await pool.query("INSERT INTO experience_separations (original_id, separated_id, separated_by, moved) VALUES ($1, $2, $3, '{}')", [house, plaque, adminId]);
  }));

  it('joins two places only the catalogue answered are two', async () => {
    const { experienceId } = await upsertExperienceRecord(monument());
    await runMarkers();
    const plaque = await placeOf(plaqueRef(KAHLO_PLAQUE));
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, reach_m, answer, answered_at, answered_by_catalogue)
       VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), 45, 0.5, 150, 'two', now(), true)
       ON CONFLICT (place_a, place_b) DO UPDATE SET answer = 'two', answered_by = NULL, answered_at = now(), answered_by_catalogue = true`, [plaque, experienceId],
    );
    await runHomes();
    expect(await kindHolds()).not.toHaveProperty([plaqueRef(KAHLO_PLAQUE)]);
  });

  it('joins a marker near two houses of the person with one of them', async () => {
    const NEXT_DOOR: House = {
      item: 'Q990033495', label: 'Hemingway Guest House', words: 'house in Cuba', lat: 23.0685, lon: -82.2958,
      titles: { enwiki: 'Hemingway Guest House' }, opening: 'The house where Ernest Hemingway lived in 1940.',
    };
    await runMarkers();
    const plaque = await placeOf(plaqueRef(HEMINGWAY_PLAQUE));
    await visit(plaque);
    await subsetOf([...HOUSES, NEXT_DOOR]);
    expect(await runHomes()).toMatch(/2 created, 2 updated.*0 errors/);
    const once = await kindHolds();
    expect(once[FINCA].place).toBe(plaque);
    expect(once[NEXT_DOOR.item].place).not.toBe(plaque);
    expect(await visited()).toEqual([plaque]);
    await runMarkers();
    expect(await kindHolds()).toEqual(once);
  });

  it('finds the house by its own record while another place claims its item too', async () => {
    await runHomes();
    const house = await placeOf(FINCA);
    await mapPlaque([HEMINGWAY_GARDEN_PLAQUE, HEMINGWAY, 'Ernest Hemingway lived here', -82.3, 23.1]);
    await runMarkers();
    const plaque = await placeOf(plaqueRef(HEMINGWAY_GARDEN_PLAQUE));
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-82.2968, 23.0667), 4326) WHERE id = $1', [plaque]);
    await pool.query('UPDATE osm_objects SET geom = ST_SetSRID(ST_MakePoint(-82.2968, 23.0667), 4326) WHERE osm_id = $1', [HEMINGWAY_GARDEN_PLAQUE]);
    // A value two live places claim identifies neither (ADR-0143 decision 2).
    await pool.query("UPDATE place_identifiers SET identifies = false WHERE scheme = 'wikidata' AND value = $1", [FINCA]);
    await runMarkers();
    const held = await kindHolds();
    expect(held[FINCA]).toEqual({ place: house, admission: 'admitted' });
    expect(held[plaqueRef(HEMINGWAY_GARDEN_PLAQUE)]).toEqual({ place: plaque, admission: 'refused' });
  });

  it('writes a later marker\'s visits on the house and offers the marker no more', async () => {
    // The house came in where no marker of it was known, then a run found the plaque, as before this source was.
    await runMarkers();
    const plaque = await placeOf(plaqueRef(HEMINGWAY_PLAQUE));
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-82.3, 23.1), 4326) WHERE id = $1', [plaque]);
    await runHomes();
    const house = await placeOf(FINCA);
    expect(house).not.toBe(plaque);
    await visit(plaque);
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-82.2961, 23.0681), 4326) WHERE id = $1', [plaque]);
    await runMarkers();
    expect(await visited()).toEqual([house, plaque].sort((a, b) => a - b));
    expect((await kindHolds())[FINCA]).toEqual({ place: house, admission: 'admitted' });
    expect((await kindHolds())[plaqueRef(HEMINGWAY_PLAQUE)].admission).not.toBe('admitted');
    const once = await kindHolds();
    await runHomes();
    await runMarkers();
    expect(await kindHolds()).toEqual(once);
  });
});

describe('whether a spot is closed (ADR-0293 decision 8)', () => {
  const SHUT = { opening_hours: 'off' };
  const mapHouse = (id: number, item: string, tags: Record<string, string>) =>
    pool.query("INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ('W', $1, $2, $3, ST_SetSRID(ST_MakePoint(0, 0), 4326))",
      [id, JSON.stringify({ building: 'yes', ...tags }), item]);
  const asked = async () => (await queryTimeProposals(
    (await pool.query<{ id: number }>('SELECT DISTINCT experience_id AS id FROM experience_time_proposals')).rows.map(({ id }) => id),
    { params: [adminId], membershipSourceFilter: '', membershipScopeFilter: 'TRUE' },
  )).rows;

  it('is asked of a house museum with hours by its own name, and of no dwelling and no marker', async () => {
    await mapHouse(990033490011, KLUSHINO, SHUT);
    await mapHouse(990033490012, CASA_AZUL, {});
    // The plaque's own tags, as a mapper who misread them would leave them.
    await pool.query('UPDATE osm_objects SET tags = tags || $2::jsonb WHERE osm_id = $1', [SUTTNER_PLAQUE, JSON.stringify(SHUT)]);
    await runMarkers();
    await runHomes();
    const house = await placeOf(KLUSHINO);
    const cards = await asked();
    expect(cards.map(({ id, name }) => ({ id, name: placeInSentence(name) }))).toEqual([{ id: house, name: 'Yuri Gagarin House Museum' }]);

    // A museum that has closed is still the place where the person lived.
    const answered = await answerTimeProposalUnderLock(house, adminId, null, { proposalId: cards[0].time_proposal.proposalId, answer: 'yes', reasonCode: 'own-website' });
    expect(answered.refusal).toBeUndefined();
    await runHomes();
    const { rows } = await pool.query('SELECT admission, stands_today FROM source_records WHERE external_id = $1', [KLUSHINO]);
    expect(rows).toEqual([{ admission: 'admitted', stands_today: true }]);
    expect(await asked()).toEqual([]);
  });
});
