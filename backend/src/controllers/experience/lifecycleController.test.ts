/**
 * Tests for curator lifecycle decisions.
 *
 * The rules worth pinning are the ones a reader cannot infer from the column
 * names: every verdict clears `missing_since` (including "false alarm", which
 * changes nothing else), a region-scoped curator may only act on experiences
 * their scope reaches, and an override that un-refuses a gated arrival publishes
 * what arrived under it. The accept-source path moved out with its handler
 * (#526) — see `acceptSourceController.test.ts`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  // Mirrors the real one, returning the rollback's own failure — which is
  // what `client.release()` needs to destroy a client carrying an open
  // transaction. A stub that swallowed it would make that untestable.
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

// Mocked as a module rather than through the pool: placement opens its own
// transaction on its own connection, so driving it through the fake client
// would prove nothing about whether it ran off this one — the same reason
// `publishController.test.ts` mocks it this way.
vi.mock('../../services/sync/regionAssignmentService.js', () => ({
  worldViewsWithGeometry: vi.fn(async () => [1, 4]),
  assignRegionsForExperiences: vi.fn(async () => 3),
}));

// The pairing an override that publishes asks for (#1800), mocked for the same reason.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 1, wholeCatalogue: false, open: 0, fromWikidata: 0 })),
}));

import { pool } from '../../db/index.js';
import { OBJECT_LOCK } from '../../db/locks.js';
import { assignRegionsForExperiences } from '../../services/sync/regionAssignmentService.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { CLEAR_ICONIC } from '../../services/sync/admission.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';
import { answerStateUnderLock } from './lifecycleController.js';

/** The declared routes these specs answer through (ADR-0071). */
const postState = routeAt(experienceCurationRoutes, '/:id/state', 'post');
const postAdmission = routeAt(experienceCurationRoutes, '/:id/admission', 'post');

/** A put-back as every surface sends it: with the reason the curator picked (#863). */
const PUT_BACK = { decision: 'override', reasonCode: 'missing-from-rule' } as const;

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
const mockedPlace = assignRegionsForExperiences as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

const CURATOR = { id: 7, role: 'curator' as const };
const ADMIN = { id: 1, role: 'admin' as const };

/**
 * Captures what a transaction ran, so assertions can read the statements.
 *
 * Serves `setExperienceState` only — `setExperienceAdmission` has its own
 * `refusedClient` below, and the two locked reads select different columns.
 *
 * `state` is the place as this handler finds it under its `FOR UPDATE`: the
 * row the lock reads, and `gone`, which is read in a statement after it. The
 * default is a realistic one on purpose: the handler compares those three axes
 * with what the card claimed to be showing, so a mock without them would let a
 * test pass while the handler wrote NULL into an axis nobody decided. Nothing
 * else belongs in the row — a column this read does not select is padding that
 * reads as a constraint.
 */
