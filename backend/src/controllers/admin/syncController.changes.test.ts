/**
 * Tests for the changeset endpoint.
 *
 * The filters are the point: a run with 1200 rows of noise and 12 rows of
 * meaning is only useful if the 12 can be asked for.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import { hasChangeFieldSql } from '../../db/changeFields.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { adminDeclaredRoutes } from '../../routes/adminDeclaredRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const getSyncLogsRoute = routeAt(adminDeclaredRoutes, '/sync/logs', 'get');
const getSyncLogDetailsRoute = routeAt(adminDeclaredRoutes, '/sync/logs/:logId', 'get');
const getSyncLogChangesRoute = routeAt(adminDeclaredRoutes, '/sync/logs/:logId/changes', 'get');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

function makeReq(query: Record<string, string> = {}) {
  return { params: { logId: '9' }, query } as never;
}

const CHANGE_ROW = {
  id: '1',
  experience_id: 501,
  external_id: '156',
  name_snapshot: 'Serengeti National Park',
  change_type: 'updated',
  changed_fields: [{ field: 'heritage.danger', old: null, new: [{ from: { year: 2026, month: null, day: null }, ended: false, until: null }], significance: 'major', curatedConflict: false }],
  significance: 'major',
  contents: null,
  error: null,
};

/** A run as the log reads select it: bigint ids and counters arrive as the driver sends them. */
const LOG_ROW = {
  id: 9, source_id: 1, source_name: 'UNESCO World Heritage Sites',
  started_at: new Date('2026-09-20T08:00:00Z'), completed_at: new Date('2026-09-20T08:14:00Z'), status: 'success',
  total_fetched: 1248, total_created: 0, total_updated: 3, total_unchanged: 1245, total_missing: 0,
  total_curated_conflicts: 0, total_held: 0, total_filtered: 0, total_errors: 0, mode: 'live',
  detection_skipped_reason: null, withdrawal_skipped_reason: null, admission_sweep_skipped_reason: null, triggered_by: 1, triggered_by_name: 'admin',
  has_changeset: true, changeset_lost: false, stopped_by_restart: false, error_details: null,
  pass_log_id: null, pass_source_name: null, status_message: 'Complete: 0 created, 3 updated',
};

describe('sync log queries', () => {
  it('flags runs that predate change provenance', async () => {
    // After slice 1 any run that changed something also wrote a changeset, so
    // its absence beside a non-zero count is what marks the older meaning of
    // total_updated — which ADR-0020 requires the card to state.
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });

    await answerRoute(getSyncLogsRoute, { query: {} } as never, makeRes() as never);

    expect(String(mockedQuery.mock.calls[0][0])).toContain('AS has_changeset');
  });

  it('says whether the changeset insert threw, from the marker the run leaves', async () => {
    // has_changeset alone reads a lost record as an old run and a partial
    // landing as a whole one; the marker is what the orchestrator stamps when
    // records existed and did not land, and both admin surfaces read it.
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ count: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [LOG_ROW] });

    await answerRoute(getSyncLogsRoute, { query: {} } as never, makeRes() as never);
    await answerRoute(getSyncLogDetailsRoute, makeReq(), makeRes() as never);

    for (const call of [mockedQuery.mock.calls[0][0], mockedQuery.mock.calls[2][0]]) {
      expect(String(call)).toContain('AS changeset_lost');
      expect(String(call)).toContain('{"externalId":"changeset"}');
    }
  });

  it('says whether a restart stopped the run, from the marker the startup sweep leaves', async () => {
    // A killed run's counters are real and its changeset never left memory:
    // read off has_changeset alone, the card would call it a run from before
    // change provenance (#1131).
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [{ ...LOG_ROW, status: 'failed', stopped_by_restart: true }] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ count: '1' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ ...LOG_ROW, status: 'failed', stopped_by_restart: true }] });
    const list = makeRes();
    const detail = makeRes();

    await answerRoute(getSyncLogsRoute, { query: {} } as never, list as never);
    await answerRoute(getSyncLogDetailsRoute, makeReq(), detail as never);

    for (const call of [mockedQuery.mock.calls[0][0], mockedQuery.mock.calls[2][0]]) {
      expect(String(call)).toContain('AS stopped_by_restart');
      expect(String(call)).toContain('"error":"Server restarted while sync was running"');
    }
    expect(list.json.mock.calls[0][0].logs[0].stopped_by_restart).toBe(true);
    expect(detail.json.mock.calls[0][0].stopped_by_restart).toBe(true);
  });

  it.each([
    ['success', 'Complete: 0 created, 3 updated'],
    ['partial', 'Complete: 0 created, 3 updated'],
    ['failed', null],
    ['cancelled', null],
    ['running', null],
  ])('says a %s run\'s closing line only where the run completed (#3556)', async (status, line) => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [{ ...LOG_ROW, status }] });
    const detail = makeRes();

    await answerRoute(getSyncLogDetailsRoute, makeReq(), detail as never);

    expect(detail.json.mock.calls[0][0].closing_line).toBe(line);
  });
});

