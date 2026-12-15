import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { museumSource } from './museumSyncService.js';
import { doorArrival } from './readershipDoor.js';
import type { CollectedMuseum, ProcessedContent, SyncProgress } from './types.js';
import type { SyncRunContext } from './syncContract.js';

/**
 * The readership door holds what it alone admits, whatever the source's gate
 * (ADR-0258, #3050), executed against PostgreSQL through the Art Museums run's
 * own writer: the upsert decides in SQL whether a new membership arrives
 * `pending` or published.
 *
 * Art Museums' gate is off, as a build from an empty database runs every
 * source. Kelvingrove arrives through Dalí's *Christ of Saint John of the
 * Cross*, under the line and read 188,706 times a year; the Musée d'Orsay
 * through Manet's *Olympia*, at the line. Each museum's work is written by the
 * run's own treasure writer. The ids are the fixture's own, deleted before and
 * after.
 */

const KELVINGROVE = 'Q9305101';
const ORSAY = 'Q9305102';
const CHRIST_OF_ST_JOHN = { qid: 'Q9305001', label: 'Christ of Saint John of the Cross' };
const OLYMPIA = { qid: 'Q9305002', label: 'Olympia' };

const painting = (work: { qid: string; label: string }, sitelinksCount: number, readIconic?: true): ProcessedContent => ({
  externalId: work.qid, name: work.label, treasureType: 'painting', artists: [], made: null, imageUrl: null,
  sitelinksCount, ...(readIconic ? { readIconic } : {}),
});

const museum = (qid: string, label: string, lat: number, lon: number, work: ProcessedContent): CollectedMuseum => ({
  qid,
  label,
  artworks: [work],
  details: {
    museumQid: qid, museumLabel: label, description: null, lat, lon,
    imageUrl: null, itemPictures: [], website: null, articleUrl: null,
  },
});

let artMuseums = 0;
let gated: boolean | null = null;
let log: number | null = null;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [[CHRIST_OF_ST_JOHN.qid, OLYMPIA.qid]]);
  await pool.query(
    `DELETE FROM experiences
      WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($1::text[]))`,
    [[KELVINGROVE, ORSAY]],
  );
}

/** How the run's own membership of a museum arrived. */
async function arrival(qid: string): Promise<{ curation_state: string; published: boolean; admission_code: string | null }> {
  const result = await pool.query<{ curation_state: string; published: boolean; admission_code: string | null }>(
    `SELECT curation_state, published_at IS NOT NULL AS published, admission_code
       FROM source_records WHERE source_id = $1 AND external_id = $2`,
    [artMuseums, qid],
  );
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

beforeEach(async () => {
  await clear();
  const source = await pool.query<{ id: number; requires_curation: boolean }>(
    "SELECT id, requires_curation FROM experience_sources WHERE name = 'Art Museums'",
  );
  artMuseums = source.rows[0].id;
  gated = source.rows[0].requires_curation;
  await pool.query('UPDATE experience_sources SET requires_curation = FALSE WHERE id = $1', [artMuseums]);
  log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [artMuseums],
  )).rows[0].id;
});

afterEach(async () => {
  if (gated !== null) await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [artMuseums, gated]);
  gated = null;
  await clear();
  if (log !== null) {
    await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
    await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
  }
  log = null;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a museum the readership door alone admits, under a source whose gate is off (ADR-0258)", () => {
  it('arrives held for a curator, with its question, while one the line admits is published', async () => {
    const run = museumSource(null, {});
    const progress = {} as SyncProgress;
    const context: SyncRunContext = {
      dryRun: false, syncLogId: log, onLocationsChanged: () => undefined, withdrawalSkippedReason: null,
    };

    await run.processItem({
      ...museum(KELVINGROVE, 'Kelvingrove Art Gallery and Museum', 55.8686, -4.2907, painting(CHRIST_OF_ST_JOHN, 20, true)),
      admittedFor: CHRIST_OF_ST_JOHN,
      ...doorArrival(CHRIST_OF_ST_JOHN, { views: 188_706, burst: false }),
    }, progress, context);
    await run.processItem({
      ...museum(ORSAY, "Musée d'Orsay", 48.86, 2.3266, painting(OLYMPIA, 60)),
      admittedFor: OLYMPIA,
    }, progress, context);

    expect(await arrival(KELVINGROVE)).toEqual({ curation_state: 'pending', published: false, admission_code: 'held-work' });
    expect(await arrival(ORSAY)).toEqual({ curation_state: 'auto', published: true, admission_code: null });
    // Each work hangs at its museum, the door's badged by its readers.
    const works = await pool.query<{ external_id: string; is_iconic: boolean; museum: string }>(
      `SELECT t.external_id, t.is_iconic, m.external_id AS museum
         FROM treasures t
         JOIN experience_treasures et ON et.treasure_id = t.id
         JOIN source_records m ON m.experience_id = et.experience_id AND m.source_id = $2
        WHERE t.external_id = ANY($1::text[])
        ORDER BY t.external_id`,
      [[CHRIST_OF_ST_JOHN.qid, OLYMPIA.qid], artMuseums],
    );
    expect(works.rows).toEqual([
      { external_id: CHRIST_OF_ST_JOHN.qid, is_iconic: true, museum: KELVINGROVE },
      { external_id: OLYMPIA.qid, is_iconic: true, museum: ORSAY },
    ]);
  });
});
