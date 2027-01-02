import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/dumps/wikidata/subsetTables.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/dumps/wikidata/subsetTables.js')>()),
  heldSubset: vi.fn(async () => true),
}));
vi.mock('../../services/sync/commonsCredits.js', () => ({ creditsForRun: vi.fn() }));
vi.mock('../../services/sync/articleYears/reading.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../services/sync/articleYears/reading.js')>();
  return { ...real, withArticleYears: vi.fn(real.withArticleYears) };
});

import { pool } from '../../db/index.js';
import { answerSeriesQuestionRoute } from './seriesAnswers.js';
import { getSeriesCandidates } from './seriesAdditions.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { withArticleYears } from '../../services/sync/articleYears/reading.js';
import { fillAddedParts } from '../../services/sync/addedPartContents.js';
import { creditsForRun } from '../../services/sync/commonsCredits.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import type { SyncProgress } from '../../services/sync/types.js';

/**
 * The Seven Sisters as two of the seven: Kotelnicheskaya Embankment Building
 * is a skyscraper of the catalogue, and Hilton Moscow Leningradskaya, a hotel
 * and so of no kind, is added by the curator who confirms the group.
 */
const WHOLE = 98970;
const KNOWN = WHOLE + 1;
const HILTON = `Q${WHOLE + 2}`;
const ITEMS = [`Q${WHOLE}`, `Q${KNOWN}`, HILTON];
const UUID = '00000000-0000-4000-8000-000000098970';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Leningradskaya%20Hotel.jpg';
const CREDIT = { author: 'A photographer', license: 'CC BY-SA 3.0', licenseUrl: null, detailsUrl: null };
const progress = { cancel: false, statusMessage: '' } as SyncProgress;
let caller: Express.User;
let hilton: number;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1) OR created_by IN (SELECT id FROM users WHERE uuid = $2)', [[WHOLE, KNOWN], UUID]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [UUID]);
  for (const [table, column] of [['wikidata_claims', 'subject'], ['wikidata_labels', 'id'], ['wikidata_entities', 'id'], ['wikidata_sitelinks', 'id']]) {
    await pool.query(`DELETE FROM ${table} WHERE ${column} = ANY($1)`, [ITEMS]);
  }
}

/** The Hilton's item as the subset keeps it. */
async function hiltonStates(claims: Record<string, unknown[]>, description: string | null = 'hotel in Moscow, Russia', article = true): Promise<void> {
  await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [HILTON]);
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = $1', [HILTON]);
  if (article) await pool.query("INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', 'Hilton Moscow Leningradskaya Hotel')", [HILTON]);
  await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)', [HILTON, JSON.stringify({
    id: HILTON, claims, sitelinks: {},
  })]);
  await pool.query("UPDATE wikidata_labels SET description = $2 WHERE id = $1 AND language = 'en'", [HILTON, description]);
}

const FULL = {
  P18: [{ id: `${HILTON}$p18`, value: 'Leningradskaya Hotel.jpg' }],
  P856: [{ id: `${HILTON}$p856`, value: 'https://moscow.example.com' }],
  P571: [{
    id: `${HILTON}$p571`,
    value: { time: '+1954-00-00T00:00:00Z', precision: 9, before: 0, after: 0, timezone: 0, calendarmodel: 'http://www.wikidata.org/entity/Q1985727' },
  }],
};

const shown = async (id = hilton) => (await pool.query(
  `SELECT e.image_url AS picture, e.metadata -> 'imageCredit' ->> 'author' AS author, e.subtitle, e.metadata ->> 'wikipediaUrl' AS article,
          e.metadata ->> 'website' AS website,
          (SELECT jsonb_agg(jsonb_build_array(p.from_year, p.ended) ORDER BY p.ordinal) FROM place_periods p
            WHERE p.experience_id = e.id AND p.says = 'stood') AS stood
     FROM experiences e WHERE e.id = $1`, [id],
)).rows[0];

