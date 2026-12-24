import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/sync/commonsCredits.js', () => ({ creditsForRun: vi.fn() }));

import { pool } from '../../db/index.js';
import type { CompactStatement } from '../../services/dumps/wikidata/compactEntity.js';
import { creditsForRun } from '../../services/sync/commonsCredits.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import { refreshPortraits } from '../../services/sync/places/personPortraits.js';
import { makeProgress } from '../../services/sync/syncOrchestrator.fixtures.js';
import { getExperience, readRegionList } from './experienceQueryController.js';

/**
 * The portraits of famous people (ADR-0313), against PostgreSQL: brought up to
 * date from the copy of Wikidata at the end of a run, and read by the region's
 * list, once a person, and by the place's own card. Commons is the stand-in.
 * That a run of either source brings them up to date is `lifeHomes.db.test.ts`.
 *
 * - SCHUBERT lived in two of the places; the second is KAFKA's too.
 * - MONUMENT commemorates LINCOLN, of whose life it was no part.
 */

const P = { alone: 97601, shared: 97602, monument: 97603 } as const;
const ALL = Object.values(P);
const [SCHUBERT, KAFKA, LINCOLN] = ['Q99009760001', 'Q99009760002', 'Q99009760003'];
const PEOPLE = [SCHUBERT, KAFKA, LINCOLN];
let regionId = 0;

const at = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const page = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;
const by = (author: string, file: string): ImageCredit => ({
  author, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', detailsUrl: page(file), attributionRequired: true,
});
const onPage = (file: string): ImageCredit => ({ author: null, license: null, licenseUrl: null, detailsUrl: page(file), attributionRequired: true });

const commons = vi.mocked(creditsForRun);
const commonsSays = (answers: Record<string, ImageCredit>) => commons.mockResolvedValue(new Map(Object.entries(answers).map(([file, credit]) => [at(file), credit])));

/** The copy of Wikidata holds the person, with these images. */
const holds = (item: string, ...files: string[]) => pool.query(
  'INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2) ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity',
  [item, JSON.stringify({ claims: files.length ? { P18: files.map((value, n): CompactStatement => ({ id: `${item}$${n}`, value })) } : {} })],
);
const refresh = (dryRun = false) => refreshPortraits(makeProgress({}), { dryRun });
const portraits = async () => (await pool.query(
  'SELECT item, image_url, image_credit, statement, xmin::text AS version FROM person_portraits WHERE item = ANY($1) ORDER BY item', [PEOPLE],
)).rows;
const pictures = async () => Object.fromEntries((await portraits()).map(({ item, image_url }) => [item, image_url]));

async function place(id: number, source: number, lives: [item: string, acts: string[] | null][]): Promise<void> {
  await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Portraits (fixture)', ST_SetSRID(ST_MakePoint(-170.4, -1.2), 4326))", [id]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2`, [id, source, source === 14 ? `node/${id}` : `Q${id}`],
  );
  await pool.query("INSERT INTO experience_subject_lines (experience_id, line, via) VALUES ($1, 'commemorates', 'curator')", [id]);
  for (const [n, [item, acts]] of lives.entries()) {
    await pool.query(
      `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, source_id, read_from, acts, near)
       VALUES ($1, 'commemorates', $2, $3, $3, 11, 'curator', $4::varchar[], $5)`, [id, n + 1, item, acts, acts ? false : null],
    );
  }
  await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [id, regionId]);
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM person_portraits WHERE item = ANY($1)', [PEOPLE]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1)', [PEOPLE]);
}
const clearRegion = () => pool.query("DELETE FROM regions WHERE name = 'Portraits (fixture)'");

beforeAll(async () => {
  await clear();
  await clearRegion();
  regionId = (await pool.query<{ id: number }>(
    "INSERT INTO regions (world_view_id, name) SELECT MIN(id), 'Portraits (fixture)' FROM world_views RETURNING id",
  )).rows[0].id;
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  commons.mockReset();
  commonsSays({});
  await clear();
  await place(P.alone, 14, [[SCHUBERT, ['lived']]]);
  await place(P.shared, 14, [[SCHUBERT, []], [KAFKA, ['worked']]]);
  await place(P.monument, 6, [[LINCOLN, null]]);
  await holds(SCHUBERT, 'Schubert_grave.jpg', 'Schubert.jpg');
  await holds(KAFKA, 'Kafka.jpg');
  await holds(LINCOLN, 'Lincoln.jpg');
});

afterAll(async () => {
  await clear();
  await clearRegion();
  await pool.end();
});

