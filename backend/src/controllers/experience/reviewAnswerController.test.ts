/**
 * Tests for answering many review rows at once (#852).
 *
 * Two rules carry the route. **Every arm calls the writer the single-row
 * card calls** — the dispatch is a table, and what each answer does for each
 * kind is what the table says. **Each object is its own act**: a row that
 * refuses, throws or falls out of scope is one line in the report, and the
 * rest of the batch is answered.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: vi.fn(),
}));
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 0, wholeCatalogue: false, open: 0, fromWikidata: 0 })),
}));

vi.mock('./experienceScope.js', () => ({
  answeredSourceId: vi.fn(async () => 4), resolveExperienceScope: vi.fn(), resolveEverySourceScope: vi.fn(),
}));
vi.mock('./viewChoiceController.js', () => ({ chooseViews: vi.fn(), chooseViewsUnderLock: vi.fn(), keepingChoices: vi.fn() }));
vi.mock('./publishController.js', () => ({ publishUnderLock: vi.fn() }));
vi.mock('./curatorRefusalController.js', () => ({
  refuseArrivalUnderLock: vi.fn(), refuseContentsUnderLock: vi.fn(),
}));
vi.mock('./declineHeldController.js', () => ({ refuseUnderLock: vi.fn() }));
vi.mock('./acceptSourceController.js', () => ({ acceptSourceUnderLock: vi.fn() }));
vi.mock('./declineSourceController.js', () => ({ declineSourceUnderLock: vi.fn() }));
vi.mock('./lifecycleController.js', () => ({
  answerAdmissionUnderLock: vi.fn(), answerStateUnderLock: vi.fn(),
}));
vi.mock('./locationStateController.js', () => ({ answerLocationStateUnderLock: vi.fn() }));
vi.mock('./partRecordStateController.js', () => ({ answerPartRecordStateUnderLock: vi.fn(), setPartRecordState: vi.fn() }));
vi.mock('./standingController.js', () => ({
  answerStandingUnderLock: vi.fn(), getExperienceStanding: vi.fn(), setExperienceStanding: vi.fn(),
}));
vi.mock('./componentItemController.js', () => ({
  answerComponentItems: vi.fn(), answerComponentItemsUnderLock: vi.fn(),
  componentItemsScope: vi.fn(), openCandidates: vi.fn(), readItemContents: vi.fn(),
}));
vi.mock('./mergeProposalController.js', () => ({
  answerMergeProposals: vi.fn(), answerMergeProposalsOneByOne: vi.fn(), mergeProposalsScope: vi.fn(), openPairs: vi.fn(),
}));

import { pool } from '../../db/index.js';
import {
  answerComponentItemsUnderLock, componentItemsScope, openCandidates, readItemContents,
} from './componentItemController.js';
import { resolveEverySourceScope, resolveExperienceScope } from './experienceScope.js';
import { chooseViewsUnderLock, keepingChoices } from './viewChoiceController.js';
import { publishUnderLock } from './publishController.js';
import { refuseArrivalUnderLock, refuseContentsUnderLock } from './curatorRefusalController.js';
import { refuseUnderLock } from './declineHeldController.js';
import { acceptSourceUnderLock } from './acceptSourceController.js';
import { declineSourceUnderLock } from './declineSourceController.js';
import { answerAdmissionUnderLock, answerStateUnderLock } from './lifecycleController.js';
import { answerLocationStateUnderLock } from './locationStateController.js';
import { answerPartRecordStateUnderLock } from './partRecordStateController.js';
import { answerStandingUnderLock } from './standingController.js';
import { missingOpenSql, refusedOpenSql, withdrawnPartRecordOpenSql, withdrawnPointOpenSql } from './reviewQueuePredicates.js';
import { arrivalWaitingSql, contentsWaitingSql, heldWaitingSql } from './waitingCounts.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const postReviewAnswer = routeAt(experienceCurationRoutes, '/review/answer', 'post');

type Mock = ReturnType<typeof vi.fn>;
const mockedQuery = pool.query as unknown as Mock;
const mockedScope = resolveExperienceScope as unknown as Mock;
const mockedEverySource = resolveEverySourceScope as unknown as Mock;
const mockedChoose = chooseViewsUnderLock as unknown as Mock;
const mockedKeeping = keepingChoices as unknown as Mock;
const mockedPublish = publishUnderLock as unknown as Mock;
const mockedRefuseArrival = refuseArrivalUnderLock as unknown as Mock;
const mockedRefuseContents = refuseContentsUnderLock as unknown as Mock;
const mockedRefuseHeld = refuseUnderLock as unknown as Mock;
const mockedAcceptSource = acceptSourceUnderLock as unknown as Mock;
const mockedDeclineSource = declineSourceUnderLock as unknown as Mock;
const mockedAdmission = answerAdmissionUnderLock as unknown as Mock;
const mockedState = answerStateUnderLock as unknown as Mock;
const mockedLocationState = answerLocationStateUnderLock as unknown as Mock;
const mockedRecordState = answerPartRecordStateUnderLock as unknown as Mock;
const mockedStanding = answerStandingUnderLock as unknown as Mock;

const CURATOR = { id: 7, role: 'curator' as const };

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

function req(
  rows: Array<{ kind: string; id: number; runId?: number | null }>, answer: string,
  reason: { reasonCode?: string; note?: string } = {},
) {
  return { user: CURATOR, body: { rows, answer, ...reason } } as never;
}

const PUBLISHED = {
  result: {
    appliedFields: [], appliedParts: [], locationsPublished: 2, treasureLinksPublished: 3,
    treasuresPublished: 1, withdrawalsReleased: 0,
  },
};

/**
 * The pool answers the batch's own reads by their shape: the name lookup, a
 * waiting row's sub-kinds, an open refusal, an open missing row, the open
 * withdrawn points and parts' lines. Everything under a lock is a mocked writer.
 */
