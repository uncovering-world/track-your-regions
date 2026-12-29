import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { updateSyncLog, writeClosingLine, writePaidQuestions } from '../../services/sync/syncUtils.js';
import { getSyncLogDetails, getSyncLogs } from './syncController.js';

/**
 * The run history reads a pass as one run (ADR-0132), against PostgreSQL.
 *
 * A Public Art pass starts at 10:00 and its second source's run at 10:10;
 * a World Heritage run starts between them, at 10:05. Read newest first by
 * start, the World Heritage run would split the pass. Every run is dated in
 * 2099, so the history's newest rows are these, whatever other specs leave.
 */

const DAY = '2099-01-01';
const ids: Record<'first' | 'between' | 'second', number> = { first: 0, between: 0, second: 0 };

async function clear(): Promise<void> {
  await pool.query(`DELETE FROM experience_sync_logs WHERE started_at >= $1::timestamptz AND started_at < $1::timestamptz + interval '1 day'`, [DAY]);
}

async function run(sourceId: number, at: string, passLogId: number | null = null): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, completed_at, mode, pass_log_id)
     VALUES ($1, 'success', $2::timestamptz, $2::timestamptz + interval '2 minutes', 'preview', $3) RETURNING id`,
    [sourceId, `${DAY}T${at}:00Z`, passLogId],
  );
  return row.rows[0].id;
}

beforeEach(async () => {
  await clear();
  ids.first = await run(3, '10:00');
  ids.between = await run(1, '10:05');
  // The pass's second source, Monuments & memorials (#1807).
  ids.second = await run(6, '10:10', ids.first);
});

afterAll(async () => {
  await clear();
});

describe('the run history', () => {
  it('keeps a pass\'s runs together, in the order they ran, under the pass\'s start', async () => {
    const { logs } = await getSyncLogs({ query: { limit: 10, offset: 0 } as never });
    const mine = logs.filter((log) => Object.values(ids).includes(log.id));

    expect(mine.map((log) => log.id)).toEqual([ids.between, ids.first, ids.second]);
  });

  it('names the first run of a later run\'s pass, and its source', async () => {
    const { logs } = await getSyncLogs({ query: { limit: 10, offset: 0 } as never });
    const second = logs.find((log) => log.id === ids.second);
    const first = logs.find((log) => log.id === ids.first);

    expect(second).toMatchObject({ pass_log_id: ids.first, pass_source_name: 'Public art' });
    expect(first).toMatchObject({ pass_log_id: null, pass_source_name: null });
  });

  it('gives the closing line of a run that completed, and none for one that was cancelled (#3556)', async () => {
    await pool.query("UPDATE experience_sync_logs SET status = 'cancelled', status_message = 'Cancelling...' WHERE id = $1", [ids.between]);
    await writeClosingLine(ids.second, 'Complete: 0 created; answered 85 near pairs');
    await writeClosingLine(ids.between, 'Sync cancelled.; answered 85 near pairs');

    const { logs } = await getSyncLogs({ query: { limit: 10, offset: 0 } as never });
    const line = (id: number) => logs.find((log) => log.id === id)?.closing_line;

    expect(line(ids.second)).toBe('Complete: 0 created; answered 85 near pairs');
    expect(line(ids.between)).toBeNull();
    // A cancelled run's row keeps the line it closed on.
    const { rows } = await pool.query('SELECT status_message FROM experience_sync_logs WHERE id = $1', [ids.between]);
    expect(rows[0].status_message).toBe('Cancelling...');
  });

  it('gives what a run asked and paid, the most first, and nothing for a run from before it was kept (#3439)', async () => {
    const stats = { fetched: 0, created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0 };
    await updateSyncLog(ids.first, 'success', {
      ...stats,
      liveRequests: { total: 52, share: 50, stopped: true, byHost: { 'en.wikipedia.org': 2, 'commons.wikimedia.org': 50 } },
      paidQuestions: { 'jev-1.16.0': { calls: 9, usd: 0.0004 } },
    });
    // The run's own cost, before the steps after it add theirs.
    expect((await getSyncLogDetails({ params: { logId: ids.first } })).paid_questions).toEqual([{ model: 'jev-1.16.0', calls: 9, usd: 0.0004 }]);
    await writePaidQuestions(ids.first, { 'jev-1.16.0': { calls: 9, usd: 0.0004 }, 'gpt-a': { calls: 1, usd: 0.2 } });

    expect(await getSyncLogDetails({ params: { logId: ids.first } })).toMatchObject({
      live_requests: {
        total: 52, share: 50, stopped: true,
        by_host: [{ host: 'commons.wikimedia.org', requests: 50 }, { host: 'en.wikipedia.org', requests: 2 }],
      },
      paid_questions: [{ model: 'gpt-a', calls: 1, usd: 0.2 }, { model: 'jev-1.16.0', calls: 9, usd: 0.0004 }],
    });
    expect(await getSyncLogDetails({ params: { logId: ids.between } })).toMatchObject({ live_requests: null, paid_questions: null });
    // A row no writer could close: a restart's sweep closes it later, and it keeps no cost.
    const open = await pool.query<{ id: number }>(
      "INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES (3, 'running', $1, 'preview') RETURNING id", [`${DAY}T10:15:00Z`]);
    await writePaidQuestions(open.rows[0].id, { 'gpt-a': { calls: 1, usd: 0.2 } });
    const { rows } = await pool.query('SELECT paid_questions FROM experience_sync_logs WHERE id = $1', [open.rows[0].id]);
    expect(rows[0].paid_questions).toBeNull();
  });
});