function makeClient(state?: Record<string, unknown>) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const { gone = false, ...row } = state ?? {};
  return {
    queries,
    client: {
      // The row type is declared rather than inferred: one test overrides this
      // implementation to make ROLLBACK throw, and an inferred shape would pin
      // that override to whatever columns the default happens to carry.
      query: vi.fn(async (sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> => {
        queries.push({ sql, params: params ?? [] });
        if (sql.includes(OBJECT_LOCK)) {
          return { rows: [{
            source_membership: 'present',
            missing_since: new Date('2026-08-03T10:00:00Z'),
            ...row,
          }] };
        }
        if (sql.includes('AS gone FROM experiences')) return { rows: [{ gone }] };
        if (sql.includes('array_agg(el.id)')) return { rows: [{ points: [21, 22], works: [31] }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    },
  };
}

describe('setExperienceState', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedConnect.mockReset();
  });

  it('refuses a call that decides nothing, before anything is read', async () => {
    await expect(answerRoute(postState,
      { user: CURATOR, params: { id: '5' }, body: { expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never)).rejects.toThrow('Pass membership, gone, or both');
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('answers 404 for an experience that does not exist', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(postState, 
      { user: CURATOR, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('404s a row deleted between the existence check and the lock', async () => {
    // The two reads are on different connections and a moment apart. Before
    // the verdict lived under its own lock (#852) this fell back to the
    // pool's snapshot and wrote an UPDATE that matched nothing, answering 200.
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const client = { query: vi.fn(async () => ({ rows: [] })), release: vi.fn() };
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(404);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE experiences'), expect.anything());
  });

  it('refuses a curator whose scope does not reach the experience', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ unrestricted: false, scoped_region_id: null }] });
    const res = makeRes();

    await answerRoute(postState, 
      { user: CURATOR, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('clears missing_since on every verdict, including a false alarm', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    mockedConnect.mockResolvedValue(client);

    // "present" over an already-present row: the source hiccupped, nothing moved
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'present', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    // The flag is each membership's (ADR-0084), so the verdict clears it on
    // every membership of the place; the place's own copy follows from them.
    const update = queries.find(q => q.sql.includes('UPDATE source_records'));
    expect(update?.sql).toContain('missing_since = NULL');
    expect(update?.sql).toContain('WHERE m.experience_id = $1');
    // A false alarm leaves a kind a curator already answered former alone (#1264).
    expect(update?.params).toEqual([5, 'present', true]);
    expect(update?.sql).toContain("NOT $3 OR m.source_membership = 'present'");
    // And a kind whose list is kept outside the catalogue answers through its
    // listings, which the schema derives the column from (#2648).
    expect(update?.sql).toContain('THEN m.source_membership ELSE $2 END');
    // The place's flag follows from its memberships, and a false alarm moves no standing period.
    expect(queries.some(q => q.sql.includes('UPDATE experiences'))).toBe(false);
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods'))).toBe(false);
  });

  it('ends a World Heritage listing on the day the curator chose, rather than writing the column', async () => {
    // Liverpool – Maritime Mercantile City, delisted on 21 July 2021: the card
    // offers Wikidata's day, and the former writes the listing the schema
    // derives `source_membership` from (#2648).
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    const answered = client.query.getMockImplementation()!;
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => (
      sql.includes('UPDATE source_records m') ? (queries.push({ sql, params: params ?? [] }), { rows: [{ id: 31, kept: true }] }) : answered(sql, params)
    ));
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postState, { user: ADMIN, params: { id: '5' }, body: {
      membership: 'former', listingEnded: { year: 2021, month: 7, day: 21 },
      expected: { membership: 'present', gone: false, flagged: true },
    } } as never, makeRes() as never);

    const listing = queries.find(q => q.sql.includes('INSERT INTO record_listings'));
    const [row] = JSON.parse(String(listing?.params[1]));
    expect(listing?.params[0]).toBe(31);
    expect(row).toMatchObject({ ended: true, until_year: 2021, until_month: 7, until_day: 21, ending: 'delisted', decided_by: 1 });
  });

  it('refuses a listing end without a former', async () => {
    await expect(answerRoute(postState, { user: ADMIN, params: { id: '5' }, body: {
      membership: 'present', listingEnded: null, expected: { membership: 'present', gone: false, flagged: true },
    } } as never, makeRes() as never)).rejects.toThrow('A listing ends only with a former verdict');
  });

  it('records both decisions when one call carries both axes', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', gone: true, reasonCode: 'missing-from-rule', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    const actions = queries
      .filter(q => q.sql.includes('experience_curation_log'))
      .map(q => q.params[2]);
    expect(actions).toEqual(['marked_former', 'marked_lost']);
  });

  it('refuses a decision made about a state that is no longer stored', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    // Another curator answered `former` between this card being drawn and clicked
    const { client, queries } = makeClient({ source_membership: 'former', gone: false });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { gone: true, reasonCode: 'missing-from-rule', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    // Writing here would take `source_membership` from a row this curator
    // never saw — and, on the mirror case, revert the verdict outright
    expect(res.status).toHaveBeenCalledWith(409);
    expect(queries.some(q => q.sql.includes('UPDATE experiences'))).toBe(false);
  });

  it('refuses a card whose question a later run withdrew', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    // The source listed the object again, so the upsert cleared the flag and
    // left both axes exactly as the card rendered them
    const { client, queries } = makeClient({ source_membership: 'present', gone: false, missing_since: null });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    // Taking it would record as delisted an object the source currently
    // lists, and no detection predicate would ever raise it again
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('Someone else answered'),
    }));
    expect(queries.some(q => q.sql.includes('UPDATE experiences'))).toBe(false);
  });

  it('allows a correction made with the current state in view', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'former', gone: false }] });
    // No flag: this is a decided row, reached from a view that shows it
    const { client, queries } = makeClient({ source_membership: 'former', gone: false, missing_since: null });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'present', expected: { membership: 'former', gone: false, flagged: false } } } as never,
      res as never,
    );

    // Refusing every decided row would make `former` and `lost` terminal:
    // detection re-flags neither, so a mis-click could never be taken back
    const actions = queries.filter(q => q.sql.includes('experience_curation_log')).map(q => q.params[2]);
    expect(actions).toEqual(['state_restored']);
    expect(res.status).not.toHaveBeenCalledWith(409);
  });

  it('takes the lock before writing the verdict', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient({ source_membership: 'present', gone: false });
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    expect(queries[0].sql).toBe('BEGIN');
    expect(queries[1].sql).toContain(OBJECT_LOCK);
    expect(queries.findIndex(q => q.sql.includes('UPDATE source_records'))).toBeGreaterThan(1);
  });

  it('writes lost as the curator\'s end of the place\'s standing, under the lock', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient({ source_membership: 'present', gone: false });
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postState,
      { user: ADMIN, params: { id: '5' }, body: { gone: true, reasonCode: 'missing-from-rule', note: 'Breached on 6 June 2023', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    // The Kakhovka Dam with no period held: one that ended, its dates not
    // known, written whole as the curator's (source 11), with who decided.
    const lock = queries.findIndex(q => q.sql.includes(OBJECT_LOCK));
    const write = queries.findIndex(q => q.sql.includes('INSERT INTO place_periods'));
    expect(write).toBeGreaterThan(lock);
    const [placeId, rows, sourceId, decidedBy] = queries[write].params;
    expect([placeId, sourceId, decidedBy]).toEqual([5, 11, ADMIN.id]);
    expect(JSON.parse(rows as string)).toEqual([expect.objectContaining({ says: 'stood', from_year: null, ended: true, until_year: null })]);
    expect(queries.some(q => q.sql.includes('UPDATE experiences'))).toBe(false);
    const log = queries.find(q => q.sql.includes('experience_curation_log'));
    expect(log?.params[2]).toBe('marked_lost');
    expect(JSON.parse(log?.params[4] as string)).toMatchObject({
      gone: { old: false, new: true }, note: 'Breached on 6 June 2023', reasonCode: 'missing-from-rule',
    });
  });

  it('reads whether the place is gone in a statement after the lock, never in the lock statement', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    // Another curator's lost committed while this answer waited on the lock.
    const { client, queries } = makeClient({ source_membership: 'present', gone: true });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState,
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    // The lock statement reads the row alone; a subquery there would see the
    // standing periods as they were before the lock was granted.
    const lock = queries.findIndex(q => q.sql.includes(OBJECT_LOCK));
    expect(queries[lock].sql).not.toContain('place_periods');
    expect(queries.findIndex(q => q.sql.includes('AS gone FROM experiences'))).toBeGreaterThan(lock);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('asks why of a verdict that moves whether the place is gone, and of no other (#863)', () => {
    const expected = { membership: 'present', gone: false, flagged: true };
    const parse = (body: object) => postState.body!.safeParse({ expected, ...body }).success;
    // Nelson's Pillar, which the gone rule missed, and Ponte Santa Trinita, rebuilt after 1944.
    expect(parse({ gone: true })).toBe(false);
    expect(parse({ gone: true, reasonCode: 'rebuilt' })).toBe(false);
    expect(parse({ gone: true, reasonCode: 'missing-from-rule' })).toBe(true);
    expect(parse({ gone: false })).toBe(false);
    expect(parse({ gone: false, reasonCode: 'missing-from-rule' })).toBe(false);
    expect(parse({ gone: false, reasonCode: 'rebuilt' })).toBe(true);
    expect(parse({ membership: 'former' })).toBe(true);
    expect(parse({ membership: 'former', reasonCode: 'other' })).toBe(false);
  });

  it('refuses a gone verdict sent without a reason past the schema, as a batch would', async () => {
    const { client, queries } = makeClient({ source_membership: 'present', gone: false });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerStateUnderLock(5, ADMIN.id, null, {
      gone: true, expected: { membership: 'present', gone: false, flagged: true },
    });

    expect(outcome.refusal).toMatchObject({ status: 400, error: expect.stringContaining('needs a reason') });
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods'))).toBe(false);
    expect(queries.some(q => q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
  });

  it('keeps the reason off a delisting decided beside the gone verdict', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postState,
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', gone: true, reasonCode: 'missing-from-rule', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    const logs = queries.filter(q => q.sql.includes('experience_curation_log'));
    const reasonOf = (action: string) => JSON.parse(logs.find(q => q.params[2] === action)?.params[4] as string).reasonCode;
    expect(reasonOf('marked_lost')).toBe('missing-from-rule');
    expect(reasonOf('marked_former')).toBeUndefined();
  });

  it('refuses a verdict another curator already recorded', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    // Both curators had the same flagged card open; the other clicked first
    const { client, queries } = makeClient({ source_membership: 'present', gone: true, missing_since: null });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { gone: true, reasonCode: 'missing-from-rule', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    // Logging the fallback here would enter this curator as having dismissed
    // the flag as a false alarm, which is the opposite of what they said
    expect(res.status).toHaveBeenCalledWith(409);
    expect(queries.some(q => q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
  });

  it('still records a false alarm the curator did assert', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient({ source_membership: 'present', gone: false });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    // Nothing moves here either, but saying "it never went anywhere" is a
    // verdict, and it is the one that clears the flag
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'present', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    const actions = queries.filter(q => q.sql.includes('experience_curation_log')).map(q => q.params[2]);
    expect(actions).toEqual(['missing_dismissed']);
    expect(res.status).not.toHaveBeenCalledWith(409);
  });

  it('refuses a stale verdict that would undo another curator\'s answer', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    // A answered `former`, which cleared the flag. B's card predates that.
    const { client, queries } = makeClient({ source_membership: 'former', gone: false, missing_since: null });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    // "False alarm" over a recorded `former` is a real transition, so no check
    // on the verdict alone catches it: only comparing what B was looking at
    // with what is stored does
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'present', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(409);
    expect(queries.some(q => q.sql.includes('UPDATE experiences'))).toBe(false);
  });

  it('refuses a decision on a question that was never open', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient({ missing_since: null });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    // The caller describes the row exactly as it is — unflagged — so the
    // `expected` comparison passes and this reaches the branch beyond it.
    // Asserting the message, not just the status, is what keeps the two 409s
    // apart: with `flagged: true` here the test would pass on the wrong gate.
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'present', expected: { membership: 'present', gone: false, flagged: false } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('not waiting on a decision'),
    }));
    expect(queries.some(q => q.sql.includes('experience_curation_log'))).toBe(false);
  });

  it('reaches the same verdict from the other axis', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    mockedConnect.mockResolvedValue(client);

    // `gone: false` on an extant row is the same assertion made about
    // the other axis: nothing moved, and the curator said so
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { gone: false, reasonCode: 'never-gone', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    );

    const actions = queries.filter(q => q.sql.includes('experience_curation_log')).map(q => q.params[2]);
    expect(actions).toEqual(['missing_dismissed']);
  });

  it('destroys the client when a refusal path cannot roll back either', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    client.query.mockImplementation(async (sql: string) => {
      queries.push({ sql, params: [] });
      if (sql === 'ROLLBACK') throw new Error('rollback failed too');
      if (sql.includes(OBJECT_LOCK)) {
        return { rows: [{ curated_fields: [], source_membership: 'former', gone: false, missing_since: null }] };
      }
      return { rows: [] };
    });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    // A 409 leaves through `finally` like everything else, so dropping the
    // helper's result here pools a client whose transaction never closed
    await answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(409);
    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it('destroys a client whose rollback also failed, rather than pooling it', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    client.query.mockImplementation(async (sql: string) => {
      queries.push({ sql, params: [] });
      if (sql === 'ROLLBACK') throw new Error('rollback failed too');
      if (sql.includes('experience_curation_log')) throw new Error('log write failed');
      if (sql.includes(OBJECT_LOCK)) {
        return { rows: [{ curated_fields: [], source_membership: 'present', gone: false, missing_since: new Date('2026-08-03T10:00:00Z') }] };
      }
      return { rows: [] };
    });
    mockedConnect.mockResolvedValue(client);

    await expect(answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    )).rejects.toThrow('log write failed');

    // pg-pool keeps a released client unless the argument is truthy or the
    // connection has already gone unqueryable, so one whose ROLLBACK failed
    // while the socket still works would rejoin the pool mid-transaction
    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it('rolls back rather than leaving a decision half-written', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1, source_membership: 'present', gone: false }] });
    const { client, queries } = makeClient();
    client.query.mockImplementation(async (sql: string) => {
      queries.push({ sql, params: [] });
      if (sql.includes('experience_curation_log')) throw new Error('log write failed');
      // The flag has to be standing or the handler refuses before it writes
      if (sql.includes(OBJECT_LOCK)) {
        return { rows: [{
          curated_fields: [],
          source_membership: 'present',
          gone: false,
          missing_since: new Date('2026-08-03T10:00:00Z'),
        }] };
      }
      return { rows: [] };
    });
    mockedConnect.mockResolvedValue(client);

    await expect(answerRoute(postState, 
      { user: ADMIN, params: { id: '5' }, body: { membership: 'former', expected: { membership: 'present', gone: false, flagged: true } } } as never,
      makeRes() as never,
    )).rejects.toThrow('log write failed');

    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
    expect(client.release).toHaveBeenCalled();
  });
});