describe('the portraits a run brings up to date (ADR-0313)', () => {
  it('holds one a person a place names in their life, with its credit and its statement, and none of a person only commemorated', async () => {
    commonsSays({ 'Schubert.jpg': by('W. A. Rieder', 'Schubert.jpg') });
    await refresh();
    expect(await portraits()).toMatchObject([
      { item: SCHUBERT, image_url: at('Schubert.jpg'), image_credit: by('W. A. Rieder', 'Schubert.jpg'), statement: `${SCHUBERT}$1` },
      // Commons said nothing of this one: its own page is the credit.
      { item: KAFKA, image_url: at('Kafka.jpg'), image_credit: onPage('Kafka.jpg'), statement: `${KAFKA}$0` },
    ]);
  });

  it('writes nothing where all is the same', async () => {
    await refresh();
    const before = await portraits();
    await refresh();
    expect(await portraits()).toEqual(before);
  });

  it('follows a picture that changed, and a credit read since', async () => {
    await refresh();
    await holds(SCHUBERT, 'Young_Schubert.jpg');
    commonsSays({ 'Kafka.jpg': by('Atelier Jacobi', 'Kafka.jpg') });
    await refresh();
    expect(await portraits()).toMatchObject([
      { image_url: at('Young_Schubert.jpg'), image_credit: onPage('Young_Schubert.jpg'), statement: `${SCHUBERT}$0` },
      { image_url: at('Kafka.jpg'), image_credit: by('Atelier Jacobi', 'Kafka.jpg') },
    ]);
  });

  it('keeps the credit it holds while Commons is silent', async () => {
    commonsSays({ 'Kafka.jpg': by('Atelier Jacobi', 'Kafka.jpg') });
    await refresh();
    const before = await portraits();
    commonsSays({});
    await refresh();
    expect(await portraits()).toEqual(before);
  });

  it('takes away the portrait of a person whose picture is gone from the copy, and not of one the copy does not hold', async () => {
    await refresh();
    await holds(SCHUBERT);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [KAFKA]);
    await refresh();
    expect(await pictures()).toEqual({ [KAFKA]: at('Kafka.jpg') });
  });

  it('takes away the portrait of a person no place names any more', async () => {
    await refresh();
    await pool.query('DELETE FROM experiences WHERE id = $1', [P.shared]);
    await refresh();
    expect(await pictures()).toEqual({ [SCHUBERT]: at('Schubert.jpg') });
  });

  it('keeps the portrait of a person a curator names while the run waits for Commons', async () => {
    await refresh();
    await pool.query('DELETE FROM experiences WHERE id = $1', [P.shared]);
    commons.mockImplementation(async () => {
      await place(P.shared, 14, [[KAFKA, ['lived']]]);
      return new Map();
    });
    await refresh();
    expect(await pictures()).toEqual({ [SCHUBERT]: at('Schubert.jpg'), [KAFKA]: at('Kafka.jpg') });
  });

  it('writes nothing in a dry run and asks Commons nothing', async () => {
    await refresh(true);
    expect(await portraits()).toEqual([]);
    expect(commons).not.toHaveBeenCalled();
  });

  it.each([
    ['a picture from elsewhere', 'https://example.org/x.jpg', onPage('X.jpg')],
    ['a file page', 'https://commons.wikimedia.org/wiki/File:X.jpg', onPage('X.jpg')],
    ['a credit that leads nowhere', at('X.jpg'), { ...onPage('X.jpg'), detailsUrl: null }],
  ])('refuses %s', async (_what, url, credit) => {
    await expect(pool.query(
      'INSERT INTO person_portraits (item, image_url, image_credit, statement) VALUES ($1, $2, $3, $4)', [KAFKA, url, JSON.stringify(credit), `${KAFKA}$0`],
    )).rejects.toThrow(/person_portraits_image_(url|credit)_check/);
  });
});

describe('the portraits a reader is sent (ADR-0313)', () => {
  const list = async (year?: number) => (await readRegionList({ regionId, includeChildren: true, limit: 100, offset: 0, caller: undefined, year })).list;
  const card = (id: number) => getExperience({ params: { id }, caller: undefined });

  it('come with the region\'s list once a person, without the file page a reader derives, and on no row', async () => {
    commonsSays({ 'Schubert.jpg': by('W. A. Rieder', 'Schubert.jpg') });
    await refresh();
    const read = await list();
    const credit: Partial<ImageCredit> = by('W. A. Rieder', 'Schubert.jpg');
    delete credit.detailsUrl;
    expect(read.portraits).toEqual({
      [SCHUBERT]: { image_url: at('Schubert.jpg'), image_credit: credit },
      [KAFKA]: { image_url: at('Kafka.jpg'), image_credit: { author: null, license: null, licenseUrl: null, attributionRequired: true } },
    });
    expect(JSON.stringify(read.experiences)).not.toContain('Schubert.jpg');
  });

  it('leave the list without the field where nobody has one', async () => {
    expect(await list()).not.toHaveProperty('portraits');
  });

  it('come with a list as of a past year', async () => {
    await refresh();
    expect(Object.keys((await list(1990)).portraits ?? {}).sort()).toEqual([SCHUBERT, KAFKA]);
  });

  it('come with each person on the place\'s card, and never with one it only commemorates', async () => {
    await refresh();
    await pool.query("INSERT INTO person_portraits (item, image_url, image_credit, statement) VALUES ($1, $2, $3, $4)",
      [LINCOLN, at('Lincoln.jpg'), JSON.stringify(onPage('Lincoln.jpg')), `${LINCOLN}$0`]);
    const shared = await card(P.shared);
    expect(shared.commemorates.map(({ qid, portrait }) => [qid, portrait])).toEqual([
      [SCHUBERT, { image_url: at('Schubert.jpg'), image_credit: onPage('Schubert.jpg') }],
      [KAFKA, { image_url: at('Kafka.jpg'), image_credit: onPage('Kafka.jpg') }],
    ]);
    expect((await card(P.monument)).commemorates[0]).not.toHaveProperty('portrait');
  });
});
