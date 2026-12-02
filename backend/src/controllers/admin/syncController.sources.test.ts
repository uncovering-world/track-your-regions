/**
 * Tests for the sources list the sync panel is built on.
 *
 * The rule worth pinning is about what this endpoint owes whom: the list is what it is
 * for, and the waiting counts are an addition to it. Three screens share this query and
 * read only `data`, so a failing count that rejected the request left an admin with a
 * heading, no sources, no Start Sync and no reason — while `null` costs three numbers
 * and says so.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

vi.mock('../experience/waitingCounts.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../experience/waitingCounts.js')>()),
  waitingCountsBySource: vi.fn(),
}));

import { pool } from '../../db/index.js';
import { waitingCountsBySource } from '../experience/waitingCounts.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { adminDeclaredRoutes } from '../../routes/adminDeclaredRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const getSourcesRoute = routeAt(adminDeclaredRoutes, '/sync/sources', 'get');
const reorderSourcesRoute = routeAt(adminDeclaredRoutes, '/sync/sources/reorder', 'put');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedCounts = waitingCountsBySource as unknown as ReturnType<typeof vi.fn>;

/** A source row as `getSources` selects it, with what the two below vary. */
function sourceRow(id: number, name: string, requiresCuration: boolean) {
  return {
    id, name, description: null, is_active: true, requires_curation: requiresCuration, wikidata_reader: 'live',
    last_run_at: new Date('2026-09-20T08:00:00Z'), last_run_status: 'success', display_priority: id,
    created_at: new Date('2026-01-01T00:00:00Z'),
    enter_sitelinks: null, stay_sitelinks: null, find_enter_sitelinks: null, find_stay_sitelinks: null,
  };
}

const SOURCES = [
  sourceRow(1, 'UNESCO World Heritage Sites', false),
  sourceRow(2, 'Art Museums', true),
];

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

describe('getSources', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedCounts.mockReset();
    mockedQuery.mockResolvedValue({ rows: SOURCES });
  });

  it('asks for the gate flag itself, not only for what is waiting under it', async () => {
    mockedCounts.mockResolvedValue(new Map());

    await answerRoute(getSourcesRoute, {} as never, makeRes() as never);

    // Asserted against the statement rather than the fixture: the mock answers `SOURCES`
    // whatever is selected, and `pool.query`'s rows are untyped on the way into the
    // response, so dropping the column from the SELECT list breaks nothing anywhere else
    // in the tree. It fails quietly and in the wrong direction — `checked={undefined}`
    // renders the switch off and the copy takes the ungated branch, so every gated source
    // would tell an admin its content reaches readers as soon as a run writes it.
    const [sql] = mockedQuery.mock.calls[0] as [string];
    expect(sql).toContain('requires_curation');
    // The same guard the writer is pinned on: the panel lists active sources, and the
    // switch it offers for an inactive one would answer 404.
    expect(sql).toContain('is_active = true');
    // And the fame line the source card edits (#753), pinned the same way and for the
    // same reason: the two numbers are read out of `api_config` under aliases nothing
    // downstream is typed on, so dropping either one from the SELECT breaks nothing
    // anywhere else — it renders as two empty fields on the card, which reads as "this
    // source keeps its line in code" and is a different claim about the source.
    expect(sql).toContain('enter_sitelinks');
    expect(sql).toContain('stay_sitelinks');
    // And the second pair, for a source with two doors: Archaeology admits the
    // site a traveller stands on and the famous find a museum holds, and a find
    // is written up in fewer languages than its museum, so the row carries a
    // lower finds line beside the main one (ADR-0058 decision 5). Absent from
    // the SELECT, the panel cannot tell a two-door source from a one-door one
    // and would offer an admin no way to move the line a run actually reads.
    expect(sql).toContain('find_enter_sitelinks');
    expect(sql).toContain('find_stay_sitelinks');
  });

  it('answers three zeros for a source the aggregate returned no row for', async () => {
    mockedCounts.mockResolvedValue(new Map([[2, { arrivals: 18, held: 1, contents: 3 }]]));
    const res = makeRes();

    await answerRoute(getSourcesRoute, {} as never, res as never);

    const [payload] = res.json.mock.calls[0] as [Array<{ id: number; waiting: unknown }>];
    // The aggregate groups, so a source with nothing waiting is absent from it rather
    // than present as zero — and absence means "counted, nothing there".
    expect(payload[0].waiting).toEqual({ arrivals: 0, held: 0, contents: 0 });
    expect(payload[1].waiting).toEqual({ arrivals: 18, held: 1, contents: 3 });
  });

  it('still answers the sources when the counts fail, with the counts as null', async () => {
    mockedCounts.mockRejectedValue(new Error('canceling statement due to statement timeout'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = makeRes();

    await answerRoute(getSourcesRoute, {} as never, res as never);

    const [payload] = res.json.mock.calls[0] as [Array<{ id: number; name: string; waiting: unknown }>];
    // Every source still there, with everything the panel needs to run and cancel a
    // sync. `null` rather than zeros, because a zero is a claim about the source and
    // nothing checked it — the same reason `heldLeftForReview` is nullable.
    expect(payload).toHaveLength(2);
    expect(payload[1].name).toBe('Art Museums');
    expect(payload[0].waiting).toBeNull();
    expect(payload[1].waiting).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

/**
 * The order the panel writes is one statement: no moment holds two sources at
 * one `display_priority`, and the trigger that re-copies the outline or line a
 * reorder moves (ADR-0232) runs once, on the whole order.
 */
describe('reorderSources', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValue({ rows: [], rowCount: 3 });
  });

  it('writes every position in one statement', async () => {
    const res = makeRes();

    // Public art first, then UNESCO, then the museums.
    await answerRoute(reorderSourcesRoute, { body: { sourceIds: [3, 1, 2] } } as never, res as never);

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(String(mockedQuery.mock.calls[0][0])).toMatch(/UPDATE experience_sources[\s\S]*WITH ORDINALITY/);
    expect(mockedQuery.mock.calls[0][1]).toEqual([[3, 1, 2]]);
    expect(res.json).toHaveBeenCalledWith({ success: true, order: [3, 1, 2] });
  });

  it('writes nothing before the input is known to be a list', async () => {
    // The route's schema refuses a body with no list before the handler runs.
    await expect(answerRoute(reorderSourcesRoute, { body: {} } as never, makeRes() as never)).rejects.toThrow();

    expect(mockedQuery).not.toHaveBeenCalled();
  });
});