const stamps = async () => (await pool.query(
  `SELECT e.xmin::text AS place, (SELECT array_agg(p.xmin::text ORDER BY p.id) FROM place_periods p WHERE p.experience_id = e.id) AS periods,
          (SELECT array_agg(r.xmin::text ORDER BY r.id) FROM source_records r WHERE r.experience_id = e.id) AS records
     FROM experiences e WHERE e.id = $1`, [hilton],
)).rows[0];

beforeEach(async () => {
  await clear();
  vi.mocked(creditsForRun).mockReset().mockResolvedValue(new Map([[PICTURE, CREDIT]]));
  const user = await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Added part fixture', 'admin') RETURNING id", [UUID]);
  caller = { id: user.rows[0].id, role: 'admin' } as Express.User;
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES
    ($1, 'Seven Sisters', ST_Point(37.53, 55.70, 4326)), ($2, 'Kotelnicheskaya Embankment Building', ST_Point(37.64288, 55.7471, 4326))`, [WHOLE, KNOWN]);
  await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
    SELECT id, 10, 13, 'Q' || id, 'verified', NOW() FROM unnest($1::int[]) id`, [[WHOLE, KNOWN]]);
  for (const [item, name, lat, lon] of [
    [ITEMS[1], 'Kotelnicheskaya Embankment Building', 55.7471, 37.64288], [HILTON, 'Hilton Moscow Leningradskaya', 55.77401, 37.65173],
  ] as const) {
    await pool.query("INSERT INTO wikidata_labels (id, language, label) VALUES ($1, 'en', $2)", [item, name]);
    await pool.query(`INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
      VALUES ($1, 'P361', $1 || '$parent', 0, $2, to_jsonb($2::text)),
             ($1, 'P625', $1 || '$point', 0, NULL, jsonb_build_object('latitude', $3::float8, 'longitude', $4::float8))`, [item, ITEMS[0], lat, lon]);
  }
  await hiltonStates(FULL);
  await askSeriesQuestions([WHOLE]);
  const params = { id: WHOLE };
  const { version } = await getSeriesCandidates({ params, caller });
  const { members } = await answerSeriesQuestionRoute({
    params, caller, body: { answer: 'series', members: [KNOWN], additions: { version, items: [HILTON] } },
  });
  hilton = members.find(id => id !== KNOWN)!;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what a place added with a group shows (#3737)', () => {
  it('stands since the year its article says it was finished (#3477)', async () => {
    vi.mocked(withArticleYears).mockImplementationOnce(async (views) => ({
      tally: null,
      views: new Map([...views].map(([item, view]) => [item, { ...view, place: { ...view.place, stood: view.place.stood?.map(period => ({
        ...period, from: { ...period.from!, year: 1955, property: null, statement: null, article: { url: 'https://en.wikipedia.org/wiki/Hilton', revision: 7 } },
      })) } }])),
    }));
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 1, failed: 0 });
    expect(vi.mocked(withArticleYears).mock.calls[0][1](HILTON)).toBe(HILTON);
    expect((await shown()).stood).toEqual([[1955, false]]);
  });

  it('shows what its item states after a run, takes no kind, and is not written again', async () => {
    expect(await shown()).toEqual({ picture: null, author: null, subtitle: null, article: null, website: null, stood: null });
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 1, failed: 0 });
    expect(await shown()).toEqual({
      picture: PICTURE, author: 'A photographer', subtitle: 'hotel in Moscow, Russia',
      article: 'https://en.wikipedia.org/wiki/Hilton_Moscow_Leningradskaya_Hotel', website: 'https://moscow.example.com', stood: [[1954, false]],
    });
    expect((await pool.query('SELECT 1 FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL', [hilton])).rowCount).toBe(0);
    const before = await stamps();
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 0, failed: 0 });
    expect(await stamps()).toEqual(before);
  });

  it('follows the item: a year it corrects, and a picture and a line it no longer states', async () => {
    await fillAddedParts(progress);
    await hiltonStates({ P571: [{ ...FULL.P571[0], value: { ...FULL.P571[0].value, time: '+1953-00-00T00:00:00Z' } }] }, null, false);
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 1 });
    expect(await shown()).toEqual({ picture: null, author: null, subtitle: null, article: null, website: null, stood: [[1953, false]] });
  });

  it('keeps the picture and the website it shows while the item states them as equally good (ADR-0341)', async () => {
    await fillAddedParts(progress);
    const before = await shown();
    const another = { P18: { id: `${HILTON}$p18a`, value: 'A first by its name.jpg' }, P856: { id: `${HILTON}$p856a`, value: 'https://first.example.com' } };
    await hiltonStates({ ...FULL, P18: [another.P18, ...FULL.P18], P856: [another.P856, ...FULL.P856] });
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 0, failed: 0 });
    expect(await shown()).toEqual(before);
    await hiltonStates({ ...FULL, P18: [another.P18], P856: [another.P856] });
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 1 });
    expect(await shown()).toMatchObject({ picture: expect.stringContaining('A%20first'), website: 'https://first.example.com' });
  });

  it('writes an end the item states as the end of its use, and leaves the place standing', async () => {
    const ended = { id: `${HILTON}$p576`, value: { ...FULL.P571[0].value, time: '+2005-00-00T00:00:00Z' } };
    await hiltonStates({ ...FULL, P576: [ended] });
    await fillAddedParts(progress);
    expect((await shown()).stood).toEqual([[1954, false]]);
    expect((await pool.query("SELECT until_year FROM place_periods WHERE experience_id = $1 AND says = 'used' AND ended", [hilton])).rows)
      .toEqual([{ until_year: 2005 }]);
  });

  it('keeps what a curator wrote: a claimed line, and dates of their own', async () => {
    await pool.query("UPDATE experiences SET subtitle = 'the smallest of the seven', curated_fields = '{subtitle}' WHERE id = $1", [hilton]);
    await pool.query(`INSERT INTO place_periods (experience_id, says, ordinal, from_year, source_id, decided_by, decided_at)
      VALUES ($1, 'stood', 1, 1949, 11, $2, NOW())`, [hilton, caller.id]);
    await fillAddedParts(progress);
    expect(await shown()).toMatchObject({ picture: PICTURE, subtitle: 'the smallest of the seven', stood: [[1949, false]] });
  });

  it('names the file\'s own page where Commons did not answer, and keeps a credit it read before', async () => {
    vi.mocked(creditsForRun).mockResolvedValue(new Map());
    await fillAddedParts(progress);
    const credit = async () => (await pool.query("SELECT metadata -> 'imageCredit' AS credit FROM experiences WHERE id = $1", [hilton])).rows[0].credit;
    expect((await credit()).detailsUrl).toContain('commons.wikimedia.org/wiki/File:');
    vi.mocked(creditsForRun).mockResolvedValue(new Map([[PICTURE, CREDIT]]));
    await fillAddedParts(progress);
    vi.mocked(creditsForRun).mockResolvedValue(new Map());
    await fillAddedParts(progress);
    expect((await credit()).author).toBe('A photographer');
  });

  it('leaves alone a place a source records, one whose item was not read, and every place without a subset', async () => {
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [HILTON]);
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 0, failed: 0 });
    vi.mocked(heldSubset).mockResolvedValueOnce(false as never);
    expect(await fillAddedParts(progress)).toBeNull();
    await hiltonStates(FULL);
    await pool.query(`INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
      VALUES ($1, 10, 13, $2, 'pending')`, [hilton, HILTON]);
    expect(await fillAddedParts(progress)).toMatchObject({ changed: 0, failed: 0 });
    expect((await shown()).picture).toBeNull();
    expect((await shown(KNOWN)).subtitle).toBeNull();
  });
});
