/**
 * `annotateClosedSyncLog` marks a run that has already closed: its status and
 * its error details, and nothing else. A source's last run is read from the
 * log (`lastLiveRunSql`), so no copy of it on the source has to agree.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../db/index.js';
import { annotateClosedSyncLog, lastLiveRunSql } from './syncUtils.js';

const mockedPoolQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

const DETAILS = [{ step: 'region assignment', error: 'timed out' }];

beforeEach(() => {
  mockedPoolQuery.mockReset().mockResolvedValue({ rows: [], rowCount: 1 });
});

describe('annotateClosedSyncLog', () => {
  it('marks the log alone, in one statement', async () => {
    await annotateClosedSyncLog(91, 'failed', DETAILS);

    expect(mockedPoolQuery).toHaveBeenCalledOnce();
    const [sql, params] = mockedPoolQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toBe('UPDATE experience_sync_logs SET status = $2, error_details = $3 WHERE id = $1');
    expect(params).toEqual([91, 'failed', JSON.stringify(DETAILS)]);
  });
});

describe('lastLiveRunSql', () => {
  it('reads the newest live run that closed, never a preview or one still going', () => {
    const sql = lastLiveRunSql('s').replace(/\s+/g, ' ');
    expect(sql).toContain("WHERE r.source_id = s.id AND r.mode = 'live' AND r.status <> 'running'");
    expect(sql).toContain('ORDER BY r.id DESC LIMIT 1');
  });
});
