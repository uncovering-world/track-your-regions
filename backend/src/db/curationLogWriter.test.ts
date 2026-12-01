import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { logCurationAct, logCurationActs, membershipRead } from './curationLogWriter.js';

/** A client that records what it is sent and answers one row. */
function fakeClient() {
  const sent: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      sent.push({ sql, params });
      return { rows: [{ id: 1, experience_id: params[0] }] };
    }),
  } as unknown as PoolClient;
  return { client, sent };
}

/** The columns sent, in the writer's order (`COLUMNS`). */
const COLUMN_ORDER = ['experience_id', 'curator_id', 'action', 'region_id', 'details', 'actor', 'record_id', 'kind_id',
  'reason_code', 'batch_id', 'sync_log_id'] as const;
const columnsSent = (params: unknown[]) => Object.fromEntries(COLUMN_ORDER.map((column, i) => [column, params[i]]));

describe('the curation log writer (#863, #2650)', () => {
  it('names the membership, its kind and the reason in columns of their own, and keeps details for what prints', async () => {
    const { client, sent } = fakeClient();
    await logCurationAct(client, {
      experienceId: 5, curatorId: 7, action: 'kept_out', regionId: 12,
      membership: { id: 40, kindId: 4 }, reasonCode: 'not-worth-a-visit', details: { note: 'a road bridge' },
    });

    expect(columnsSent(sent[0].params)).toEqual({
      experience_id: 5, curator_id: 7, actor: 'curator', action: 'kept_out', region_id: 12, record_id: 40, kind_id: 4,
      reason_code: 'not-worth-a-visit', batch_id: null, sync_log_id: null, details: JSON.stringify({ note: 'a road bridge' }),
    });
  });

  it('names the batch of an act one click made over many places', async () => {
    const { client, sent } = fakeClient();
    await logCurationAct(client, { experienceId: 5, curatorId: 7, action: 'published', batchId: '0d4b6c0e-0000-4000-8000-000000000001' });

    expect(columnsSent(sent[0].params)).toMatchObject({ batch_id: '0d4b6c0e-0000-4000-8000-000000000001', sync_log_id: null, details: null });
  });

  it('logs the catalogue as the actor of its own acts, and a run\'s refusal with its run', async () => {
    const { client, sent } = fakeClient();
    await logCurationAct(client, { experienceId: 5, curatorId: null, action: 'merged' });
    await logCurationActs(client, [{
      experienceId: 15393, curatorId: null, action: 'admission_changed', syncLogId: 1055, membership: { id: 501, kindId: 5 },
    }]);

    expect(columnsSent(sent[0].params)).toEqual({
      experience_id: 5, curator_id: null, actor: 'catalogue', action: 'merged', region_id: null, record_id: null, kind_id: null,
      reason_code: null, batch_id: null, sync_log_id: null, details: null,
    });
    expect(columnsSent(sent[1].params)).toMatchObject({
      experience_id: [15393], actor: ['catalogue'], action: ['admission_changed'], record_id: [501], kind_id: [5], sync_log_id: [1055],
    });
  });

  it('logs a publication as a curator\'s, or as a run\'s naming the run (#2682), and as nobody\'s else', async () => {
    const { client, sent } = fakeClient();
    await logCurationAct(client, { experienceId: 5, curatorId: 7, action: 'published' });
    await logCurationAct(client, { experienceId: 5, curatorId: null, action: 'published', syncLogId: 1049 });
    // @ts-expect-error -- the catalogue publishes only as a run, which it names.
    await logCurationAct(client, { experienceId: 5, curatorId: null, action: 'published' });
    // @ts-expect-error -- a run's refusal is never a curator's act.
    await logCurationAct(client, { experienceId: 5, curatorId: 7, action: 'admission_changed' });

    expect(columnsSent(sent[0].params)).toMatchObject({ actor: 'curator', curator_id: 7, sync_log_id: null });
    expect(columnsSent(sent[1].params)).toMatchObject({ actor: 'catalogue', curator_id: null, sync_log_id: 1049 });
  });

  it('records the region through the regions table, so one deleted since reads as none', async () => {
    const { client, sent } = fakeClient();
    await logCurationAct(client, { experienceId: 5, curatorId: 7, action: 'kept_out', regionId: 12 });
    await logCurationActs(client, [{ experienceId: 5, curatorId: 7, action: 'kept_out', regionId: 12 }]);

    expect(sent[0].sql).toContain('(SELECT r.id FROM regions r WHERE r.id = $4::int)');
    expect(sent[1].sql).toContain('(SELECT r.id FROM regions r WHERE r.id = t.region_id)');
  });

  it('writes several acts in one statement, and nothing for none', async () => {
    const { client, sent } = fakeClient();
    await logCurationActs(client, []);
    expect(sent).toHaveLength(0);

    await logCurationActs(client, [
      { experienceId: 5, curatorId: 7, action: 'part_added', regionId: 12, details: { wholeId: 5 } },
      { experienceId: 6, curatorId: 7, action: 'part_added', details: { wholeId: 5 } },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].sql).toContain('unnest(');
    expect(columnsSent(sent[0].params)).toMatchObject({
      experience_id: [5, 6], curator_id: [7, 7], action: ['part_added', 'part_added'], region_id: [12, null],
    });
    expect((sent[0].params[4] as string[]).map(details => JSON.parse(details))).toEqual([{ wholeId: 5 }, { wholeId: 5 }]);
  });

  it('reads a membership off a row only where both its id and its kind are there', () => {
    expect(membershipRead({ membership_id: 40, kind_id: 4 })).toEqual({ id: 40, kindId: 4 });
    expect(membershipRead({ membership_id: 40, kind_id: null })).toBeUndefined();
    expect(membershipRead(undefined)).toBeUndefined();
  });
});
