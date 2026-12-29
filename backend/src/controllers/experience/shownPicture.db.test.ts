import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { catalogueAssertions } from '../admin/dataAssertions/catalogueAssertions.js';
import { getExperienceTreasures } from './experienceTreasureController.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import type { HeldCopy, ProcessedContent } from '../../services/sync/types.js';
import { upsertVenueTreasures } from '../../services/sync/museum/treasureWriter.js';

/**
 * A museum shows its own copy of a print (#1733): the run's write of a link and
 * a reader's list of the museum's works, against PostgreSQL.
 */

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
const own = { picture: file('own'), of: 'own', author: 'Rijksmuseum', shared: file('shared') };

describe('a museum\'s own copy of a print', () => {
  it('shows its own picture under its own photographer, and the shared one said to be another copy\'s where it has none', async () => {
    expect(await run({ item: null, imageUrl: file('own') })).toEqual(own);
    expect(await run({ item: null, imageUrl: null })).toEqual({ ...shared, of: 'another' });
    expect(await run(null)).toEqual({ ...shared, of: undefined });
  });

  it('stays as it is on a run of a kind that does not ask, and keeps its credit where Commons does not answer', async () => {
    await run({ item: 'Q28797984', imageUrl: file('own') });
    expect(await run(undefined)).toEqual(own);
    expect(await run({ item: 'Q28797984', imageUrl: file('own') }, new Map())).toEqual(own);
  });

  it('shows no picture that is no Commons file', async () => {
    expect(await run({ item: null, imageUrl: 'https://example.org/wave.jpg' })).toEqual({ ...shared, of: 'another' });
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
