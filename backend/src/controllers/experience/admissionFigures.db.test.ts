import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { createSyncLog } from '../../services/sync/syncUtils.js';
import { keepWorldBars } from '../../services/sync/places/worldMemory.js';
import { readAdmissionFigures } from './admissionFigures.js';

/**
 * The figures a kind's rule weighed a membership by (#2650), executed against
 * PostgreSQL, on the two cards that show them:
 *
 * - Aqua Claudia, refused by Archaeology under every bar of run 1055's world
 *   tier: 24 editions and 45,185 readers against 34 and 147,700, no guide and
 *   no list naming it. Its figures are the ones the rule read, kept on its
 *   reason, not its fame as measured since.
 * - Turin Cathedral, arriving in Places of worship over run 1054's bars: 33
 *   editions and 89,050 readers against 16 and 48,299, beside the kind's
 *   median over the places readers are offered in it. The kind is filled with
 *   a thousand such places, enough for the median to be read over a kind
 *   rather than a handful, and few enough for the setup to fit its hook. The
 *   cost at the largest kind's size, about 8,700 places, is recorded on #2680.
 *
 * Ids and items are the fixture's own. Every row but the two runs is written
 * in one transaction the spec rolls back, so the places leave as they came,
 * with no cascade of deletes; the runs, written by the run's own helpers on
 * the pool, are deleted before and after.
 */

const AQUA_CLAUDIA = 9_870_001;
const TURIN = 9_870_002;
const FIRST_NEIGHBOUR = 9_871_001;
const NEIGHBOURS = 1_000;
const ADMIN = '00000000-0000-4000-8000-000000009870';
const CURATOR = '00000000-0000-4000-8000-000000009871';

let adminId = 0;
let curatorId = 0;
let archaeology = { id: 0, kind_id: 0 };
let worship = { id: 0, kind_id: 0 };
const logIds: number[] = [];
const memberships = { aqua: 0, turin: 0 };
let db: PoolClient;

async function sourceNamed(name: string): Promise<{ id: number; kind_id: number }> {
  return (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
}

async function clearRuns(): Promise<void> {
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logIds]);
}

/** A place and its membership in `source`'s kind, last seen by `logId`; the membership's id. */
async function membership(
  id: number, name: string, source: { id: number; kind_id: number }, logId: number,
  row: { admission: string; state: string; code?: string; evidence?: object },
): Promise<number> {
  await db.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location, wikipedia_url)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint(12.5, 41.9), 4326), $5)`,
    [id, source.id, `Q${id}`, name, `https://en.wikipedia.org/wiki/${name.replaceAll(' ', '_')}`],
  );
  return (await db.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, admission_code,
                                 admission_evidence, curation_state, tier, last_seen_sync_log_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'world', $9) RETURNING id`,
    [id, source.kind_id, source.id, `Q${id}`, row.admission, row.code ?? null, JSON.stringify(row.evidence ?? {}), row.state, logId],
  )).rows[0].id;
}

beforeAll(async () => {
  archaeology = await sourceNamed('Archaeology');
  worship = await sourceNamed('Places of worship');
  const archaeologyRun = await createSyncLog(archaeology.id, null, false);
  const worshipRun = await createSyncLog(worship.id, null, false);
  logIds.push(archaeologyRun, worshipRun);
  await keepWorldBars(archaeologyRun, { editions: 34, readers: 147_700, guidedReaders: 24_927, pool: 41_000, year: '2025-11 to 2026-10' });
  await keepWorldBars(worshipRun, { editions: 16, readers: 48_299, guidedReaders: 10_351, pool: 56_990, year: '2025-11 to 2026-10' });

  db = await pool.connect();
  await db.query('BEGIN');
  adminId = (await db.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  curatorId = (await db.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;

  memberships.aqua = await membership(AQUA_CLAUDIA, 'Aqua Claudia', archaeology, archaeologyRun, {
    admission: 'refused', state: 'auto', code: 'below-world-bars',
    evidence: { editions: 24, readers: 45_185, readersAsLastRead: false, guide: false, atlas: false, heritage: false, guidesAsLastRead: false },
  });
  // Its fame as measured since: the card shows what the rule read, not this.
  await db.query(
    `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at, guides_read_at)
     VALUES ($1, 50000, 0, 25, NOW(), NOW())`, [memberships.aqua],
  );
  memberships.turin = await membership(TURIN, 'Turin Cathedral', worship, worshipRun, { admission: 'admitted', state: 'pending' });
  await db.query(
    `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at, guides_read_at)
     VALUES ($1, 89050, 2, 33, NOW(), NOW())`, [memberships.turin],
  );

  // The kind, filled with places readers are offered.
  await db.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT i, $1, 'Q' || i, 'Chapel ' || i, ST_SetSRID(ST_MakePoint(7.68, 45.07), 4326)
       FROM generate_series($2::int, $3::int) AS i`,
    [worship.id, FIRST_NEIGHBOUR, FIRST_NEIGHBOUR + NEIGHBOURS - 1],
  );
  await db.query(
    `WITH placed AS (
       INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at, tier)
       SELECT i, $1, $2, 'Q' || i, 'admitted', 'auto', NOW(), 'world'
         FROM generate_series($3::int, $4::int) AS i
       RETURNING id
     )
     INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at)
     SELECT id, 11076, 0, 9, NOW() FROM placed`,
    [worship.kind_id, worship.id, FIRST_NEIGHBOUR, FIRST_NEIGHBOUR + NEIGHBOURS - 1],
  );
  await db.query('ANALYZE source_records');
  await db.query('ANALYZE membership_fame');
}, 120_000);

