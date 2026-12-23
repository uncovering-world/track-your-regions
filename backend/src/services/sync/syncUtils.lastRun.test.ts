/**
 * Which run is a source's last (`lastLiveRunSql`), read from the log, so no
 * copy of it on the source has to agree.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { lastLiveRunSql } from './syncUtils.js';

describe('lastLiveRunSql', () => {
  it('reads the newest live run that closed, never a preview or one still going', () => {
    const sql = lastLiveRunSql('s').replace(/\s+/g, ' ');
    expect(sql).toContain("WHERE r.source_id = s.id AND r.mode = 'live' AND r.status <> 'running'");
    expect(sql).toContain('ORDER BY r.id DESC LIMIT 1');
  });
});
