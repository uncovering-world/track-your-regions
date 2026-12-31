import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { why } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import { keepOutUnderLock } from './keepOutController.js';
import { editExperience } from './curationEditController.js';
import { getExperience, getExperiencesByRegion } from './experienceQueryController.js';
import { editExperienceBodySchema, experiencesByRegionQuerySchema } from '../../types/index.js';
import { CHANGE_FIELDS } from '../../db/changeFields.js';
import { askJevChoice, askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceAsked, type JevChoiceQuestion } from '../../services/jev/jevClient.js';
import { getSyncStatus } from '../../services/sync/syncOrchestrator.js';
import { syncLifeMarkers } from '../../services/sync/lifeMarkers/service.js';
import type { MarkerAddress } from '../../services/sync/lifeMarkers/address.js';
import { replaceMarkerAddresses } from '../../services/sync/lifeMarkers/addressStore.js';
import type { SyncRunOptions } from '../../services/sync/types.js';
import { clearCommonsCopy, commonsCopyOf, type CopiedPhoto } from '../../testSupport/commonsCopy.js';
import { repoFile } from '../../testSupport/repoFile.js';
import { creditsForRun } from '../../services/sync/commonsCredits.js';
import { joinMarkers } from './lifeHouseJoin.js';
import { acceptSourceUnderLock } from './acceptSourceController.js';

/**
 * Whole runs of Famous people's markers (ADR-0277) over a small layer, against
 * PostgreSQL. Jev and Commons are the only things not run: what Commons holds beside
 * KAFKA_SILENT is its kept copy's word, of no photo unless a case says otherwise; Jev answers by a
 * word of the inscription, for whether it was a life and for what they did there, and Commons credits every file it is asked about.
 *
 * The layer, in Prague, Harmannsdorf and Merano:
 * - KAFKA_HOME: a plaque that says Kafka lived there, with a picture;
 * - KAFKA_BESIDE: a stone 30 m from it that says the same;
 * - KAFKA_VISIT: a plaque where he stayed a few days;
 * - KAFKA_SILENT: a plaque nobody has written the words of;
 * - SUTTNER_HOME: a plaque that says Bertha von Suttner lived there.
 */

const LIFE_MARKERS = 14;
const ADMIN = '00000000-0000-4000-8000-000000018841';
const KAFKA_HOME = 990018840001;
const KAFKA_BESIDE = 990018840002;
const KAFKA_VISIT = 990018840003;
const KAFKA_SILENT = 990018840004;
const SUTTNER_HOME = 990018840005;
const KAFKA_LATER = 990018840006;
const refOf = (id: number) => `node/${id}`;
const runs: number[] = [];
let adminId = 0;

vi.mock('../../services/jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/jev/jevClient.js')>(),
  jevConfigured: vi.fn(),
  askJevChoice: vi.fn(),
  askJevChoices: vi.fn(),
}));
vi.mock('../../services/sync/commonsCredits.js', () => {
  const credit = {
    author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Kafka.jpg',
  };
  return {
    creditsForRun: vi.fn(async (urls: (string | null)[]) => new Map(urls.filter(Boolean).map(url => [url, credit]))),
    // A picture a curator names is credited alone.
    creditOfChosen: vi.fn(async (url: string | null | undefined) => (url ? credit : null)),
  };
});

/** What Jev answers of an inscription: by the word that says it. */
async function answerByWord({ state }: JevChoiceQuestion) {
  const choice = String(state.inscription).includes('lived') ? 'life' : 'passed';
  return { choice, confidence: 0.9, probabilities: { [choice]: 0.9 }, model: JEV_MODEL, inputTokens: 600 };
}

/**
 * What Jev answers of what the person did there: a yes to each act the inscription
 * holds the word of, and to near, and the first and the last year it writes.
 */
async function actsByWord(state: Record<string, unknown>, questions: Record<string, JevChoiceAsked>) {
  const answers = Object.fromEntries(Object.keys(questions).map((key) => {
    const years = Object.keys(questions[key].criteria).filter(option => option !== 'none');
    // By the whole word: "studied" holds "died".
    const said = String(state.inscription).split(/\W+/).includes(key) ? 'yes' : 'no';
    const choice = { from: years[0], until: years.at(-1) }[key] ?? said;
    return [key, { choice, confidence: 0.9, probabilities: { [choice]: 0.9 } }];
  }));
  return { answers, model: JEV_MODEL, inputTokens: 1180 };
}

type Mapped = [id: number, tags: Record<string, string>, lon: number, lat: number];
const plaque = (person: string, more: Record<string, string> = {}) => ({ historic: 'memorial', memorial: 'plaque', 'subject:wikidata': person, ...more });
const LAYER: Mapped[] = [
  [KAFKA_HOME, plaque('Q905', { inscription: 'Franz Kafka\nlived here', wikimedia_commons: 'File:Kafka.jpg' }), 14.42, 50.087],
  [KAFKA_BESIDE, plaque('Q905', { inscription: 'Franz Kafka lived in this house', memorial: 'stone' }), 14.4204, 50.087],
  [KAFKA_VISIT, plaque('Q905', { inscription: 'Franz Kafka stayed here for three days' }), 11.16, 46.67],
  [KAFKA_SILENT, plaque('Q905'), 14.5, 50.1],
  [SUTTNER_HOME, plaque('Q18456', { inscription: 'Bertha von Suttner lived near here' }), 15.76, 48.63],
];