describe('setExperienceAdmission', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedConnect.mockReset();
    mockedPlace.mockClear();
    mockedPlace.mockResolvedValue(3);
    vi.mocked(drainPairing).mockClear();
  });

  /** The row lookup and the scope check both run on the pool before the lock. */
  function poolAnswers(sourceId = 2) {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 5, source_id: sourceId }] })
      .mockResolvedValueOnce({ rows: [{ unrestricted: true, scoped_region_id: null }] });
  }

  /** A locked row, refused and unanswered unless the test says otherwise. */
  function refusedClient(overrides: Record<string, unknown> = {}, rowCounts: Record<string, number> = {}) {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    return {
      queries,
      client: {
        query: vi.fn(async (sql: string, params?: unknown[]) => {
          queries.push({ sql, params: params ?? [] });
          // The lock, in a statement of its own, then the read (`db/locks.ts`).
          if (sql.includes(OBJECT_LOCK)) return { rows: [{ id: 5 }] };
          // The rows the put-back arrival's section drew (#1290, contentsReached).
          if (sql.includes('array_agg(el.id)')) return { rows: [{ points: [21, 22], works: [31] }] };
          if (sql.includes('m.id AS membership_id')) {
            return { rows: [{
              // The refused membership the click answers (#822); its id is
              // what the verdict is written against.
              membership_id: 77,
              admission: 'refused',
              admission_reason: 'not an art museum',
              curated_fields: [],
              // The common refused row: already visible before the rule caught
              // it, not a fresh gated arrival. Tests exercising the `pending`
              // publish path override this explicitly.
              curation_state: 'auto',
              ...overrides,
            }] };
          }
          const counted = Object.entries(rowCounts).find(([fragment]) => sql.includes(fragment));
          return { rows: [], rowCount: counted ? counted[1] : 0 };
        }),
        release: vi.fn(),
      },
    };
  }

  it('puts an overridden row back and pins it against the next run', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[1]).toBe('admitted');
    expect(JSON.parse(String(update.params[3]))).toContain('admission');
    // This row was already `auto` — visible before the rule caught it — so
    // putting it back publishes nothing; see the `pending` cases below for the
    // publish path itself.
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ experienceId: 5, admission: 'admitted', published: false }));
  });

  it('puts a row back for now, unpinned, where the curator chose not to remember it (#1368)', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission,
      { params: { id: '5' }, user: ADMIN, body: { ...PUT_BACK, remember: false } } as never,
      makeRes() as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[1]).toBe('admitted');
    expect(JSON.parse(String(update.params[3]))).not.toContain('admission');
    const log = queries.find(q => q.sql.includes('INSERT INTO experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4]))).toMatchObject({ pinned: false });
  });

  it('keeps the reason a put-back gives in its log entry (#863)', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission,
      { params: { id: '5' }, user: ADMIN, body: { ...PUT_BACK, reasonCode: 'other', note: 'a chapel the rule read as a ruin' } } as never,
      makeRes() as never);

    const log = queries.find(q => q.sql.includes('INSERT INTO experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4])))
      .toMatchObject({ reasonCode: 'other', note: 'a chapel the rule read as a ruin' });
  });

  it('names the region the curator has open as the log entry\'s, and the scope\'s where none is sent (#863)', async () => {
    // The membership's source, then `loggedRegion` asking whether the place lies
    // in the open region; an admin's scope covers it without a read.
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 5, source_id: 2 }] })
      .mockResolvedValueOnce({ rows: [{ placed: true }] });
    const opened = refusedClient();
    mockedConnect.mockResolvedValue(opened.client);
    await answerRoute(postAdmission,
      { params: { id: '5' }, user: ADMIN, body: { ...PUT_BACK, regionId: 2481 } } as never, makeRes() as never);
    expect(opened.queries.find(q => q.sql.includes('INSERT INTO experience_curation_log'))!.params[3]).toBe(2481);

    poolAnswers();
    const none = refusedClient();
    mockedConnect.mockResolvedValue(none.client);
    await answerRoute(postAdmission, { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, makeRes() as never);
    expect(none.queries.find(q => q.sql.includes('INSERT INTO experience_curation_log'))!.params[3]).toBeNull();
  });

  it('refuses a put-back that gives no reason, or a refusal\'s, before anything is read', () => {
    // Every surface that puts a place back asks why; a request without one is
    // not an act the log can be tuned from.
    expect(() => postAdmission.body!.parse({ decision: 'override' })).toThrow();
    expect(() => postAdmission.body!.parse({ decision: 'override', reasonCode: 'not-worth-a-visit' })).toThrow();
    expect(postAdmission.body!.parse(PUT_BACK)).toEqual(PUT_BACK);
  });

  it('takes a confirmation with no reason, and refuses one with an addition\'s', () => {
    // "Keep out" agrees with the rule and asks nothing.
    expect(postAdmission.body!.parse({ decision: 'confirm' })).toEqual({ decision: 'confirm' });
    expect(() => postAdmission.body!.parse({ decision: 'confirm', reasonCode: 'missing-from-rule' })).toThrow();
  });

  it('pins a confirmation whatever the request says about remembering', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission,
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm', remember: false } } as never,
      makeRes() as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(JSON.parse(String(update.params[3]))).toContain('admission');
  });

  it('leaves a confirmed row refused, and pins that too', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never,
      makeRes() as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[1]).toBe('refused');
    // Pinned either way: a curator who looked at the thing outranks the rule in
    // both directions, so a later run must not re-admit a confirmed row.
    expect(JSON.parse(String(update.params[3]))).toContain('admission');
  });

  it('drops the must-see flag with a confirmed refusal, through the run\'s own fragment', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never,
      makeRes() as never);

    // The pin this statement writes is what keeps every later run off the row,
    // so whatever the flag holds after it is what it holds for good (#760).
    // The same fragment the run's two refusal writes use, so a curator's pin on
    // `is_iconic` is honoured here exactly as it is there.
    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(collapse(update.sql)).toContain(collapse(CLEAR_ICONIC));
  });

  it('leaves the must-see flag where the refusal put it when a row is put back', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never,
      makeRes() as never);

    // An admitted museum without the badge is a legitimate state (ADR-0045
    // decision 5); what the badge should mean beyond works-first admission is
    // #603's question, not this endpoint's.
    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.sql).not.toContain('is_iconic');
  });

  it('keeps the reason on a confirmed row and drops it from an overridden one', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never,
      makeRes() as never);

    // The refused set is the list the archaeology kind gets built from, so
    // the rule's objection has to survive being agreed with.
    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[2]).toBe('not an art museum');
  });

  it('drops the reason from a row put back, where it has stopped being true', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never,
      makeRes() as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[2]).toBeNull();
  });

  it('logs which way the curator went', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never,
      makeRes() as never);

    const log = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(log.params[2]).toBe('admission_overridden');
  });

  it('overriding a refused pending row publishes it, in the same statement', async () => {
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'pending' });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.sql).toContain(`curation_state = 'verified'`);
    expect(update.sql).toContain('published_at = COALESCE(published_at, NOW())');
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ experienceId: 5, admission: 'admitted', published: true }));

    const log = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4]))).toMatchObject({ published: true });
    // A place a reader can newly see is paired with near places again (#1950).
    expect(vi.mocked(drainPairing)).toHaveBeenCalledTimes(1);
  });

  it('also publishes the arrival\'s pending locations and treasure links, and reports the counts', async () => {
    // Un-refusing an arrival is a publication (ADR-0025 § 4.5): the object and
    // everything that arrived under it, or the museum comes back with no pin
    // and no works, which is the list-versus-map disagreement this codebase
    // treats as the serious kind.
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'pending' }, {
      'UPDATE experience_locations SET curation_state': 2,
      'UPDATE experience_treasures': 12,
      'UPDATE treasures': 12,
    });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      locationsPublished: 2, treasureLinksPublished: 12, treasuresPublished: 12,
    }));
    const log = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4]))).toMatchObject({
      locations: 2, treasureLinks: 12, treasures: 12,
    });
  });

  it('releases a withdrawal the arrival\'s publish uncovers, and re-places the object', async () => {
    // Nothing about a row being refused stops a later sync run deferring a
    // withdrawal on one of its locations — the same reachable case
    // `publishController.ts`'s own publish answers, and this override reaches
    // it through the same shared unit.
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'pending' }, {
      'UPDATE experience_locations SET curation_state': 1,
      'SET missing_since = NOW()': 1,
    });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ withdrawalsReleased: 1 }));
    const log = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4]))).toMatchObject({ withdrawalsReleased: 1 });
    // After the COMMIT and off this client — placement opens a transaction of
    // its own, so mocking it through the fake client would prove nothing about
    // whether it ran off this one.
    expect(mockedPlace).toHaveBeenCalledWith([5], 1);
    expect(mockedPlace).toHaveBeenCalledWith([5], 4);
  });

  it('does not place the object when nothing was withdrawn', async () => {
    // "Publish places" reads as the obvious symmetry and is wrong: placing
    // every arrival on override would delete and reinsert region rows for no
    // change at all.
    poolAnswers();
    const { client } = refusedClient({ curation_state: 'pending' }, {
      'UPDATE experience_locations SET curation_state': 1,
    });
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, makeRes() as never);

    expect(mockedPlace).not.toHaveBeenCalled();
  });

  it('reports placementFailed when the re-place after a release does not land', async () => {
    poolAnswers();
    const { client } = refusedClient({ curation_state: 'pending' }, {
      'UPDATE experience_locations SET curation_state': 1,
      'SET missing_since = NOW()': 1,
    });
    mockedConnect.mockResolvedValue(client);
    mockedPlace.mockRejectedValueOnce(new Error('world view 1 is busy'));
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    // The publication itself still landed — a curator whose click did land
    // must not be told it failed because a follow-up step did.
    expect(res.status).not.toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ placementFailed: true }));
  });

  it('overriding a refused auto row changes neither curation_state nor published_at, and publishes no content', async () => {
    // It was already visible before the rule refused it — nothing about this
    // verdict says anyone has now read it, so not one of its content rows may
    // move even if some of them happen to be `pending` on their own (ADR-0025:
    // a container can stay `auto`/`verified` while a specific point or work
    // under it is still unread).
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'auto' }, {
      // Configured so that, if the gate below were ever removed, this test
      // would still catch it: a non-zero count here means the statement ran
      // and wrote something, not merely that it matched nothing.
      'UPDATE experience_locations SET curation_state': 1,
      'UPDATE experience_treasures': 1,
      'UPDATE treasures': 1,
    });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.sql).not.toContain('curation_state');
    expect(update.sql).not.toContain('published_at');
    // Not just zero counts — no content statement fires at all, so a row with
    // pending content of its own is not swept up by an unrelated admission
    // verdict.
    expect(queries.some(q => q.sql.includes('UPDATE experience_locations'))).toBe(false);
    expect(queries.some(q => q.sql.includes('UPDATE experience_treasures'))).toBe(false);
    expect(queries.some(q => q.sql.includes('UPDATE treasures'))).toBe(false);
    // An admission verdict changes whether a reader is offered the place, so it is paired again.
    expect(vi.mocked(drainPairing)).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({
      experienceId: 5, admission: 'admitted', published: false,
      curationState: 'auto', appliedFields: [], claimedFieldsSkipped: [], appliedParts: [],
      fromSyncLogId: null,
      // Zero because an override answers no held row, not because none was open:
      // a row holding a proposal keeps its pointer and its own card through this
      // verdict. That the key is present at all is the schema's to hold
      // (`AdmissionResult`, which `respond()` parses in this lane).
      heldLeftOpen: 0,
      locationsPublished: 0, treasureLinksPublished: 0, treasuresPublished: 0, withdrawalsReleased: 0,
    });

    const log = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(JSON.parse(String(log.params[4]))).toMatchObject({
      published: false, locations: 0, treasureLinks: 0, treasures: 0, withdrawalsReleased: 0,
    });
  });

  it('never publishes on confirm, even from a pending row', async () => {
    // Confirming leaves an already-invisible row invisible — the opposite verdict
    // from override, and the one that must never touch curation_state.
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'pending' }, {
      'UPDATE experience_locations SET curation_state': 1,
    });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.sql).not.toContain('curation_state');
    expect(update.sql).not.toContain('published_at');
    // Confirming never publishes the object, and must not publish its
    // contents either — the same gate that protects an `auto` row protects a
    // `pending` one from the other verdict.
    expect(queries.some(q => q.sql.includes('UPDATE experience_locations'))).toBe(false);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 5, admission: 'refused', published: false,
      locationsPublished: 0, treasureLinksPublished: 0, treasuresPublished: 0,
    }));
  });

  it('asks the locked read for every column this decision rests on', async () => {
    // The mocked client answers `FOR UPDATE` with a full row whatever the
    // SELECT actually named, so a column dropped from that list is invisible to
    // every other test here while `undefined` in production — the publish
    // decision would silently stop firing. Proved by mutation: dropping
    // `curation_state` from the SELECT this task added killed no test until
    // this one existed.
    poolAnswers();
    const { queries, client } = refusedClient({ curation_state: 'pending' });
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, makeRes() as never);

    const read = queries.find(q => q.sql.includes('m.id AS membership_id'))!;
    for (const column of ['admission', 'admission_reason', 'curated_fields', 'curation_state']) {
      expect(read.sql, `the read under the lock does not select ${column}`).toContain(column);
    }
  });

  it('refuses a second answer to the same card', async () => {
    poolAnswers();
    const { client } = refusedClient({ curated_fields: ['admission'] });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('still puts back a row a curator already confirmed', async () => {
    // The one asymmetry in this endpoint, and the reason it is not a one-way
    // door: confirming hides the object from everyone and no read reveals it,
    // so if the pin closed this direction too, a mis-click would be permanent.
    poolAnswers();
    const { queries, client } = refusedClient({ curated_fields: ['admission'] });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE source_records'))!;
    expect(update.params[1]).toBe('admitted');
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ experienceId: 5, admission: 'admitted', published: false }));
    expect(res.status).not.toHaveBeenCalledWith(409);
  });

  it('404s a row deleted between the existence check and the lock', async () => {
    // The two reads are on different connections and a moment apart. Reading
    // curated_fields off nothing would answer 500 to a question whose true
    // answer is 404.
    poolAnswers();
    // Every read on this connection answers empty, the locked one included:
    // the row is gone.
    const client = { query: vi.fn(async () => ({ rows: [] })), release: vi.fn() };
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('refuses to put back a row that is already admitted', async () => {
    // Nothing to correct, and answering anyway would let a stale card overwrite
    // whatever the row's state actually is.
    poolAnswers();
    const { client } = refusedClient({ admission: 'admitted', curated_fields: ['admission'] });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: PUT_BACK } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('refuses to answer a row that was never refused', async () => {
    poolAnswers();
    const { client } = refusedClient({ admission: 'admitted' });
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('404s an experience that does not exist', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedConnect).not.toHaveBeenCalled();
  });

  it('403s a curator whose scope does not reach the row', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 5, source_id: 2 }] })
      .mockResolvedValueOnce({ rows: [{ unrestricted: false, scoped_region_id: null }] });
    const res = makeRes();

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: CURATOR, body: PUT_BACK } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockedConnect).not.toHaveBeenCalled();
  });

  it('reads the row under the write lock, not before it', async () => {
    poolAnswers();
    const { queries, client } = refusedClient();
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postAdmission, 
      { params: { id: '5' }, user: ADMIN, body: { decision: 'confirm' } } as never,
      makeRes() as never);

    // Every curator covering any of the row's regions sees this card. An
    // unlocked read lets two answers race and leaves the log asserting one
    // verdict beside a column holding the other.
    expect(queries[0].sql).toBe('BEGIN');
    expect(queries[1].sql).toContain(OBJECT_LOCK);
    // The membership in the statement after it, with no lock of its own: a
    // statement's snapshot is taken before it waits for the lock, so the
    // locking statement cannot see what the lock holder wrote (`db/locks.ts`).
    expect(queries[2].sql).toContain('m.id AS membership_id');
    expect(queries[2].sql).not.toContain(OBJECT_LOCK);
  });
});
