import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { insertChange, type SpecField } from '../../testSupport/changes.js';
import { indexOfWhatIsStored } from './unescoSyncService.js';

/**
 * A held clear as the run records it: its entry holds a json null, and UNESCO's
 * view then reports no value. The stored read finds what the clear was read
 * from, so a run Wikidata does not answer proposes it again with that reading
 * (#2695).
 */

const PLACE = 9826;
const WHC = '99826';
const READ = { door: 'wikidata', of: 'Q9826001', statement: 'P18', readAt: '2026-12-05' };
const ARTICLE_READ = { ...READ, statement: 'sitelink' };
const PICTURE = 'https://commons.wikimedia.org/wiki/Special:FilePath/Held%20clear%20fixture.jpg';

let syncLog = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  if (syncLog) await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [syncLog]);
  syncLog = 0;
}

async function heldRun(fields: SpecField[]): Promise<void> {
  syncLog = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES (1, 'success', NOW()) RETURNING id`,
  )).rows[0].id;
  await insertChange(pool, { syncLogId: syncLog, experienceId: PLACE, externalId: WHC, changeType: 'held', fields });
  await pool.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE experience_id = $1', [PLACE, syncLog]);
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location, image_url)
     VALUES ($1, 'Held clear (fixture)', ST_SetSRID(ST_MakePoint(4.36, 43.84), 4326), $2)`,
    [PLACE, PICTURE],
  );
  // The view reports no picture and no article: the run's proposal to clear both waits on a curator.
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at,
                                 reported_image_url, reported_wikipedia_url)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', 'verified', NOW(), NULL, NULL FROM experience_sources s WHERE s.id = 1`,
    [PLACE, WHC],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the stored read of a held clear', () => {
  it('keeps what a held clear of the picture and the article was read from', async () => {
    await heldRun([
      { field: 'imageUrl', old: PICTURE, new: null, significance: 'minor', held: true, evidence: READ },
      { field: 'metadata.wikipediaUrl', old: 'https://en.wikipedia.org/wiki/X', new: null, significance: 'minor', held: true, evidence: ARTICLE_READ },
    ]);

    const { readings } = await indexOfWhatIsStored();
    expect(readings.get(WHC)).toEqual({
      imageUrl: { of: 'Q9826001', statement: 'P18', readAt: '2026-12-05' },
      'metadata.imageCredit': { of: 'Q9826001', statement: 'P18', readAt: '2026-12-05' },
      'metadata.wikipediaUrl': { of: 'Q9826001', statement: 'sitelink', readAt: '2026-12-05' },
    });
  });

  it('takes no reading from a held proposal of a value the view does not report', async () => {
    await heldRun([{ field: 'imageUrl', old: null, new: PICTURE, significance: 'minor', held: true, evidence: READ }]);

    const { readings } = await indexOfWhatIsStored();
    expect(readings.has(WHC)).toBe(false);
  });
});
