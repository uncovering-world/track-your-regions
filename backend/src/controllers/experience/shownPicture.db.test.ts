import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { catalogueAssertions } from '../admin/dataAssertions/catalogueAssertions.js';
import { takeBackEdit } from './editTakeBackController.js';
import { editWork } from './workEditController.js';
import { editWorkBodySchema } from '../../types/workSchemas.js';
import { getExperienceTreasures } from './experienceTreasureController.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import type { HeldCopy, ProcessedContent } from '../../services/sync/types.js';
import { writeCopies } from '../../services/sync/museum/linkCopies.js';
import { upsertVenueTreasures } from '../../services/sync/museum/treasureWriter.js';

/**
 * A museum shows its own copy of a print (#1733): the run's write of a link and
 * a reader's list of the museum's works, against PostgreSQL.
 */

vi.mock('../../services/sync/imageCredit.js', async (original) => ({
  ...await original<object>(), creditForOneImage: vi.fn(async () => ({ author: 'Asked of Commons', license: 'CC0', detailsUrl: null })),
}));

const MUSEUM = 9640;
const WAVE = 'Q9640-wave';
const file = (name: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const by = (author: string): ImageCredit => ({ author, license: 'CC BY 4.0', licenseUrl: null, detailsUrl: null });
const CREDITS = new Map([[file('shared'), by('Library')], [file('own'), by('Rijksmuseum')]]);

let source = 0;
const logs: number[] = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WAVE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [MUSEUM]);
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

async function run(copy: HeldCopy | null | undefined, fetched: Map<string, ImageCredit> = CREDITS) {
  const wave: ProcessedContent = {
    externalId: WAVE, name: 'The Great Wave', treasureType: 'woodblock print', artists: ['Hokusai'], made: null,
    imageUrl: file('shared'), sitelinksCount: 60, ...(copy === undefined ? {} : { copy }),
  };
  const { rows: [log] } = await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [source],
  );
  logs.push(log.id);
  await upsertVenueTreasures(MUSEUM, [wave], { fetched, stored: new Map() }, { syncLogId: log.id, withdrawalSkippedReason: null, sourceId: source }, []);
  const { treasures: [work] } = await getExperienceTreasures({ params: { id: MUSEUM }, caller: undefined });
  return { picture: work.image_url, of: work.pictured_copy, author: work.image_credit?.author, shared: work.shared_picture?.image_url };
}