afterAll(async () => {
  if (db) {
    await db.query('ROLLBACK');
    db.release();
  }
  await clearRuns();
  await pool.end();
}, 60_000);

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);
const curator = () => ({ id: curatorId, role: 'curator' } as Express.User);

describe('the figures a kind\'s rule weighed a membership by', () => {
  it('reads a refusal under the bars at what the rule read, against its run\'s bars, with its marks', async () => {
    const figures = await readAdmissionFigures(db, memberships.aqua, admin());
    // Archaeology's median is whatever else the lane's database holds of the kind: not this spec's to say.
    expect({ ...figures, median: undefined }).toEqual({
      place: { editions: 24, readers: 45_185, guide: false, atlas: false, heritage: false },
      bars: { editions: 34, readers: 147_700, guidedReaders: 24_927, year: '2025-11 to 2026-10' },
      median: undefined,
      item: `Q${AQUA_CLAUDIA}`,
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Aqua_Claudia',
    });
  });

  it('reads an arrival at its fame as measured, against its run\'s bars and the kind\'s median', async () => {
    const figures = await readAdmissionFigures(db, memberships.turin, admin());
    expect(figures).toEqual({
      place: { editions: 33, readers: 89_050, guide: true, atlas: null, heritage: null },
      bars: { editions: 16, readers: 48_299, guidedReaders: 10_351, year: '2025-11 to 2026-10' },
      // The arrival itself is unread, so it is no place readers are offered and counts in no median.
      median: { editions: 9, readers: 11_076, places: expect.any(Number) },
      item: `Q${TURIN}`,
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Turin_Cathedral',
    });
    expect(figures?.median?.places).toBeGreaterThanOrEqual(NEIGHBOURS);
  });

  it('answers nothing for a place a curator out of scope may not be shown', async () => {
    // Aqua Claudia is refused, so no reader is offered it, and the curator holds no scope over it.
    expect(await readAdmissionFigures(db, memberships.aqua, curator())).toBeNull();
  });

  it('answers within a curator\'s click over a filled kind', async () => {
    const timings: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      await readAdmissionFigures(db, memberships.turin, admin());
      timings.push(performance.now() - started);
    }
    const best = Math.min(...timings);
    // A note for the reader of the log; the bound only catches a plan gone wrong, a timing on a shared runner being noise.
    console.info(`admission figures over ${NEIGHBOURS} places of worship: best ${best.toFixed(1)} ms of ${timings.map((t) => t.toFixed(1)).join(', ')}`);
    expect(best).toBeLessThan(1_000);
  });
});
