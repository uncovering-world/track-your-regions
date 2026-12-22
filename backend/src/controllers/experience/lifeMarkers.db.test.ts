import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { keepOutUnderLock } from './keepOutController.js';
import { editExperience } from './curationEditController.js';
import { getExperience, getExperiencesByRegion } from './experienceQueryController.js';
import { editExperienceBodySchema, experiencesByRegionQuerySchema } from '../../types/index.js';
import { CHANGE_FIELDS } from '../../db/changeFields.js';
import { askJevChoice, askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceAsked, type JevChoiceQuestion } from '../../services/jev/jevClient.js';
import { getSyncStatus } from '../../services/sync/syncOrchestrator.js';
import { syncLifeMarkers } from '../../services/sync/lifeMarkers/service.js';

/**
 * Whole runs of Famous people's markers (ADR-0277) over a small layer, against
 * PostgreSQL. Jev and Commons are the only things not run: Jev answers by a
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
const MONUMENTS_KIND = 'Monuments & memorials';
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
vi.mock('../../services/sync/imageCredit.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/sync/imageCredit.js')>(),
  fetchCommonsCredits: vi.fn(async (urls: (string | null)[]) => new Map(urls.filter(Boolean).map(url => [url, {
    author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Kafka.jpg',
  }]))),
}));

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
    const said = String(state.inscription).includes(key) ? 'yes' : 'no';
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
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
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

async function clearPlaces(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1)', [LIFE_MARKERS]);
  await pool.query('TRUNCATE workbench.life_marker_readings, workbench.life_act_readings');
}

/** What the card of each marker says its person did there, and whether near it. */
async function acts(): Promise<Record<string, [string[] | null, boolean | null]>> {
  const { rows } = await pool.query<{ external_id: string; acts: string[] | null; near: boolean | null }>(
    `SELECT m.external_id, s.acts, s.near FROM source_records m JOIN experience_subjects s ON s.experience_id = m.experience_id
      WHERE m.source_id = $1`, [LIFE_MARKERS],
  );
  return Object.fromEntries(rows.map(row => [row.external_id, [row.acts, row.near]]));
}

/** One run, and its closing line as the log keeps it. */
async function run(): Promise<{ status: string; line: string }> {
  await syncLifeMarkers(null);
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

beforeAll(async () => {
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
  adminId = (await pool.query<{ id: number }>("INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN])).rows[0].id;
});

beforeEach(async () => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoice).mockReset().mockImplementation(answerByWord);
  vi.mocked(askJevChoices).mockReset().mockImplementation(actsByWord);
  await clearPlaces();
  await layerOf(LAYER);
});

afterAll(async () => {
  await clearPlaces();
  await clearLayer();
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
    expect(line).toContain('Markers without an inscription on OpenStreetMap, not read: 1');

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
      name: 'Franz Kafka plaque', type: 'memorial', kind: MONUMENTS_KIND, curation_state: 'auto',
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
        params: { regionId: region.id }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
      });
      expect(experiences).toMatchObject([
        { subtitle: null, marked_lives: [{ label: 'Franz Kafka', acts: ['lived'], near: false, from_year: 1916, until_year: 1917 }] },
      ]);
    } finally {
      await pool.query('DELETE FROM regions WHERE id = $1', [region.id]);
    }
  });

  it('admits a marker whose acts did not come, reads them in the next run, and never takes one off', async () => {
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev answered 500'));
    const { status, line } = await run();
    expect(status).toBe('success');
    expect(line).toContain('What the people did at the markers left unread, as Jev did not answer: 2, which the next run reads');
    expect(await acts()).toEqual({ [refOf(KAFKA_HOME)]: [null, null], [refOf(SUTTNER_HOME)]: [null, null] });

    vi.mocked(askJevChoices).mockImplementation(actsByWord);
    // Filled in as a label is, with no change filed.
    expect((await run()).line).toMatch(/0 created, 0 updated, 2 unchanged/);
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

  it('lets a place go whose marker left the map', async () => {
    await run();
    await layerOf(LAYER.filter(([id]) => id !== SUTTNER_HOME));
    await run();
    expect(await held()).toEqual({ [refOf(KAFKA_HOME)]: 'admitted', [refOf(SUTTNER_HOME)]: 'refused' });
  });

  it('fails by name and removes nothing without a layer, or with one that names nobody listed', async () => {
    await run();
    const before = await held();
    await clearLayer();
    await expect(syncLifeMarkers(null)).rejects.toThrow('No OpenStreetMap layer is held');
    runs.push(getSyncStatus(LIFE_MARKERS)!.logId!);
    await layerOf([[KAFKA_SILENT, plaque('Q1'), 14.5, 50.1]]);
    await expect(syncLifeMarkers(null)).rejects.toThrow('holds no marker that names a listed person');
    runs.push(getSyncStatus(LIFE_MARKERS)!.logId!);
    expect(await held()).toEqual(before);
  });
});