beforeEach(async () => {
  await clear();
  source = (await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Art Museums'`)).rows[0].id;
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Rijksmuseum', ST_SetSRID(ST_MakePoint(4.88, 52.36), 4326))`, [MUSEUM]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state)
     SELECT $1, s.kind_id, s.id, 'Q9640', 'admitted', 'verified' FROM experience_sources s WHERE s.id = $2`, [MUSEUM, source],
  );
});
afterAll(async () => { await clear(); await pool.end(); });

const shared = { picture: file('shared'), author: 'Library', shared: undefined };
const another = { ...shared, of: 'another', shared: file('shared') };
const own = { picture: file('own'), of: 'own', author: 'Rijksmuseum', shared: file('shared') };

describe('a museum\'s own copy of a print', () => {
  it('shows its own picture under its own photographer, and the shared one said to be another copy\'s where it has none', async () => {
    expect(await run({ item: null, imageUrl: file('own') })).toEqual(own);
    expect(await run({ item: null, imageUrl: null })).toEqual(another);
    expect(await run(null)).toEqual({ ...shared, of: undefined });
  });

  it('stays as it is on a run of a kind that does not ask, and keeps its credit where Commons does not answer', async () => {
    await run({ item: 'Q28797984', imageUrl: file('own') });
    expect(await run(undefined)).toEqual(own);
    expect(await run({ item: 'Q28797984', imageUrl: file('own') }, new Map())).toEqual(own);
  });

  it('shows no picture that is no Commons file', async () => {
    expect(await run({ item: null, imageUrl: 'https://example.org/wave.jpg' })).toEqual(another);
  });

  it('is among the catalogue\'s picture checks: one with nobody credited, and one on a host we may not show', async () => {
    await run({ item: null, imageUrl: file('own') });
    const holders = async (id: string) => {
      const { rows } = await pool.query<{ holder: string; row_name: string }>(catalogueAssertions.find((each) => each.id === id)!.sql);
      return rows.filter((row) => row.holder === 'copy').map((row) => row.row_name);
    };
    await pool.query('UPDATE experience_treasures SET copy_image_credit = NULL WHERE experience_id = $1', [MUSEUM]);
    expect(await holders('picture-with-nobody-credited')).toEqual(['The Great Wave']);
    await pool.query(`UPDATE experience_treasures SET copy_image_url = 'https://example.org/wave.jpg' WHERE experience_id = $1`, [MUSEUM]);
    expect([await holders('picture-with-nobody-credited'), await holders('picture-the-product-may-not-show')]).toEqual([[], ['The Great Wave']]);
  });
});

describe('a curator\'s choice for one museum\'s copy (#3823)', () => {
  let curator: Express.User;
  beforeEach(async () => {
    curator = (await pool.query(`INSERT INTO users (uuid, email, role, display_name) VALUES ('00000000-0000-4000-8000-000000009640', 'copy-9640@test.invalid', 'admin', 'Kim') RETURNING id, uuid, email, role`)).rows[0];
  });
  afterEach(async () => {
    await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [MUSEUM]);
    await pool.query('DELETE FROM users WHERE id = $1', [curator.id]);
  });
  const workId = async () => (await pool.query<{ id: number }>('SELECT id FROM treasures WHERE external_id = $1', [WAVE])).rows[0].id;
  const choose = async (copyImageUrl: string) =>
    editWork({ params: { id: MUSEUM, treasureId: await workId() }, body: editWorkBodySchema.parse({ copyImageUrl }), caller: curator });
  const chosen = { picture: file('chosen'), of: 'own', author: 'Asked of Commons', shared: file('shared') };

  it('stays through a run that names another picture, and the work\'s own picture is untouched', async () => {
    await run({ item: null, imageUrl: null });
    expect(await choose(file('chosen'))).toMatchObject({ claimed: ['copy_image_url'], copyImageCredit: { author: 'Asked of Commons' } });
    expect(await run({ item: 'Q28797984', imageUrl: file('own') })).toEqual(chosen);
    const { rows } = await pool.query('SELECT image_url, curated_fields FROM treasures WHERE external_id = $1', [WAVE]);
    expect(rows).toEqual([{ image_url: file('shared'), curated_fields: [] }]);
  });

  it('takes a wrong picture away for good, until the edit is taken back', async () => {
    await run({ item: null, imageUrl: file('own') });
    await choose('');
    expect(await run({ item: null, imageUrl: file('own') })).toEqual(another);
    const { rows: [edit] } = await pool.query<{ id: number }>('SELECT id FROM experience_curation_log WHERE experience_id = $1 ORDER BY id DESC LIMIT 1', [MUSEUM]);
    await takeBackEdit({ params: { id: MUSEUM, logId: edit.id }, caller: curator });
    expect(await run({ item: null, imageUrl: file('own') })).toEqual(own);
  });

  it('is not overwritten by a run that read the link before the curator saved', async () => {
    await run({ item: null, imageUrl: null });
    const id = await workId();
    let asked = 0;
    const db = { query: async (...args: Parameters<typeof pool.query>) => {
      if (++asked === 2) await choose(file('chosen'));
      return pool.query(...args);
    } } as unknown as Parameters<typeof writeCopies>[0];
    await writeCopies(db, MUSEUM, new Map([[id, { item: null, imageUrl: file('own') }]]), CREDITS);
    expect(asked).toBe(2);
    expect(await run(undefined)).toEqual(chosen);
  });

  it('is said on the work, and offered where no museum has a picture of it', async () => {
    await run({ item: null, imageUrl: null });
    await choose('');
    await pool.query('UPDATE treasures SET image_url = NULL WHERE external_id = $1', [WAVE]);
    const { treasures: [work] } = await getExperienceTreasures({ params: { id: MUSEUM }, caller: undefined });
    expect(work).toMatchObject({ curated_fields: ['copy_image_url'], shared_picture: { image_url: null } });
  });

  it('is refused for a work that is one original', async () => {
    await run(null);
    await expect(choose(file('chosen'))).rejects.toMatchObject({ statusCode: 409 });
  });
});
