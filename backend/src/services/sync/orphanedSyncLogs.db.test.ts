import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { closeOrphanedSyncLogs, lastLiveRunSql } from './syncUtils.js';
import { ORPHANED_RUN_MARKER } from './syncLogMarkers.js';

/**
 * The startup sweep closes a run a dead process left `running` with how far it
 * got (#1131), executed against PostgreSQL: which rows the one statement
 * closes, and what a source's last run then reads (`lastLiveRunSql`), is what
 * only the real statements can say.
 *
 * Three sources, looked up by name, each with a run the restart killed:
 * - Art Museums: a live run 412 of 1,083 objects in, after a run that
 *   succeeded. Closed with its counts, and the source's last run reads `failed`.
 * - Public art: a preview killed while still collecting, after a live run that
 *   succeeded. Closed, and the source's last run is still the live one, since
 *   a preview synced nothing.
 * - UNESCO World Heritage Sites: a killed run with a live run after it that
 *   closed. Closed, and the source's last run is the newer one.
 *
 * The log ids are the spec's own, above any the sequence hands out here.
 */

const MUSEUMS_DONE = 9740;
const MUSEUMS_KILLED = 9741;
const PUBLIC_ART_DONE = 9739;
const PUBLIC_ART_PREVIEW = 9742;
const UNESCO_KILLED = 9743;
const UNESCO_NEWER = 9744;
const LOG_IDS = [PUBLIC_ART_DONE, MUSEUMS_DONE, MUSEUMS_KILLED, PUBLIC_ART_PREVIEW, UNESCO_KILLED, UNESCO_NEWER];
const SOURCE_NAMES = ['Art Museums', 'Public art', 'UNESCO World Heritage Sites'];
const EARLIER = '2026-09-01T10:00:00Z';

interface SourceState {
  id: number;
  name: string;
  /** The source's newest live run that closed: when, and how. */
  completed_at: Date | null;
  status: string | null;
}

interface LogState {
  status: string;
  completed_at: Date | null;
  error_details: unknown;
  phase: string | null;
  total_fetched: number;
  total_created: number;
  total_updated: number;
  progress_done: number | null;
}

const sourceId: Record<string, number> = {};

async function sources(): Promise<Record<string, SourceState>> {
  const { rows } = await pool.query<SourceState>(
    `SELECT s.id, s.name, last_run.completed_at, last_run.status
       FROM experience_sources s
       LEFT JOIN LATERAL ${lastLiveRunSql('s')} AS last_run ON true
      WHERE s.name = ANY($1::text[])`,
    [SOURCE_NAMES],
  );
  return Object.fromEntries(rows.map(row => [row.name, row]));
}

async function logOf(id: number): Promise<LogState> {
  const { rows } = await pool.query<LogState>(
    `SELECT status, completed_at, error_details, phase, total_fetched, total_created,
            total_updated, progress_done
       FROM experience_sync_logs WHERE id = $1`,
    [id],
  );
  return rows[0];
}

async function clearLogs(): Promise<void> {
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [LOG_IDS]);
}

beforeAll(async () => {
  await clearLogs();
  const found = Object.values(await sources());
  expect(found).toHaveLength(3);
  for (const row of found) sourceId[row.name] = row.id;

  await pool.query(
    `INSERT INTO experience_sync_logs
       (id, source_id, status, started_at, completed_at, mode, total_fetched, total_created,
        total_updated, phase, progress_done, progress_total, progress_at)
     VALUES
       ($10, $7, 'success', $9, $9, 'live', 640, 0, 0, 'processing', 640, 640, $9),
       ($1, $6, 'success', $9, $9, 'live', 1083, 5, 2, 'processing', 1083, 1083, $9),
       ($2, $6, 'running', NOW(), NULL, 'live', 0, 37, 12, 'processing', 412, 1083, NOW()),
       ($3, $7, 'running', NOW(), NULL, 'preview', 0, 0, 0, 'fetching', 0, NULL, NOW()),
       ($4, $8, 'running', NOW(), NULL, 'live', 0, 3, 0, 'processing', 40, 1248, NOW()),
       ($5, $8, 'success', NOW(), NOW(), 'live', 1248, 0, 0, 'processing', 1248, 1248, NOW())`,
    [MUSEUMS_DONE, MUSEUMS_KILLED, PUBLIC_ART_PREVIEW, UNESCO_KILLED, UNESCO_NEWER,
     sourceId['Art Museums'], sourceId['Public art'], sourceId['UNESCO World Heritage Sites'],
     EARLIER, PUBLIC_ART_DONE],
  );
});

afterAll(async () => {
  await clearLogs();
  await pool.end();
});

describe('closeOrphanedSyncLogs', () => {
  it('closes every run left running', async () => {
    const answer = await closeOrphanedSyncLogs();

    // At least the spec's three: the lane's database may hold a running row of
    // its own, which the sweep closes just the same.
    expect(answer.closed).toBeGreaterThanOrEqual(3);
    const { rows } = await pool.query(
      `SELECT id FROM experience_sync_logs WHERE id = ANY($1::int[]) AND status = 'running'`, [LOG_IDS],
    );
    expect(rows).toEqual([]);
  });

  it('keeps how far a killed run got, and closes it failed with the orphaned-run marker', async () => {
    const killed = await logOf(MUSEUMS_KILLED);

    expect(killed).toMatchObject({
      status: 'failed', phase: 'processing', total_fetched: 1083, total_created: 37, total_updated: 12,
      progress_done: 412, error_details: [ORPHANED_RUN_MARKER],
    });
    expect(killed.completed_at).not.toBeNull();
  });

  it('leaves a run that had closed as it was', async () => {
    expect(await logOf(MUSEUMS_DONE)).toMatchObject({
      status: 'success', total_fetched: 1083, total_created: 5, error_details: null,
    });
  });

  it('closes a preview killed while collecting with the total it had', async () => {
    expect(await logOf(PUBLIC_ART_PREVIEW)).toMatchObject({
      status: 'failed', phase: 'fetching', total_fetched: 0, error_details: [ORPHANED_RUN_MARKER],
    });
  });

  it('reads the killed live run as its source\'s last, with the verdict its row now carries', async () => {
    const [state, killed] = [(await sources())['Art Museums'], await logOf(MUSEUMS_KILLED)];

    expect(state.status).toBe('failed');
    expect(state.completed_at?.toISOString()).toBe(killed.completed_at?.toISOString());
  });

  it('never reads a killed preview as its source\'s last run: a preview synced nothing', async () => {
    const state = (await sources())['Public art'];

    expect(state.status).toBe('success');
    expect(state.completed_at?.toISOString()).toBe(new Date(EARLIER).toISOString());
  });

  it('reads a newer live run that closed after the killed one as its source\'s last', async () => {
    expect(await logOf(UNESCO_KILLED)).toMatchObject({ status: 'failed', total_fetched: 1248 });
    expect((await sources())['UNESCO World Heritage Sites'].status).toBe('success');
  });
});