describe('getSyncLogChanges', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it('returns the changes for a run with a total', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '1' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [CHANGE_ROW] });
    const res = makeRes();

    await answerRoute(getSyncLogChangesRoute, makeReq(), res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      changes: [CHANGE_ROW],
      total: 1,
    }));
  });

  it('filters by change type', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ type: 'missing' }), makeRes() as never);

    const [sql, params] = mockedQuery.mock.calls[0];
    expect(String(sql)).toContain('change_type = ');
    expect(params).toContain('missing');
  });

  it('filters to significant changes only', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ significance: 'major' }), makeRes() as never);

    const params = mockedQuery.mock.calls[0][1] as unknown[];
    expect(params).toContain('major');
  });

  it('never interpolates the filters into the SQL text', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ type: 'missing', significance: 'major' }), makeRes() as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).not.toContain('missing');
    expect(sql).not.toContain('major');
  });

  it('treats significantOnly=false as off, not as any-non-empty-string', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ significantOnly: 'false' }), makeRes() as never);

    const countSql = String(mockedQuery.mock.calls[0][0]);
    expect(countSql).not.toContain("change_type <> 'updated'");
    // The conflict term travels with the other three: a copy that escaped the
    // `if` would turn the unfiltered view into conflicts only. The count
    // statement, since the rows statement ranks by the same term in its ORDER BY
    // whether or not the filter is on.
    expect(countSql).not.toContain('curatedConflict');
  });

  it('keeps created, missing and failed rows under the significant filter', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ significantOnly: 'true' }), makeRes() as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    // Filtering on significance alone would hide every row that has none
    expect(sql).toContain("change_type <> 'updated'");
  });

  it('keeps a row whose contents moved beside a minor edit, and hands it back', async () => {
    const contentsRow = {
      id: '7', experience_id: 96, external_id: '1239', name_snapshot: 'Berlin Modernism Housing Estates',
      change_type: 'updated', significance: 'minor',
      changed_fields: [{ field: 'nameLocal.en', old: 'a', new: 'b', significance: 'minor' }],
      contents: { locations: { added: [{ name: 'Waldsiedlung Zehlendorf', ref: '1239-006' }], withdrawn: [], returned: [] } },
      error: null,
    };
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '1' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [contentsRow] });
    const res = makeRes();

    await answerRoute(getSyncLogChangesRoute, makeReq({ significantOnly: 'true' }), res as never);

    // `significance` weighs field changes only, so a run that rewrote one minor field
    // *and* added a component lands as `updated`/`minor` — dropped by the other two
    // terms, and that row is the only record anywhere that the component arrived.
    //
    // Both queries, because they are two statements built from one `where`: asserting
    // the count alone leaves a rows query that could lose the term, and the response
    // would then be a total with nothing under it. And the row is asserted as
    // *returned*, since the `contents` projection is what carries the news — dropping
    // it from the SELECT would keep this filter working and still say nothing.
    expect(String(mockedQuery.mock.calls[0][0])).toContain('contents IS NOT NULL');
    const rowsSql = String(mockedQuery.mock.calls[1][0]);
    expect(rowsSql).toContain('contents IS NOT NULL');
    // The *projection*, sliced off before the WHERE: a `toContain('contents')` over the
    // whole statement is satisfied by the filter term this test also asserts, so
    // dropping `contents` from the SELECT would leave it green — and the mock hands the
    // row back whatever the query asked for, which is the other half of that trap.
    expect(rowsSql.slice(0, rowsSql.indexOf('FROM experience_sync_changes')))
      .toContain('contents');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      total: 1,
      changes: [expect.objectContaining({
        change_type: 'updated',
        contents: contentsRow.contents,
      })],
    }));
  });

  it('keeps a held row under the significant filter, whatever its significance', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq({ significantOnly: 'true' }), makeRes() as never);

    const sql = String(mockedQuery.mock.calls[0][0]);
    // A held row is a proposal waiting on a curator (#519), and most of them are
    // minor field edits — a reworded description the gate kept out. It survives
    // this filter only because the filter is a denylist naming one type, so the
    // guard is that nothing else is excluded: `AND change_type <> 'held'` would
    // read as a harmless tightening and empty the default view of every waiting
    // decision. #516 is already on file because this same clause hides a row
    // class, which is what makes it the likeliest place to regress in silence.
    expect(sql.match(/change_type <>/g)).toHaveLength(1);
    expect(sql).not.toMatch(/change_type NOT IN/);
    // And the filter must stay a denylist rather than becoming a list of the
    // types worth showing, which would omit whichever type is added next.
    expect(sql).not.toMatch(/change_type IN \(/);
  });

  it('keeps an updated row where the source ran into a curator\'s claim, whatever its significance', async () => {
    // The filed case (#516): the run refused a claimed `metadata.website` and rewrote
    // `nameLocal.en` on the same row. Both fields weigh 'minor', the applied one makes
    // the row `updated`, and the first three terms of the filter drop it — the one row
    // in the run where a machine and a person disagreed. Not a counter beside the
    // claim: `sitelinksCount` is sync-owned and reported nowhere (#571).
    const conflictRow = {
      id: '11', experience_id: 6184, external_id: 'Q19675', name_snapshot: 'Louvre',
      change_type: 'updated', significance: 'minor',
      changed_fields: [
        { field: 'nameLocal.en', old: 'Musée du Louvre', new: 'Louvre', significance: 'minor', curatedConflict: false, held: false },
        { field: 'metadata.website', old: 'https://www.louvre.fr/en', new: 'https://www.louvre.fr/zh-hans', significance: 'minor', curatedConflict: true, held: false },
      ],
      contents: null,
      error: null,
    };
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '1' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [conflictRow] });
    const res = makeRes();

    await answerRoute(getSyncLogChangesRoute, makeReq({ significantOnly: 'true' }), res as never);

    // The field-row test (`curated_conflict`) is the shape the queue and both
    // verdict endpoints read the flag with, so the report and the curator's card
    // agree on what a conflict is. Both statements, for the reason the
    // contents test gives: a count with no rows under it.
    const term = hasChangeFieldSql('experience_sync_changes', 'cf.curated_conflict');
    expect(String(mockedQuery.mock.calls[0][0])).toContain(term);
    const rowsSql = String(mockedQuery.mock.calls[1][0]);
    expect(rowsSql.slice(0, rowsSql.indexOf('ORDER BY CASE'))).toContain(term);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      total: 1,
      changes: [expect.objectContaining({ change_type: 'updated', significance: 'minor' })],
    }));
  });

  it('ranks major changes first, then everything that is not a routine edit', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq(), makeRes() as never);

    // A plain DESC would put NULL-significance rows first; DESC NULLS LAST would
    // bury created and missing rows behind every minor field edit. Neither is
    // the order someone opening a run is looking for.
    const sql = String(mockedQuery.mock.calls[1][0]);
    expect(sql).toContain("WHEN significance = 'major' THEN 0");
    expect(sql).toContain("WHEN change_type <> 'updated' THEN 1");
    // A refused claim on an otherwise routine edit sits with the conflict rows, not
    // among the minor edits it would otherwise be filed under (#516).
    expect(sql).toContain(`WHEN ${hasChangeFieldSql('experience_sync_changes', 'cf.curated_conflict')} THEN 1`);
  });

  it('scopes every query to the requested run', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ total: '0' }] });
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await answerRoute(getSyncLogChangesRoute, makeReq(), makeRes() as never);

    for (const call of mockedQuery.mock.calls) {
      expect(String(call[0])).toContain('sync_log_id = $1');
      expect((call[1] as unknown[])[0]).toBe(9);
    }
  });
});