async function clearLayer(): Promise<void> {
  await pool.query('TRUNCATE workbench.life_marker_addresses, osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

async function layerOf(objects: readonly Mapped[]): Promise<void> {
  await clearLayer();
  const build = (await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id")).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned)
     VALUES ($1, 'planet.osm.pbf', '2026-12-14', '2026-12-14T00:00:00Z', $2, 0)`,
    [build, objects.length],
  );
  for (const [id, tags, lon, lat] of objects) {
    await pool.query(
      "INSERT INTO osm_objects (osm_type, osm_id, tags, geom) VALUES ('N', $1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))",
      [id, JSON.stringify(tags), lon, lat],
    );
  }
}

/** What the layer's build in place read of each marker's address, by the marker; one not named was not looked at. */
async function addressed(said: Record<number, Partial<MarkerAddress>>): Promise<void> {
  const { rows: [build] } = await pool.query<{ id: number }>("SELECT id FROM dump_builds WHERE dump = 'osm-planet'");
  const none: MarkerAddress = { street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: null };
  await replaceMarkerAddresses(new Map(Object.entries(said).map(([id, parts]) => [refOf(Number(id)), { ...none, ...parts }])), build.id);
}

async function clearPlaces(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1)', [LIFE_MARKERS]);
  await pool.query('TRUNCATE workbench.life_marker_readings, workbench.life_act_readings');
  await pool.query("DELETE FROM wikidata_sitelinks WHERE id = 'Q905' AND site = 'cswiki'");
}

/** The copy of Commons looked through beside KAFKA_SILENT alone, and the name a copy holds of Kafka, without which nothing found is no answer. */
async function photosBesideSilent(...photos: Pick<CopiedPhoto, 'file' | 'metres' | 'categories'>[]): Promise<void> {
  await commonsCopyOf({ [refOf(KAFKA_SILENT)]: [14.5, 50.1] }, photos.map(photo => ({ ...photo, lon: 14.5, lat: 50.1 })));
  await pool.query("INSERT INTO wikidata_sitelinks (id, site, title) VALUES ('Q905', 'cswiki', 'Franz Kafka') ON CONFLICT DO NOTHING");
}

/** The name accepted of the marker's record on the place (ADR-0287). */
const acceptedName = async (placeId: number) => (await pool.query<{ name: string | null }>(
  'SELECT accepted_name AS name FROM source_records WHERE experience_id = $1 AND source_id = $2', [placeId, LIFE_MARKERS],
)).rows[0].name;

/** What the card of each marker says its person did there, and whether near it. */
async function acts(): Promise<Record<string, [string[] | null, boolean | null]>> {
  const { rows } = await pool.query<{ external_id: string; acts: string[] | null; near: boolean | null }>(
    `SELECT m.external_id, s.acts, s.near FROM source_records m JOIN experience_subjects s ON s.experience_id = m.experience_id
      WHERE m.source_id = $1`, [LIFE_MARKERS],
  );
  return Object.fromEntries(rows.map(row => [row.external_id, [row.acts, row.near]]));
}

/** The name and type of the place of one marker, and what of them a curator holds. */
async function called(id: number): Promise<{ id: number; name: string; en: string; type: string | null; claims: string[] }> {
  const { rows: [row] } = await pool.query(
    `SELECT e.id, e.name, e.name_local->>'en' AS en, m.type, e.curated_fields || m.curated_fields AS claims
       FROM source_records m JOIN experiences e ON e.id = m.experience_id WHERE m.source_id = $1 AND m.external_id = $2`, [LIFE_MARKERS, refOf(id)],
  );
  return row;
}

/** An admin's save of the curation dialog on one place. */
const edit = (id: number, body: Record<string, unknown>) => editExperience({
  params: { id }, caller: { id: adminId, role: 'admin' } as Express.User, body: editExperienceBodySchema.parse(body),
});
const kafkaDid = (...did: string[]) => ({ commemorates: [{ item: 'Q905', label: 'Franz Kafka', articleUrl: null, acts: did, near: false }] });

/** One run, and its closing line as the log keeps it. */
async function run(options: SyncRunOptions = {}): Promise<{ status: string; line: string }> {
  await syncLifeMarkers(null, options, joinMarkers);
  const logId = getSyncStatus(LIFE_MARKERS)!.logId!;
  runs.push(logId);
  const { rows } = await pool.query<{ status: string; line: string }>(
    'SELECT status, status_message AS line FROM experience_sync_logs WHERE id = $1', [logId],
  );
  return rows[0];
}

/** Each marker the source holds, and whether it is offered. */
async function held(): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ external_id: string; admission: string }>(
    'SELECT external_id, admission FROM source_records WHERE source_id = $1 ORDER BY external_id', [LIFE_MARKERS],
  );
  return Object.fromEntries(rows.map(row => [row.external_id, row.admission]));
}

/** Why the marker is out, as the run wrote it (#3887). */
async function whyRefused(id: number): Promise<unknown> {
  const { rows } = await pool.query(
    'SELECT admission_code AS code, admission_evidence AS evidence FROM source_records WHERE source_id = $1 AND external_id = $2', [LIFE_MARKERS, refOf(id)],
  );
  return rows[0];
}

beforeAll(async () => {
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  adminId = (await pool.query<{ id: number }>("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN])).rows[0].id;
});

beforeEach(async () => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoice).mockReset().mockImplementation(answerByWord);
  vi.mocked(askJevChoices).mockReset().mockImplementation(actsByWord);
  await clearPlaces();
  await photosBesideSilent();
  await layerOf(LAYER);
});

afterAll(async () => {
  await clearPlaces();
  await clearLayer();
  await clearCommonsCopy();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [runs]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  await pool.end();
});

describe('a run of famous people\'s markers (ADR-0277)', () => {
  it('admits a marker of a life, one of two that stand side by side, and neither the visit nor the silent one', async () => {
    const { status, line } = await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'admitted' });
    expect(status).toBe('success');
    expect(line).toMatch(/2 created/);
    expect(line).toContain('Markers without an inscription on OpenStreetMap: 0 told by a photo on Commons, 1 by nothing');

    const { rows } = await pool.query(
      `SELECT e.name, m.type, k.name AS kind, m.curation_state, e.image_url, e.metadata->>'inscription' AS inscription,
              m.admission_code, m.admission_evidence,
              e.metadata->'markerObject'->>'object' AS object, e.metadata->'imageCredit'->>'author' AS author,
              l.via, s.item, s.read_from
         FROM source_records m
         JOIN experiences e ON e.id = m.experience_id
         JOIN experience_kinds k ON k.id = m.kind_id
         JOIN experience_subject_lines l ON l.experience_id = e.id
         JOIN experience_subjects s ON s.experience_id = e.id AND s.line = l.line
        WHERE m.source_id = $1 AND m.external_id = $2`,
      [LIFE_MARKERS, refOf(KAFKA_HOME)],
    );
    expect(rows).toEqual([{
      name: 'Franz Kafka: lived here', type: 'residence', kind: "Famous people's places", curation_state: 'auto',
      image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Kafka.jpg', author: 'A photographer',
      inscription: 'Franz Kafka\nlived here', admission_code: 'famous-life', admission_evidence: { list: 'world', people: ['Q905'] },
      object: refOf(KAFKA_HOME), via: 'map-subject', item: 'Q905', read_from: 'map-tag',
    }]);
  });

  it('asks Jev nothing it has answered, and changes nothing the second time', async () => {
    await run();
    const asked = vi.mocked(askJevChoice).mock.calls.length;
    expect(asked).toBe(4);
    // The client's own model name is what the kept answers are found by.
    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
    expect(vi.mocked(askJevChoice).mock.calls).toHaveLength(asked);
  });

  it('writes a title over a name stored in the form before it, and asks a curator nothing (ADR-0289)', async () => {
    await run();
    // The name shown is the record's, so the older form is what the record holds.
    await pool.query(
      `UPDATE source_records SET reported_name = 'Where Franz Kafka lived', accepted_name = 'Where Franz Kafka lived'
        WHERE source_id = $1 AND external_id = $2`, [LIFE_MARKERS, refOf(KAFKA_HOME)],
    );
    await pool.query(
      `UPDATE experiences SET name_local = '{"en": "Where Franz Kafka lived"}'
        WHERE id = (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = $2)`, [LIFE_MARKERS, refOf(KAFKA_HOME)],
    );
    expect((await called(KAFKA_HOME)).name).toBe('Where Franz Kafka lived');
    expect((await run()).line).toMatch(/0 created, 1 updated, 1 unchanged/);
    const { id, ...now } = await called(KAFKA_HOME);
    expect(now).toEqual({ name: 'Franz Kafka: lived here', en: 'Franz Kafka: lived here', type: 'residence', claims: [] });
    const { rows } = await pool.query(
      `SELECT ch.change_type, m.curation_state FROM experience_sync_changes ch JOIN source_records m ON m.experience_id = ch.experience_id
        WHERE ch.experience_id = $1 AND ch.sync_log_id = $2`, [id, runs.at(-1)],
    );
    expect(rows).toEqual([{ change_type: 'updated', curation_state: 'auto' }]);
  });

  it('writes what each person did there, asking only of the markers it chose, and once', async () => {
    await run();
    // The stone beside Kafka's plaque and the plaque of his visit brought no life, so nothing is asked of them.
    expect(askJevChoices).toHaveBeenCalledTimes(2);
    const said = { [refOf(KAFKA_HOME)]: [['lived'], false], [refOf(SUTTNER_HOME)]: [['lived'], true] };
    expect(await acts()).toEqual(said);
    await run();
    expect(askJevChoices).toHaveBeenCalledTimes(2);
    expect(await acts()).toEqual(said);
  });

  it('says on the marker\'s row in a list who did what there and when (ADR-0280)', async () => {
    await layerOf([[KAFKA_HOME, plaque('Q905', { inscription: 'Franz Kafka lived here 1916-17' }), 14.42, 50.087]]);
    await addressed({ [KAFKA_HOME]: { street: 'Bílkova', houseNumber: '10', readFrom: 'way/990018841' } });
    await run();
    const { rows: [region] } = await pool.query<{ id: number }>(
      "INSERT INTO regions (world_view_id, name) SELECT MIN(id), 'Prague (marker fixture)' FROM world_views RETURNING id",
    );
    try {
      await pool.query(
        `INSERT INTO experience_regions (experience_id, region_id, assignment_type)
         SELECT experience_id, $2, 'manual' FROM source_records WHERE source_id = $1 AND external_id = $3`, [LIFE_MARKERS, region.id, refOf(KAFKA_HOME)],
      );
      const { experiences } = await getExperiencesByRegion({
        params: { regionId: region.id }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
      });
      expect(experiences).toMatchObject([
        { subtitle: null, marked_lives: [{ qid: 'Q905', label: 'Franz Kafka', acts: ['lived'], near: false, from_year: 1916, until_year: 1917 }],
          address: { text: 'Bílkova 10', from_map: true } },
      ]);
      const { id } = await called(KAFKA_HOME);
      expect((await getExperience({ params: { id }, caller: undefined })).address).toEqual({ text: 'Bílkova 10', from_map: true });
      // The same with the row under another kind of the place, as Casa Azul's is under Art Museums (#3498).
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state)
         SELECT m.experience_id, s.kind_id, s.id, 'Q990018841', 'admitted', 'auto'
           FROM source_records m, experience_sources s WHERE m.source_id = $1 AND m.external_id = $2 AND s.name = 'Archaeology'`,
        [LIFE_MARKERS, refOf(KAFKA_HOME)],
      );
      const { experiences: [museum] } = await getExperiencesByRegion({
        params: { regionId: region.id }, query: experiencesByRegionQuerySchema.parse({}), caller: undefined,
      });
      expect(museum).toMatchObject({ kind_name: 'Archaeology', marked_lives: [{ qid: 'Q905', acts: ['lived'] }], person_known_worldwide: true });
    } finally {
      await pool.query("DELETE FROM source_records WHERE external_id = 'Q990018841'");
      await pool.query('DELETE FROM regions WHERE id = $1', [region.id]);
    }
  });

  it('gives each place the address the layer\'s build read, as no change of the place (ADR-0312)', async () => {
    const shown = async () => Object.fromEntries((await pool.query<{ ref: string; address: string | null; day: string | null }>(
      `SELECT m.external_id AS ref, e.address, a.read_at::text AS day
         FROM source_records m JOIN experiences e ON e.id = m.experience_id LEFT JOIN record_addresses a ON a.record_id = m.id
        WHERE m.source_id = $1`, [LIFE_MARKERS],
    )).rows.map(({ ref, address, day }) => [ref, address === null ? null : `${address} (${day})`]));
    const [kafka, suttner] = [refOf(KAFKA_HOME), refOf(SUTTNER_HOME)];
    const street = { street: 'Bílkova', houseNumber: '10', readFrom: 'way/990018841' };

    // A dry run writes none, and a marker no build has looked at gets none.
    await run();
    await addressed({ [KAFKA_HOME]: street });
    await run({ dryRun: true });
    expect(await shown()).toEqual({ [kafka]: null, [suttner]: null });

    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
    expect(await shown()).toEqual({ [kafka]: 'Bílkova 10 (2026-12-14)', [suttner]: null });

    await addressed({ [KAFKA_HOME]: { ...street, houseNumber: '22' }, [SUTTNER_HOME]: { street: 'Harmannsdorf', houseName: 'Schloss Harmannsdorf', readFrom: 'way/990018842' } });
    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
    const both = { [kafka]: 'Bílkova 22 (2026-12-14)', [suttner]: 'Schloss Harmannsdorf, Harmannsdorf (2026-12-14)' };
    expect(await shown()).toEqual(both);

    // A marker the build did not look at keeps what it holds, and one it found no address of loses it.
    await addressed({});
    await run();
    expect(await shown()).toEqual(both);
    await addressed({ [KAFKA_HOME]: {} });
    await run();
    expect(await shown()).toEqual({ ...both, [kafka]: null });
    const { rows: changes } = await pool.query("SELECT 1 FROM experience_sync_changes WHERE sync_log_id = $1 AND change_type <> 'unchanged'", [runs.at(-1)]);
    expect(changes).toEqual([]);
  }, 30_000);

  it('says who each person was and links their article, from the kept copies, as no change of the place (#3363)', async () => {
    const written = async () => {
      const { rows } = await pool.query<{ item: string; article_url: string | null; description: string | null }>(
        `SELECT s.item, s.article_url, s.description FROM source_records m JOIN experience_subjects s ON s.experience_id = m.experience_id
          WHERE m.source_id = $1 ORDER BY s.item`, [LIFE_MARKERS],
      );
      return rows;
    };
    const forget = async () => {
      await pool.query("DELETE FROM wikidata_labels WHERE id IN ('Q905', 'Q18456')");
      await pool.query("DELETE FROM wikidata_sitelinks WHERE id IN ('Q905', 'Q18456')");
      await pool.query('DELETE FROM enwiki_page_items WHERE page = 990018841');
      await pool.query('DELETE FROM enwiki_pages WHERE id = 990018841');
    };
    await forget();
    await run();
    expect(await written()).toEqual(['Q18456', 'Q905'].map(item => ({ item, article_url: null, description: null })));
    try {
      // Kafka's English article is known by the structure alone, as most people's is; von Suttner is given none, and a German one.
      await pool.query("INSERT INTO enwiki_pages (id, namespace, title) VALUES (990018841, 0, 'Franz_Kafka')");
      await pool.query("INSERT INTO enwiki_page_items (page, item) VALUES (990018841, 'Q905')");
      await pool.query("INSERT INTO wikidata_sitelinks (id, site, title) VALUES ('Q18456', 'dewiki', 'Bertha von Suttner'), ('Q18456', 'commonswiki', 'Bertha von Suttner')");
      await pool.query("INSERT INTO wikidata_labels (id, language, label, description) VALUES ('Q905', 'en', 'Franz Kafka', 'Czech writer (1883–1924)'), ('Q18456', 'de', 'Bertha von Suttner', 'Schriftstellerin')");
      expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
      const told = [
        { item: 'Q18456', article_url: 'https://de.wikipedia.org/wiki/Bertha_von_Suttner', description: null },
        { item: 'Q905', article_url: 'https://en.wikipedia.org/wiki/Franz_Kafka', description: 'Czech writer (1883–1924)' },
      ];
      expect(await written()).toEqual(told);
      const { rows: changes } = await pool.query("SELECT 1 FROM experience_sync_changes WHERE sync_log_id = $1 AND change_type <> 'unchanged'", [runs.at(-1)]);
      expect(changes).toEqual([]);

      // A curator's list keeps what it is saved with, and the run after it changes nothing.
      const { id } = await called(KAFKA_HOME);
      const { commemorates: [kafka] } = await getExperience({ params: { id }, caller: { id: adminId, role: 'admin' } as Express.User });
      await edit(id, { commemorates: [{ item: 'Q905', label: 'Franz Kafka', articleUrl: kafka.article_url, description: kafka.description, acts: ['worked'], near: false }] });
      await run();
      expect(await written()).toEqual(told);

      // Copies that are gone take nothing off a card.
      await forget();
      await run();
      expect(await written()).toEqual(told);
    } finally {
      await forget();
    }
  });

  it('admits a marker whose acts did not come, reads them in the next run, and never takes one off', async () => {
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev answered 500'));
    const { status, line } = await run();
    expect(status).toBe('success');
    expect(line).toContain('What the people did at the markers left unread, as Jev did not answer: 2, which the next run reads');
    expect(await acts()).toEqual({ [refOf(KAFKA_HOME)]: [null, null], [refOf(SUTTNER_HOME)]: [null, null] });

    vi.mocked(askJevChoices).mockImplementation(actsByWord);
    // The acts are filled in as a label is; the name and the type they make are the change (ADR-0281).
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'Franz Kafka: spent time here', type: null });
    expect((await run()).line).toMatch(/0 created, 2 updated, 0 unchanged/);
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'Franz Kafka: lived here', type: 'residence' });
    expect((await acts())[refOf(KAFKA_HOME)]).toEqual([['lived'], false]);

    await pool.query('TRUNCATE workbench.life_act_readings');
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev answered 500'));
    await run();
    expect((await acts())[refOf(SUTTNER_HOME)]).toEqual([['lived'], true]);
  });

  it('keeps an ask with a refused answer for its cost, and asks it again', async () => {
    vi.mocked(askJevChoices).mockImplementation(async (state, questions) => {
      const answer = await actsByWord(state, questions);
      return { ...answer, answers: { ...answer.answers, died: { refused: true as const } } };
    });
    await run();
    const { rows } = await pool.query('SELECT person, acts, near, input_tokens FROM life_act_readings ORDER BY person');
    expect(rows).toEqual(['Q18456', 'Q905'].map(person => ({ person, acts: null, near: null, input_tokens: 1180 })));
    vi.mocked(askJevChoices).mockImplementation(actsByWord);
    await run();
    expect((await acts())[refOf(KAFKA_HOME)]).toEqual([['lived'], false]);
  });

  it('leaves what it holds standing where Jev is down, and a new marker waiting', async () => {
    await run();
    await pool.query('TRUNCATE workbench.life_marker_readings');
    await layerOf([...LAYER, [KAFKA_LATER, plaque('Q905', { inscription: 'Franz Kafka lived here in 1917' }), 14.6, 50.2]]);
    vi.mocked(jevConfigured).mockReturnValue(false);
    const { line } = await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'admitted' });
    expect(line).toContain('as no JEV_API_KEY is set: 2 on places left as they are, 3 on new markers the next run reads');

    vi.mocked(jevConfigured).mockReturnValue(true);
    await run();
    expect(await held()).toMatchObject({ [refOf(KAFKA_LATER)]: 'admitted' });
  });

  it('takes nothing off for one unread marker among those it read', async () => {
    await run();
    await pool.query("DELETE FROM workbench.life_marker_readings WHERE person = 'Q18456'");
    vi.mocked(askJevChoice).mockRejectedValue(new Error('Jev answered 500'));
    const { status, line } = await run();
    expect(status).toBe('success');
    expect(line).toContain('as Jev did not answer: 1 on places left as they are, 0 on new markers');
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'admitted' });
  });

  it('honours a curator\'s refusal in every later run, and puts no neighbour in its place', async () => {
    await run();
    const { rows: [home] } = await pool.query<{ id: number; experience_id: number }>(
      'SELECT id, experience_id FROM source_records WHERE source_id = $1 AND external_id = $2', [LIFE_MARKERS, refOf(KAFKA_HOME)],
    );
    const refused = await keepOutUnderLock(home.experience_id, adminId, null, { membershipId: home.id, reasonCode: 'not-worth-a-visit' });
    expect(refused.refusal).toBeUndefined();
    await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'refused', [refOf(SUTTNER_HOME)]: 'admitted' });
  });

  it('keeps what a curator says the person did there and the inscription they typed whole, and asks nothing of either (ADR-0279)', async () => {
    await run();
    const { rows: [home] } = await pool.query<{ experience_id: number; read: string }>(
      `SELECT m.experience_id, e.metadata->>'inscription' AS read FROM source_records m JOIN experiences e ON e.id = m.experience_id
        WHERE m.source_id = $1 AND m.external_id = $2`, [LIFE_MARKERS, refOf(KAFKA_HOME)],
    );
    const inscription = `${home.read}, and he died elsewhere`;
    await editExperience({
      params: { id: home.experience_id }, caller: { id: adminId, role: 'admin' } as Express.User,
      body: editExperienceBodySchema.parse({
        commemorates: [{ item: 'Q905', label: 'Franz Kafka', articleUrl: null, acts: ['worked', 'born'], near: true, untilYear: 1908 }], inscription,
      }),
    });
    await run();
    expect((await acts())[refOf(KAFKA_HOME)]).toEqual([['born', 'worked'], true]);
    const { rows: [after] } = await pool.query('SELECT metadata FROM experiences WHERE id = $1', [home.experience_id]);
    expect(after.metadata.inscription).toBe(inscription);
    const served = await getExperience({ params: { id: home.experience_id }, caller: { id: adminId, role: 'admin' } as Express.User });
    expect(served).toMatchObject({ inscription_typed: true, metadata: { inscription }, commemorates: [{ until_year: 1908 }] });
    // The run still reads the map's text, which the curator turned down by typing theirs.
    const { rows: asked } = await pool.query(
      `SELECT cf.field, cf.new = d.declined AS answered
         FROM experience_sync_changes ch JOIN ${CHANGE_FIELDS} cf ON cf.change_id = ch.id
         LEFT JOIN experience_conflict_decisions d ON d.experience_id = ch.experience_id AND d.field = cf.field
        WHERE ch.experience_id = $1 AND cf.curated_conflict`, [home.experience_id],
    );
    expect(asked).toEqual([{ field: 'metadata.inscription', answered: true }]);
  });

  it('names the place anew at once with a corrected act, and the next run asks and changes nothing (ADR-0281)', async () => {
    await run();
    const { id } = await called(KAFKA_HOME);
    await edit(id, kafkaDid('worked', 'died'));
    const corrected = { id, name: 'Franz Kafka: worked and died here', en: 'Franz Kafka: worked and died here', type: 'workplace', claims: ['subjects.commemorates'] };
    expect(await called(KAFKA_HOME)).toEqual(corrected);
    expect(await acceptedName(id)).toBe('Franz Kafka: worked and died here');
    const { rows: [act] } = await pool.query("SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'edited'", [id]);
    expect(act.details).toMatchObject({
      name: { old: 'Franz Kafka: lived here', new: 'Franz Kafka: worked and died here' }, type: { old: 'residence', new: 'workplace' },
    });
    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
    expect(await called(KAFKA_HOME)).toEqual(corrected);
    const { rows: asked } = await pool.query(
      `SELECT cf.field FROM experience_sync_changes ch JOIN ${CHANGE_FIELDS} cf ON cf.change_id = ch.id
        WHERE ch.experience_id = $1 AND (cf.curated_conflict OR cf.held)`, [id],
    );
    expect(asked).toEqual([]);
  });

  it('names the place by the marker\'s own list again once a curator takes it back', async () => {
    await run();
    const { id } = await called(KAFKA_HOME);
    await edit(id, kafkaDid('died'));
    // The marker comes to name a second person, which the curator is asked about; the name waits for the answer.
    await layerOf([[KAFKA_HOME, plaque('Q905;Q18456', { inscription: 'Franz Kafka and Bertha von Suttner lived here' }), 14.42, 50.087], ...LAYER.slice(1)]);
    await run();
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'Franz Kafka: died here', type: 'place-of-death' });
    const { rows: [log] } = await pool.query('SELECT max(id) AS id FROM experience_sync_logs WHERE source_id = $1', [LIFE_MARKERS]);
    expect((await acceptSourceUnderLock(id, adminId, null, 'all', log.id)).refusal).toBeUndefined();
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'Franz Kafka and Bertha von Suttner: lived here', type: 'residence', claims: [] });
    expect(await acceptedName(id)).toBe('Franz Kafka and Bertha von Suttner: lived here');
    const { rows: [act] } = await pool.query("SELECT details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id DESC LIMIT 1", [id]);
    expect(JSON.stringify(act.details)).toContain('Franz Kafka and Bertha von Suttner: lived here');
  });

  it('leaves a name a curator wrote, before the correction or with it, types the place by the acts alone, and asks nothing of either', async () => {
    await run();
    const { id: home } = await called(KAFKA_HOME);
    await edit(home, { name: 'The Oppelt House' });
    await edit(home, kafkaDid('died'));
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'The Oppelt House', type: 'place-of-death' });
    const { id: suttner } = await called(SUTTNER_HOME);
    await edit(suttner, { name: 'Harmannsdorf Castle', type: 'workplace', commemorates: [{ item: 'Q18456', label: 'Bertha von Suttner', articleUrl: null, acts: ['died'], near: false }] });
    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
    expect(await called(KAFKA_HOME)).toMatchObject({ name: 'The Oppelt House', type: 'place-of-death' });
    expect(await called(SUTTNER_HOME)).toMatchObject({ name: 'Harmannsdorf Castle', type: 'place-of-death', claims: expect.not.arrayContaining(['type']) });
    const { rows: asked } = await pool.query(
      `SELECT cf.field FROM experience_sync_changes ch JOIN ${CHANGE_FIELDS} cf ON cf.change_id = ch.id
        WHERE ch.experience_id = ANY($1::int[]) AND cf.curated_conflict`, [[home, suttner]],
    );
    expect(asked).toEqual([]);
  });

  // Goes with the migration's file when it is folded into db/init (db/migrations/README.md § The baseline).
  it('moves the markers held in Monuments & memorials with their visits and refusals, and leaves nothing behind (migration 343)', async () => {
    await run();
    const { id: home } = await called(KAFKA_HOME);
    const { id: suttner } = await called(SUTTNER_HOME);
    const records = 'SELECT id, experience_id, admission, curated_fields FROM source_records WHERE source_id = $1 ORDER BY id';
    await pool.query('UPDATE experience_sources SET kind_id = 6 WHERE id = $1', [LIFE_MARKERS]);
    await pool.query("UPDATE source_records SET kind_id = 6, type = 'memorial', curated_fields = curated_fields || '{type}' WHERE source_id = $1", [LIFE_MARKERS]);
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [adminId, home]);
    await pool.query("INSERT INTO place_periods (experience_id, kind_id, says, ordinal, source_id) VALUES ($1, 6, 'stood', 1, 6)", [home]);
    await pool.query('INSERT INTO membership_crowding (membership_id, outranked_by) SELECT id, 12 FROM source_records WHERE experience_id = $1', [home]);
    const { rows: [refusal] } = await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1', [suttner]);
    await keepOutUnderLock(suttner, adminId, null, { membershipId: refusal.id, reasonCode: 'not-worth-a-visit' });
    const before = (await pool.query(records, [LIFE_MARKERS])).rows;

    const migration = readFileSync(repoFile('db', 'migrations', '343-famous-peoples-places.sql'), 'utf8');
    await pool.query(migration);
    await pool.query(migration);

    const typeLetGo = before.map(row => ({ ...row, curated_fields: row.curated_fields.filter((field: string) => field !== 'type') }));
    expect((await pool.query(records, [LIFE_MARKERS])).rows).toEqual(typeLetGo);
    const { rows: [left] } = await pool.query(
      `SELECT (SELECT kind_id FROM experience_sources WHERE id = $1) AS source_kind,
              (SELECT array_agg(DISTINCT kind_id) FROM source_records WHERE source_id = $1) AS kinds,
              (SELECT array_agg(DISTINCT type) FROM source_records WHERE source_id = $1) AS types,
              (SELECT count(*)::int FROM user_visits WHERE experience_id = $2) AS visits,
              (SELECT array_agg(kind_id) FROM place_periods WHERE experience_id = $2 AND kind_id IS NOT NULL) AS periods,
              (SELECT count(*)::int FROM membership_crowding c JOIN source_records m ON m.id = c.membership_id WHERE m.source_id = $1) AS crowded,
              (SELECT array_agg(DISTINCT kind_id) FROM experience_curation_log WHERE experience_id = $3 AND kind_id IS NOT NULL) AS logged`,
      [LIFE_MARKERS, home, suttner],
    );
    expect(left).toEqual({ source_kind: 11, kinds: [11], types: ['residence'], visits: 1, periods: [11], crowded: 0, logged: [6] });
    expect((await run()).line).toMatch(/0 created/);
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'refused' });
  });

  it('lets a place go whose marker left the map', async () => {
    await run();
    await layerOf(LAYER.filter(([id]) => id !== SUTTNER_HOME));
    await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'refused' });
    expect(await whyRefused(SUTTNER_HOME)).toEqual(why('gone-from-source', { source: 'osm', what: 'object' }));
    // A place a curator added to the kind is keyed by no object of the map, and costs the others nothing.
    await pool.query("UPDATE source_records SET external_id = 'curator-9-1790000000000', curated_fields = '{admission}' WHERE external_id = $1", [refOf(KAFKA_HOME)]);
    await pool.query("UPDATE source_records SET admission_code = 'not-in-run', admission_evidence = '{}' WHERE external_id = $1", [refOf(SUTTNER_HOME)]);
    await run();
    expect(await whyRefused(SUTTNER_HOME)).toEqual(why('gone-from-source', { source: 'osm', what: 'object' }));
  });

  it('admits a marker without words by the photo beside it, and leaves it standing where its photos were not read, asking Commons for none (ADR-0294, ADR-0300)', async () => {
    await photosBesideSilent({ file: 'Franz Kafka plaque.jpg', metres: 3, categories: ['Here-lived plaques in Prague'] });
    expect((await run()).line).toContain('on OpenStreetMap: 1 told by a photo on Commons, 0 by nothing');
    const place = async () => (await pool.query(
      `SELECT e.name, m.type, m.curation_state, e.image_url, e.metadata ? 'inscription' AS inscribed, e.metadata->'markerObject'->>'photo' AS photo, s.read_from, s.acts, s.near
         FROM source_records m JOIN experiences e ON e.id = m.experience_id JOIN experience_subjects s ON s.experience_id = e.id
        WHERE m.source_id = $1 AND m.external_id = $2 AND m.admission = 'admitted'`, [LIFE_MARKERS, refOf(KAFKA_SILENT)],
    )).rows;
    const lived = [{
      name: 'Franz Kafka: lived here', type: 'residence', curation_state: 'auto', image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Franz%20Kafka%20plaque.jpg',
      inscribed: false, photo: 'Franz Kafka plaque.jpg', read_from: 'photo', acts: ['lived'], near: false,
    }];
    expect(await place()).toEqual(lived);
    expect((await run()).line).toMatch(/0 created, 0 updated, 3 unchanged/);

    // The photos kept were read where the marker no longer stands.
    await pool.query('UPDATE commons_files_sought SET lon = 14.6');
    const door = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('a run asks nothing outside here'));
    try {
      expect((await run()).line).toContain('and 1 whose photos the copy of Commons was not looked through for: 1 on places left as they are, 0 left out');
      expect(door).not.toHaveBeenCalled();
    } finally {
      door.mockRestore();
    }
    expect(await place()).toEqual(lived);
    // Photos read beside it that do not speak of him take it off.
    await photosBesideSilent();
    await run();
    expect(await place()).toEqual([]);
  }, 30_000);

  it('does not start without a whole copy of what Commons says of its pictures, a preview neither, and says what to build', async () => {
    const refused = 'The copy of the pictures on Wikimedia Commons is missing or not whole: start its build under Public Dumps';
    await photosBesideSilent({ file: 'Franz Kafka plaque.jpg', metres: 3 });
    // The build's record outlives its rows, then goes too.
    await pool.query('TRUNCATE commons_files');
    await expect(run()).rejects.toThrow(refused);
    await clearCommonsCopy();
    await expect(run()).rejects.toThrow(refused);
    await expect(run({ dryRun: true })).rejects.toThrow(refused);
    expect(await held()).toEqual({});
  });

  describe('the photo of Commons that names the person (#3463)', () => {
    const SUTTNER = [15.76, 48.63] as [number, number];
    const urlOf = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`;
    const shown = async (id = SUTTNER_HOME) => (await pool.query<{ id: number; url: string | null; photo: string | null; author: string | null }>(
      `SELECT e.id, e.image_url AS url, r.photo, e.metadata->'imageCredit'->>'author' AS author
         FROM source_records m JOIN experiences e ON e.id = m.experience_id LEFT JOIN record_rule_reads r ON r.record_id = m.id
        WHERE m.source_id = $1 AND m.external_id = $2 AND m.admission = 'admitted'`, [LIFE_MARKERS, refOf(id)],
    )).rows[0];
    const plaques = (...files: string[]) => files.map((file, i): CopiedPhoto => ({ file, lon: SUTTNER[0], lat: SUTTNER[1], metres: 5 + i }));
    /** The copy looked through around the place of SUTTNER_HOME, as a build after its first run does. */
    const copyAround = async (...files: string[]) => commonsCopyOf({ [`place/${(await shown()).id}`]: SUTTNER }, plaques(...files));

    it('shows a place whose marker names no picture, says nothing of what they did, and stands where the copy did not look', async () => {
      expect((await run()).line).toContain('that copy was not looked through for: 1, which the next build of it does');
      expect(await shown()).toMatchObject({ url: null, photo: null });

      await copyAround('Harmannsdorf.jpg', 'Bertha von Suttner died here.jpg');
      expect((await run()).line).toContain('Places shown by a photo of Commons, as their source names no picture: 1');
      const given = { url: urlOf('Bertha von Suttner died here.jpg'), photo: 'Bertha von Suttner died here.jpg', author: 'A photographer' };
      expect(await shown()).toMatchObject(given);
      expect((await acts())[refOf(SUTTNER_HOME)]).toEqual([['lived'], true]);
      expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);

      // A build that looked for other places alone, then one that looked where it no longer stands.
      await commonsCopyOf({ 'place/1': SUTTNER }, []);
      await run();
      expect(await shown()).toMatchObject(given);
      await commonsCopyOf({ [`place/${(await shown()).id}`]: [15.8, 48.63] }, []);
      await run();
      expect(await shown()).toMatchObject(given);

      // A copy that looked around the place and holds no such photo is an answer.
      await copyAround();
      await run();
      expect(await shown()).toMatchObject({ url: null, photo: null });
    }, 30_000);

    it("leaves the picture the map names, a curator's own and a refusal as they are", async () => {
      await run();
      const { id } = await shown();
      await commonsCopyOf({ [`place/${id}`]: SUTTNER, [`place/${(await shown(KAFKA_HOME)).id}`]: [14.42, 50.087] },
        [...plaques('Bertha von Suttner.jpg', 'Bertha von Suttner 2.jpg'), { file: 'Franz Kafka 1.jpg', lon: 14.42, lat: 50.087, metres: 1 }]);
      await pool.query(
        "INSERT INTO experience_held_decisions (experience_id, field, answer, value, decided_by) VALUES ($1, 'imageUrl', 'refused', to_jsonb($2::text), $3)",
        [id, urlOf('Bertha von Suttner.jpg'), adminId],
      );
      await run();
      expect(await shown(KAFKA_HOME)).toMatchObject({ url: urlOf('Kafka.jpg'), photo: null });
      expect(await shown()).toMatchObject({ url: urlOf('Bertha von Suttner 2.jpg') });

      await edit(id, { imageUrl: urlOf('Harmannsdorf.jpg') });
      const own = (await shown()).url;
      expect(own).toContain('Harmannsdorf.jpg');
      await run();
      expect(await shown()).toMatchObject({ url: own, photo: null });
    }, 30_000);

    it('writes no photo whose credit names nobody', async () => {
      await run();
      await copyAround('Bertha von Suttner.jpg');
      vi.mocked(creditsForRun).mockResolvedValueOnce(new Map());
      expect((await run()).line).toContain('as their source names no picture: 0');
      expect(await shown()).toMatchObject({ url: null, photo: null });
    });
  });

  it('leaves out a place where the person only studied, but not the house beside it, nor one where a curator knows more (ADR-0294)', async () => {
    vi.mocked(askJevChoice).mockResolvedValue({ choice: 'life', confidence: 0.9, probabilities: { life: 0.9 }, model: JEV_MODEL, inputTokens: 600 });
    const school = (words: string): Mapped => [KAFKA_HOME, plaque('Q905', { inscription: words }), 14.42, 50.087];
    const house: Mapped = [KAFKA_BESIDE, plaque('Q905', { inscription: 'Franz Kafka lived in this house' }), 14.4204, 50.087];
    await layerOf([school('Franz Kafka studied and worked here')]);
    await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted' });

    await layerOf([school('Franz Kafka studied here')]);
    await edit((await called(KAFKA_HOME)).id, kafkaDid('lived', 'studied'));
    await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted' });

    await clearPlaces();
    await layerOf([school('Franz Kafka studied and worked here')]);
    await run();
    await layerOf([school('Franz Kafka studied here'), house]);
    expect((await run()).line).toContain('Places where the person only studied, left out: 1');
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'refused', [refOf(KAFKA_BESIDE)]: 'admitted' });
    expect(await whyRefused(KAFKA_HOME)).toEqual(why('only-studied', { people: ['Franz Kafka'] }));

    // Weighed by the lives a curator wrote, and named by them.
    await edit((await called(KAFKA_HOME)).id, { commemorates: [{ item: 'Q990018843', label: 'Max Brod', articleUrl: null, acts: ['studied'], near: false }] });
    await layerOf([school('Franz Kafka studied here'), ...LAYER.filter(([id]) => id === SUTTNER_HOME)]);
    await run();
    expect(await whyRefused(KAFKA_HOME)).toEqual(why('only-studied', { people: ['Max Brod'] }));
  });

  it('fails by name and removes nothing without a layer, or with one that names nobody listed', async () => {
    await run();
    const before = await held();
    await clearLayer();
    await expect(syncLifeMarkers(null, {}, joinMarkers)).rejects.toThrow('No OpenStreetMap layer is held');
    runs.push(getSyncStatus(LIFE_MARKERS)!.logId!);
    await layerOf([[KAFKA_SILENT, plaque('Q1'), 14.5, 50.1]]);
    await expect(syncLifeMarkers(null, {}, joinMarkers)).rejects.toThrow('holds no marker that names a listed person');
    runs.push(getSyncStatus(LIFE_MARKERS)!.logId!);
    expect(await held()).toEqual(before);
  });
});