function poolAnswers({
  names = [{ id: 5, name: 'Chartres Cathedral', source_id: 4 }],
  subs = { arrival: true, held: false, contents: false },
  refusedOpen = true,
  missing = { source_membership: 'present', gone: false, missing_since: new Date('2026-09-01T00:00:00Z') },
  points = [] as Array<Record<string, unknown>>,
  lines = [] as Array<Record<string, unknown>>,
} = {}) {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM experiences WHERE id = ANY')) return { rows: names };
    if (sql.includes(arrivalWaitingSql())) return { rows: [subs] };
    if (sql.includes(refusedOpenSql('m'))) return { rows: refusedOpen ? [{ '?column?': 1 }] : [] };
    if (sql.includes(missingOpenSql('e'))) return { rows: missing ? [missing] : [] };
    if (sql.includes(withdrawnPointOpenSql('el'))) return { rows: points };
    if (sql.includes(withdrawnPartRecordOpenSql('rec', 'part'))) return { rows: lines };
    throw new Error(`unexpected statement: ${sql.slice(0, 80)}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedScope.mockResolvedValue({ permitted: true, logRegionId: 12 });
  mockedPublish.mockResolvedValue(PUBLISHED);
  mockedRefuseArrival.mockResolvedValue({ result: { experienceId: 5, admission: 'refused' } });
  mockedRefuseContents.mockResolvedValue({ result: { locationsRefused: 4, treasureLinksRefused: 0 } });
  mockedRefuseHeld.mockResolvedValue({
    result: { declinedFields: ['name', 'year'], declinedParts: [{ fields: ['artists'] }], movedPointRefused: null },
  });
  mockedAcceptSource.mockResolvedValue({ result: { applied: ['name'], released: ['location'] } });
  mockedDeclineSource.mockResolvedValue({ result: { declined: ['name'] } });
  mockedAdmission.mockResolvedValue({
    result: { published: true, locationsPublished: 1, treasureLinksPublished: 0, treasuresPublished: 0, withdrawalsReleased: 0 },
  });
  mockedState.mockResolvedValue({ result: { experienceId: 5 } });
  mockedStanding.mockResolvedValue({ result: { experienceId: 5, gone: true } });
  mockedLocationState.mockResolvedValue({ result: { locationId: 1 } });
  poolAnswers();
});

describe('the dispatch table', () => {
  it('accepts an arrival by publishing the whole object', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5, runId: 105 }], 'accept'), res as never);

    // A selection of one is the card's own answer, not a batch's publish (#863, #2650).
    expect(mockedPublish).toHaveBeenCalledWith(5, 7, 12, {}, undefined, { batchId: undefined });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      answer: 'accept',
      answered: [expect.objectContaining({
        kind: 'waiting', id: 5, name: 'Chartres Cathedral',
        did: expect.objectContaining({ published: 1, locations: 2, treasureLinks: 3 }),
      })],
      refused: [], outOfScope: 0, placementFailed: [],
    }));
  });

  it('accepts a held object against the run the curator saw', async () => {
    poolAnswers({ subs: { arrival: false, held: true, contents: true } });
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5, runId: 105 }], 'accept'), makeRes() as never);
    expect(mockedPublish).toHaveBeenCalledWith(5, 7, 12, { expectedSyncLogId: 105 }, undefined, { batchId: undefined });
  });

  it('names the batch on every publish one answer over a selection of many makes (#863, #2650)', async () => {
    poolAnswers({ names: [{ id: 5, name: 'Chartres Cathedral', source_id: 4 }, { id: 6, name: 'Reims Cathedral', source_id: 4 }] });
    await answerRoute(postReviewAnswer,
      req([{ kind: 'waiting', id: 5, runId: 105 }, { kind: 'waiting', id: 6, runId: 105 }], 'accept'), makeRes() as never);
    const batches = mockedPublish.mock.calls.map(call => (call[5] as { batchId?: string }).batchId);
    expect(batches).toHaveLength(2);
    expect(batches[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(batches[1]).toBe(batches[0]);
  });

  it('accepts unread contents alone with a contents publish', async () => {
    poolAnswers({ subs: { arrival: false, held: false, contents: true } });
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), makeRes() as never);
    expect(mockedPublish).toHaveBeenCalledWith(5, 7, 12, { contentsOnly: true }, undefined, { batchId: undefined });
  });

  it('refuses a held row that names no run rather than guessing one', async () => {
    poolAnswers({ subs: { arrival: false, held: true, contents: false } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5, runId: null }], 'accept'), res as never);
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused[0].error).toContain('reload');
  });

  it("rejects an arrival with a curator's refusal, and the reason picked for the batch (#863)", async () => {
    await answerRoute(postReviewAnswer,
      req([{ kind: 'waiting', id: 5 }], 'reject', { reasonCode: 'other', note: 'a border crossing' }), makeRes() as never);
    expect(mockedRefuseArrival).toHaveBeenCalledWith(5, 7, 12, { reasonCode: 'other', note: 'a border crossing' });
    expect(mockedRefuseContents).not.toHaveBeenCalled();
  });

  it('refuses an arrival rejected without a reason, as its card would', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'reject'), res as never);
    expect(mockedRefuseArrival).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused)
      .toEqual([expect.objectContaining({ id: 5, error: expect.stringContaining('needs a reason') })]);
  });

  it('takes a reason and words with a rejection only, and a refusal\'s reason only', () => {
    const rows = [{ kind: 'waiting', id: 5 }];
    expect(() => postReviewAnswer.body!.parse({ rows, answer: 'accept', reasonCode: 'gone' })).toThrow();
    expect(() => postReviewAnswer.body!.parse({ rows, answer: 'accept', note: 'collapsed' })).toThrow();
    // A lost answer takes a gone answer's reason (#863), never a refusal's.
    expect(() => postReviewAnswer.body!.parse({ rows, answer: 'lost', reasonCode: 'gone' })).toThrow();
    expect(postReviewAnswer.body!.parse({ rows, answer: 'lost', reasonCode: 'missing-from-rule', note: 'collapsed' }))
      .toMatchObject({ answer: 'lost', reasonCode: 'missing-from-rule', note: 'collapsed' });
    expect(() => postReviewAnswer.body!.parse({ rows, answer: 'reject', reasonCode: 'missing-from-rule' })).toThrow();
    expect(postReviewAnswer.body!.parse({ rows, answer: 'reject', reasonCode: 'gone' }))
      .toMatchObject({ answer: 'reject', reasonCode: 'gone' });
  });

  it('rejects a held object with contents by refusing the whole card, then the contents', async () => {
    poolAnswers({ subs: { arrival: false, held: true, contents: true } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5, runId: 105 }], 'reject'), res as never);

    // The membership the row named, null where it named none (#1264).
    expect(mockedRefuseHeld.mock.calls[0]).toEqual([5, 7, 12, null, 105, null, undefined]);
    expect(mockedRefuseContents).toHaveBeenCalledWith(5, 7, 12, {});
    // Two object fields and the one part's field, counted together.
    expect(res.json.mock.calls[0][0].answered[0].did).toEqual({
      fields: 3, locations: 4, treasureLinks: 0,
    });
  });

  it('counts the point a refused coordinate took with it among the points, and its failed re-placement', async () => {
    // Ephesus: the coordinate's no turns its moved point down too (#1233), so
    // the contents refusal that follows finds nothing left under the object.
    poolAnswers({ subs: { arrival: false, held: true, contents: true } });
    mockedRefuseHeld.mockResolvedValueOnce({
      result: {
        declinedFields: ['location'], declinedParts: [], movedPointRefused: 15624,
        placementFailed: true, placementFailedWorldViews: [{ id: 5, name: 'Administrative' }],
      },
    });
    mockedRefuseContents.mockResolvedValueOnce({ refusal: { status: 409, error: 'Nothing unread is left' } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5, runId: 105 }], 'reject'), res as never);

    const result = res.json.mock.calls[0][0];
    expect(result.answered[0].did).toEqual({ fields: 1, locations: 1, treasureLinks: 0 });
    expect(result.placementFailed).toEqual([
      expect.objectContaining({ id: 5, worldViews: [{ id: 5, name: 'Administrative' }] }),
    ]);
  });

  it('reads the sub-kinds from the membership and refuses a row waiting on nothing', async () => {
    poolAnswers({ subs: { arrival: false, held: false, contents: false } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), res as never);
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused[0].error).toContain('not waiting');
  });

  // A selection of one is the card's own answer, so neither writer gets a batch.
  it.each([
    ['accept', mockedAcceptSource, [5, 7, 12, 'all', 98, undefined]],
    ['reject', mockedDeclineSource, [5, 7, 12, 'all', 98, undefined, undefined]],
  ] as const)('%ss every open field of a conflict against the run the curator saw', async (answer, writer, args) => {
    await answerRoute(postReviewAnswer, req([{ kind: 'conflict', id: 5, runId: 98 }], answer), makeRes() as never);
    expect(writer.mock.calls[0]).toEqual(args);
  });

  it('names one batch on every answer of a selection of many', async () => {
    poolAnswers({ names: [{ id: 5, name: 'Chartres Cathedral', source_id: 4 }, { id: 6, name: 'Reims Cathedral', source_id: 4 }] });
    await answerRoute(postReviewAnswer, req(
      [{ kind: 'conflict', id: 5, runId: 98 }, { kind: 'conflict', id: 6, runId: 99 }], 'reject',
    ), makeRes() as never);
    const [first, second] = mockedDeclineSource.mock.calls.map(call => call[6]);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
  });

  // A refusal card proposes the refusal: accepting it keeps the row out, and
  // neither batch answer pins (ADR-0067, #906).
  it.each([
    ['accept', 'confirm'],
    ['reject', 'override'],
  ])('%ss a refusal as its proposal says, without pinning (%s)', async (answer, decision) => {
    await answerRoute(postReviewAnswer, req([{ kind: 'refused', id: 5 }], answer), makeRes() as never);
    expect(mockedAdmission).toHaveBeenCalledWith(5, 7, 12, { decision, pin: false });
  });

  it('refuses an admission answer on a row that is not an open refusal', async () => {
    poolAnswers({ refusedOpen: false });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'refused', id: 5 }], 'reject'), res as never);
    expect(mockedAdmission).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused).toHaveLength(1);
  });

  it.each([
    ['accept', { membership: 'former' }],
    ['reject', { membership: 'present' }],
  ])('answers a missing row with the verdict "%s" names and the row as the queue showed it', async (answer, verdict) => {
    await answerRoute(postReviewAnswer, req([{ kind: 'missing', id: 5 }], answer), makeRes() as never);
    expect(mockedState).toHaveBeenCalledWith(5, 7, 12, {
      ...verdict, expected: { membership: 'present', flagged: true },
    });
    expect(mockedStanding).not.toHaveBeenCalled();
  });

  it('records a missing place as lost through its standing, with the batch\'s one reason and words (#863, #2649)', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer,
      req([{ kind: 'missing', id: 5 }], 'lost', { reasonCode: 'missing-from-rule', note: 'blown up in 2023' }), res as never);
    expect(mockedStanding).toHaveBeenCalledWith(5, 7, 12, {
      answer: 'gone', reasonCode: 'missing-from-rule', note: 'blown up in 2023', expected: { gone: false },
    });
    expect(mockedState).not.toHaveBeenCalled();
  });

  it('refuses a lost answer that gives no reason, before the place is locked', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'missing', id: 5 }], 'lost'), res as never);
    expect(mockedStanding).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused).toHaveLength(1);
  });

  it('answers every open point of a withdrawn row, each through the point writer', async () => {
    const point = { source_membership: 'present', existence: 'extant', missing_since: new Date() };
    poolAnswers({ points: [{ id: 31, ...point }, { id: 32, ...point }, { id: 33, ...point }] });
    const failed = { placementFailed: true, placementFailedWorldViews: [{ id: 5, name: 'Administrative' }] };
    mockedLocationState
      .mockResolvedValueOnce({ result: { locationId: 31, ...failed } })
      .mockResolvedValueOnce({ refusal: { status: 409, error: 'Someone else answered this first' } })
      .mockResolvedValueOnce({ result: { locationId: 33, ...failed } });
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'withdrawn', id: 5 }], 'lost'), res as never);

    expect(mockedLocationState).toHaveBeenCalledTimes(3);
    expect(mockedLocationState).toHaveBeenCalledWith(31, 5, 7, 12, {
      existence: 'lost', expected: { membership: 'present', existence: 'extant', flagged: true },
    });
    const result = res.json.mock.calls[0][0];
    expect(result.answered[0].did).toEqual({ points: 2, pointsRefused: 1 });
    // One world view failed twice, named once: the sentence is for an admin.
    expect(result.placementFailed).toEqual([{ id: 5, name: 'Chartres Cathedral', worldViews: [{ id: 5, name: 'Administrative' }] }]);
  });

  it('keeps the batch\'s words with each point of a withdrawn row recorded as lost', async () => {
    poolAnswers({ points: [{ id: 31, source_membership: 'present', existence: 'extant', missing_since: new Date() }] });
    mockedLocationState.mockResolvedValueOnce({ result: { locationId: 31 } });
    await answerRoute(postReviewAnswer,
      req([{ kind: 'withdrawn', id: 5 }], 'lost', { reasonCode: 'missing-from-rule', note: 'washed away in 2023' }), makeRes() as never);
    expect(mockedLocationState).toHaveBeenCalledWith(31, 5, 7, 12, {
      existence: 'lost', note: 'washed away in 2023', expected: { membership: 'present', existence: 'extant', flagged: true },
    });
  });

  it("answers a part's withdrawn line on its record, beside the row's points (ADR-0216)", async () => {
    const open = { source_membership: 'present', existence: 'extant', missing_since: new Date() };
    poolAnswers({ points: [{ id: 31, ...open }], lines: [{ id: 801, ...open }] });
    mockedLocationState.mockResolvedValueOnce({ result: { locationId: 31 } });
    mockedRecordState.mockResolvedValueOnce({ result: { recordId: 801 } });
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'withdrawn', id: 5 }], 'accept'), res as never);

    const verdict = { membership: 'former', expected: { membership: 'present', existence: 'extant', flagged: true } };
    expect(mockedLocationState).toHaveBeenCalledWith(31, 5, 7, 12, verdict);
    expect(mockedRecordState).toHaveBeenCalledWith(801, 5, 7, 12, verdict);
    expect(res.json.mock.calls[0][0].answered[0].did).toEqual({ points: 2, pointsRefused: 0 });
  });

  it('reports a withdrawn row whose every point refused as refused', async () => {
    const point = { id: 31, source_membership: 'present', existence: 'extant', missing_since: new Date() };
    poolAnswers({ points: [point] });
    mockedLocationState.mockResolvedValue({ refusal: { status: 409, error: 'Someone else answered this first' } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'withdrawn', id: 5 }], 'accept'), res as never);
    expect(res.json.mock.calls[0][0].refused[0].error).toContain('Someone else');
  });

  it('offers Lost to the two kinds that have it and to no other', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }, { kind: 'refused', id: 5 }, { kind: 'conflict', id: 5, runId: 9 }], 'lost'), res as never);
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(mockedAdmission).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].refused).toHaveLength(3);
  });

  it('reads the three sub-kinds with the waiting fragments the count reads', async () => {
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), makeRes() as never);
    const read = mockedQuery.mock.calls.map(c => c[0] as string).find(s => s.includes(arrivalWaitingSql()));
    expect(read).toContain(heldWaitingSql());
    expect(read).toContain(contentsWaitingSql());
  });
});

describe('each object is its own act', () => {
  it('answers the rest when one throws, and names the one that did', async () => {
    poolAnswers({ names: [
      { id: 5, name: 'Chartres Cathedral', source_id: 4 },
      { id: 6, name: 'Reims Cathedral', source_id: 4 },
    ] });
    mockedPublish
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(PUBLISHED);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }, { kind: 'waiting', id: 6 }], 'accept'), res as never);

    const result = res.json.mock.calls[0][0];
    expect(result.refused).toEqual([expect.objectContaining({ id: 5, name: 'Chartres Cathedral' })]);
    expect(result.answered).toEqual([expect.objectContaining({ id: 6 })]);
    expect(errors).toHaveBeenCalledWith('[review-answer] %s %d failed:', 'waiting', 5, expect.any(Error));
    errors.mockRestore();
  });

  it('counts an object outside the scope and does not touch it', async () => {
    mockedScope.mockResolvedValueOnce({ permitted: false, logRegionId: null });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), res as never);
    expect(mockedPublish).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].outOfScope).toBe(1);
  });

  it('lands a scope read that throws in the report, not in a 500', async () => {
    mockedScope.mockRejectedValueOnce(new Error('scope down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), res as never);
    expect(res.json.mock.calls[0][0].refused).toHaveLength(1);
    vi.restoreAllMocks();
  });

  it('refuses a row whose object is gone by name and answers a row named twice once', async () => {
    const res = makeRes();
    await answerRoute(postReviewAnswer, 
      req([{ kind: 'waiting', id: 5 }, { kind: 'waiting', id: 5 }, { kind: 'waiting', id: 404 }], 'accept'),
      res as never);
    expect(mockedPublish).toHaveBeenCalledTimes(1);
    const result = res.json.mock.calls[0][0];
    expect(result.answered).toHaveLength(1);
    expect(result.refused).toEqual([{ kind: 'waiting', id: 404, name: '#404', error: 'Experience not found' }]);
  });

  it("carries a writer's refusal into the report with its words", async () => {
    mockedPublish.mockResolvedValueOnce({ refusal: { status: 409, error: 'This row was turned down by its source' } });
    const res = makeRes();
    await answerRoute(postReviewAnswer, req([{ kind: 'waiting', id: 5 }], 'accept'), res as never);
    expect(res.json.mock.calls[0][0].refused[0].error).toBe('This row was turned down by its source');
  });
});

/**
 * A choice between two sources' views of Rila Monastery (#1246) is about both
 * sources, so a batch answers it only for a curator in scope for each.
 */
describe('a place two sources describe differently', () => {
  beforeEach(() => {
    poolAnswers({ names: [{ id: 450, name: 'Rila Monastery', source_id: 1 }] });
    mockedKeeping.mockResolvedValue([{ field: 'name', membershipId: 379 }]);
    mockedChoose.mockResolvedValue({ result: { fields: ['name'], changed: [] } });
  });

  it('is scoped by every source of the place, not by the place\'s first one', async () => {
    mockedEverySource.mockResolvedValue({ permitted: false, logRegionId: null });
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'sources', id: 450 }], 'reject'), res as never);

    expect(mockedEverySource).toHaveBeenCalledWith(7, 'curator', 450);
    expect(mockedScope).not.toHaveBeenCalled();
    expect(mockedChoose).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ outOfScope: 1 }));
  });

  it('keeps what readers see for a curator of both sources', async () => {
    mockedEverySource.mockResolvedValue({ permitted: true, logRegionId: 12, sourceIds: [1, 4] });
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'sources', id: 450 }], 'reject'), res as never);

    expect(mockedChoose).toHaveBeenCalledWith(450, 7, 12, [{ field: 'name', membershipId: 379 }], [1, 4]);
  });
});

/**
 * The candidate items of a serial site's components (#1272): a batch confirms
 * the exact candidates only and turns every open one down, both through the
 * card's writer, with the confirmed items' contents read first.
 */
describe("a site's candidate component items", () => {
  const mockedAnswerItems = answerComponentItemsUnderLock as unknown as Mock;
  const mockedOpenCandidates = openCandidates as unknown as Mock;
  const mockedContents = readItemContents as unknown as Mock;
  const mockedItemsScope = componentItemsScope as unknown as Mock;
  const contents = new Map([['Q98501', { imageUrl: null, credit: null, description: null, articleUrl: null }]]);

  beforeEach(() => {
    poolAnswers({ names: [{ id: 9850, name: 'Frontiers of the Roman Empire – Dacia', source_id: 1 }] });
    mockedItemsScope.mockResolvedValue({ permitted: true, logRegionId: 12, found: true });
    mockedAnswerItems.mockResolvedValue({ result: { experienceId: 9850, accepted: 2, refused: 0, pictured: 1 } });
    mockedContents.mockResolvedValue(contents);
  });

  it("is scoped by the site's source, never by the membership the client names", async () => {
    // Pompeii's shape: a site that is also an Archaeology member. A curator of
    // Archaeology naming that membership must not reach the UNESCO points' items.
    mockedItemsScope.mockResolvedValue({ permitted: false, logRegionId: null, found: true });
    mockedOpenCandidates.mockResolvedValue([{ recordId: 31, item: 'Q98501' }]);
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'component-items', id: 9850, membershipId: 777 } as never], 'accept'),
      res as never);

    expect(mockedItemsScope).toHaveBeenCalledWith(7, 'curator', 9850);
    expect(mockedScope).not.toHaveBeenCalled();
    expect(mockedAnswerItems).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ outOfScope: 1 }));
  });

  it('confirms the exact candidates with their contents read, and counts them', async () => {
    mockedOpenCandidates.mockResolvedValue([{ recordId: 31, item: 'Q98501' }, { recordId: 32, item: 'Q98502' }]);
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'component-items', id: 9850 }], 'accept'), res as never);

    expect(mockedOpenCandidates).toHaveBeenCalledWith(9850, 'exact');
    expect(mockedContents).toHaveBeenCalledWith(['Q98501', 'Q98502']);
    expect(mockedAnswerItems).toHaveBeenCalledWith(9850, 7, 12, [
      { recordId: 31, item: 'Q98501', answer: 'accepted' }, { recordId: 32, item: 'Q98502', answer: 'accepted' },
    ], contents);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      answered: [expect.objectContaining({ kind: 'component-items', id: 9850, did: { items: 2 } })],
    }));
  });

  it('refuses an accept where no candidate is the same name at the same spot, and writes nothing', async () => {
    mockedOpenCandidates.mockResolvedValue([]);
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'component-items', id: 9850 }], 'accept'), res as never);

    expect(mockedAnswerItems).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      refused: [expect.objectContaining({ id: 9850, error: expect.stringContaining('same name at the same spot') })],
    }));
  });

  it('turns every open candidate down on a reject, reading no contents', async () => {
    const keys = [31, 32, 33].map(recordId => ({ recordId, item: `Q${recordId}` }));
    mockedOpenCandidates.mockResolvedValue(keys);
    mockedAnswerItems.mockResolvedValue({ result: { experienceId: 9850, accepted: 0, refused: 3, pictured: 0 } });
    const res = makeRes();

    await answerRoute(postReviewAnswer, req([{ kind: 'component-items', id: 9850 }], 'reject'), res as never);

    expect(mockedOpenCandidates).toHaveBeenCalledWith(9850, 'all');
    expect(mockedContents).not.toHaveBeenCalled();
    expect(mockedAnswerItems).toHaveBeenCalledWith(9850, 7, 12,
      keys.map(key => ({ ...key, answer: 'refused' })), new Map());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      answered: [expect.objectContaining({ did: { items: 3 } })],
    }));
  });
});

