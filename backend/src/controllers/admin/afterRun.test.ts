/**
 * The steps one Start Sync runs once its items are written (#1805): on the
 * entry the card still follows, in order, each counted as a step; the entries
 * kept while they go and the run's verdict standing at the end.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
const copies = vi.hoisted(() => ({ release: vi.fn(async () => undefined) }));
vi.mock('../../services/dumps/swapGuard.js', () => ({ holdCopiesForReading: vi.fn(async () => copies.release) }));
vi.mock('../../services/sync/componentItemJob.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/componentItemJob.js')>()),
  runComponentItemSearch: vi.fn(async () => ({ sentence: '2 of 3 components without an item have a candidate', candidates: 2, queries: 7 })),
}));
vi.mock('../../services/sync/mergeProposalFinder.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/mergeProposalFinder.js')>()),
  drainPairing: vi.fn(async () => ({ places: 2, wholeCatalogue: false, open: 1, fromWikidata: 0, fromList: 0 })),
}));
vi.mock('../../services/dumps/wikidata/subsetTables.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/dumps/wikidata/subsetTables.js')>()),
  heldSubset: vi.fn(async () => ({ dumpDate: '2026-10-05' })),
}));
vi.mock('../../services/sync/addedPartContents.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/addedPartContents.js')>()),
  fillAddedParts: vi.fn(async () => ({ places: 6, changed: 0, failed: 0 })),
}));
vi.mock('../../services/sync/crowding.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/crowding.js')>()),
  refreshCrowding: vi.fn(async () => ({ measured: 3365, stale: [], crowded: 124 })),
}));
vi.mock('../../services/sync/seriesCandidates.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/seriesCandidates.js')>()),
  askSeriesQuestions: vi.fn(async () => ({ asked: 2, withdrawn: 0 })),
}));
vi.mock('../experience/heldItemStep.js', () => ({
  settleHeldItems: vi.fn(async () => ({ read: 0, left: 0, kept: 0, refused: 0, separated: 0, released: [], places: [] })),
}));
vi.mock('../experience/seriesListAnswers.js', () => ({
  answerSeriesFromTheList: vi.fn(async () => 1),
}));
const jevSwitch = vi.hoisted(() => ({ on: vi.fn(async () => true) }));
vi.mock('../../services/ai/aiSettingsService.js', () => ({ jevComponentRunsOn: jevSwitch.on }));
vi.mock('../experience/equalItemMerges.js', () => ({
  joinPlacesClaimingOneItem: vi.fn(async () => ({ merged: [], refused: [] })),
}));
vi.mock('../../services/sync/osm/placesOutlines.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/osm/placesOutlines.js')>()),
  readPlacesOutlines: vi.fn(async () => ({ sites: [], parts: [2914], lines: [], waiting: [] })),
}));

import { pool } from '../../db/index.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { fillAddedParts } from '../../services/sync/addedPartContents.js';
import { runComponentItemSearch } from '../../services/sync/componentItemJob.js';
import { refreshCrowding } from '../../services/sync/crowding.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { readPlacesOutlines } from '../../services/sync/osm/placesOutlines.js';
import { askSeriesQuestions } from '../../services/sync/seriesCandidates.js';
import { runningSyncs, type SyncProgress } from '../../services/sync/types.js';
import { joinPlacesClaimingOneItem } from '../experience/equalItemMerges.js';
import { settleHeldItems } from '../experience/heldItemStep.js';
import { answerSeriesFromTheList } from '../experience/seriesListAnswers.js';
import { countPaidQuestions } from '../../services/ai/paidQuestions.js';
import { afterRun } from './afterRun.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const accept = vi.fn(async () => ({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 }));
const jev = {
  read: vi.fn(async () => ({ read: 0, sites: 0, left: 0, kept: 0 })),
  answerRead: vi.fn(async () => ({ accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 })),
  readPairs: vi.fn(async (_run: { isCancelled: () => boolean }) => ({ read: 0, places: 0, left: 0, kept: 0 })),
  answerPairs: vi.fn(async (_run: { isCancelled: () => boolean }) => ({ answered: 0, left: 0 })),
};

function ended(logId: number, status: SyncProgress['status'] = 'complete', dryRun = false): SyncProgress {
  return {
    cancel: false, kind: 'sync', status, statusMessage: `Sync completed: ${logId}`, progress: 0, total: 0,
    created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0,
    currentItem: '', logId, dryRun,
  };
}

describe('the steps after a run', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    runningSyncs.clear();
    mockedQuery.mockReset();
    vi.mocked(joinPlacesClaimingOneItem).mockClear();
    vi.mocked(drainPairing).mockClear();
    vi.mocked(runComponentItemSearch).mockClear();
    vi.mocked(askSeriesQuestions).mockClear();
    vi.mocked(answerSeriesFromTheList).mockClear();
    vi.mocked(readPlacesOutlines).mockClear();
    accept.mockClear();
    copies.release.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('joins once, pairs the changed places once for the pass, and reports on the entry the card still follows: the pass\'s last run', async () => {
    const first = ended(101);
    const second = ended(102);
    runningSyncs.set(3, first);
    runningSyncs.set(6, second);

    const done = afterRun(3, [3, 6], accept);
    // While the steps go: every entry is held, and the last run's reads as a
    // run still going — the first source's card stopped asking when its own
    // run ended, minutes before the pass did.
    expect(first.continues).toBe(true);
    expect(second.continues).toBe(true);
    expect(first.status).toBe('complete');
    expect(second.status).toBe('processing');
    expect(second.operation).toBeDefined();
    await done;

    expect(joinPlacesClaimingOneItem).toHaveBeenCalledTimes(1);
    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(runComponentItemSearch).not.toHaveBeenCalled();
    // A pass of the place kinds asks the series check last, over every place (#2126).
    expect(askSeriesQuestions).toHaveBeenCalledTimes(1);
    expect(askSeriesQuestions).toHaveBeenCalledWith(null);
    // Then the questions the World Heritage list answers, once written (ADR-0260).
    expect(answerSeriesFromTheList).toHaveBeenCalledTimes(1);
    // The steps read the copies with no run's row alive, so they held them (#2415), and let them go.
    expect(copies.release).toHaveBeenCalledTimes(1);
    expect(second.status).toBe('complete');
    expect(second.statusMessage).toBe('Sync completed: 102; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities; asked whether 2 places are groups of places, and answered that 1 place is a group of places from the World Heritage list');
    expect(first.statusMessage).toBe('Sync completed: 101');
    // The run history reads the line the card shows, the steps' part included (#3556).
    expect(mockedQuery).toHaveBeenCalledWith(expect.stringContaining('SET status_message = $2'), [102, second.statusMessage]);
    expect(first.continues).toBe(false);
    expect(second.continues).toBe(false);
    // Readable for a while, then released, as a writer's entry is.
    expect(runningSyncs.get(6)).toBe(second);
    vi.advanceTimersByTime(30000);
    expect(runningSyncs.get(3)).toBeUndefined();
    expect(runningSyncs.get(6)).toBeUndefined();
  });

  it('skips the steps and says so when the copies cannot be held, and never throws (#2415)', async () => {
    const { holdCopiesForReading } = await import('../../services/dumps/swapGuard.js');
    vi.mocked(holdCopiesForReading).mockRejectedValueOnce(new Error('timeout exceeded when trying to connect'));
    const only = ended(101);
    runningSyncs.set(3, only);

    await expect(afterRun(3, [3], accept)).resolves.toEqual(['the steps after the run, whose copies could not be held']);

    expect(joinPlacesClaimingOneItem).not.toHaveBeenCalled();
    expect(drainPairing).not.toHaveBeenCalled();
    expect(only.statusMessage).toMatch(/; the steps after the run did not run: the copies built from dumps could not be held$/);
    expect(only.status).toBe('complete');
  });

  it('pairs what a cancelled run wrote, and keeps its verdict', async () => {
    const run = ended(601, 'cancelled');
    run.cancel = true;
    run.statusMessage = 'Cancelled.';
    runningSyncs.set(4, run);

    await afterRun(4, [4], accept);

    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.status).toBe('cancelled');
    expect(run.statusMessage).toBe('Cancelled.; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities; asked whether 2 places are groups of places, and answered that 1 place is a group of places from the World Heritage list');
  });

  it('joins nothing after a Cancel pressed in the step before, and says so (ADR-0301)', async () => {
    const only = ended(503);
    runningSyncs.set(1, only);
    vi.mocked(settleHeldItems).mockImplementationOnce(async () => {
      only.cancel = true;
      return { read: 0, left: 0, kept: 0, refused: 0, separated: 0, released: [], places: [] };
    });

    await afterRun(1, [1], accept);

    expect(joinPlacesClaimingOneItem).not.toHaveBeenCalled();
    expect(only.statusMessage).toContain('; the joining of places claiming one item waits for the next run');
  });

  it('leaves the marks to the next drain when a Cancel reaches the pairing, and says so', async () => {
    const first = ended(501);
    const second = ended(502);
    runningSyncs.set(3, first);
    runningSyncs.set(6, second);
    vi.mocked(joinPlacesClaimingOneItem).mockImplementationOnce(async () => { second.cancel = true; return { merged: [], refused: [] }; });

    await afterRun(3, [3, 6], accept);

    expect(drainPairing).not.toHaveBeenCalled();
    expect(second.statusMessage).toBe('Sync completed: 502; the pairing was cancelled; the next one pairs the places this run changed; the display of crowded cities waits for the next run; the places added with a group wait for the next run; the series check waits for the next run');
  });

  it('searches the items of the components a World Heritage run left without one, and only those', async () => {
    const run = ended(201);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }, { id: 5002 }] });

    await afterRun(1, [1], accept, jev);

    expect(runComponentItemSearch).toHaveBeenCalledWith(run, run.operation, expect.objectContaining({ recordIds: [5001, 5002] }), accept, jev.read, jev.answerRead);
    expect(run.statusMessage).toBe('Sync completed: 201; 2 of 3 components without an item have a candidate; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities');
    // World Heritage is no place kind of Wikidata's: its sites are wholes by their list.
    expect(askSeriesQuestions).not.toHaveBeenCalled();
    expect(answerSeriesFromTheList).not.toHaveBeenCalled();
  });

  it('adds what its own questions cost to what the run paid, on the run\'s row (#3439)', async () => {
    const run = { ...ended(201), paidQuestions: { 'jev-1.16.0': { calls: 3, usd: 0.5 } } };
    runningSyncs.set(10, run);
    vi.mocked(jev.readPairs).mockImplementationOnce(async () => {
      countPaidQuestions('jev-1.16.0', 1, 0.25);
      return { read: 1, left: 0, kept: 0, places: 1 };
    });

    await afterRun(10, [10], accept, jev);

    const written = mockedQuery.mock.calls.filter(([sql]) => String(sql).includes('paid_questions'));
    expect(written.map(([, params]) => params)).toEqual([[201, JSON.stringify({ 'jev-1.16.0': { calls: 4, usd: 0.75 } })]]);
  });

  it("checks the items held by a component's number first, and searches the parts one was taken off (ADR-0301)", async () => {
    const run = { ...ended(204), moved: [2914] };
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 773 }] });
    vi.mocked(settleHeldItems).mockResolvedValueOnce({
      read: 900, left: 504, kept: 0, refused: 14, separated: 4, released: [728, 5194], places: [728, 30001, 5194],
    });

    await afterRun(1, [1], accept, jev);

    expect(settleHeldItems).toHaveBeenLastCalledWith({ logId: 204, asksJev: true, isCancelled: expect.any(Function) });
    expect(vi.mocked(settleHeldItems).mock.invocationCallOrder.at(-1))
      .toBeLessThan(vi.mocked(joinPlacesClaimingOneItem).mock.invocationCallOrder.at(-1)!);
    expect(mockedQuery.mock.calls[0][1]).toEqual([204, [728, 5194], [2914]]);
    expect(runComponentItemSearch).toHaveBeenCalledWith(run, run.operation, expect.objectContaining({ recordIds: [773] }), accept, jev.read, jev.answerRead);
    expect(readPlacesOutlines).toHaveBeenCalledWith([728, 2914, 5194, 30001], expect.anything());
    expect(run.statusMessage).toContain("Sync completed: 204; Jev read 900 items held by a component's number, 504 left for the next pass, "
      + '14 refused as another place, 4 places of another kind separated from a component, 2 components left without that item; ');
  });

  it('asks Jev nothing after the run where AI Settings turned it off, and still accepts the exact candidates (#3138)', async () => {
    const run = ended(203);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }] });
    jevSwitch.on.mockResolvedValueOnce(false).mockResolvedValueOnce(false);

    await afterRun(1, [1], accept, jev);

    expect(runComponentItemSearch).toHaveBeenCalledWith(run, run.operation, expect.objectContaining({ recordIds: [5001] }), accept, undefined, undefined);
    expect(settleHeldItems).toHaveBeenLastCalledWith(expect.objectContaining({ asksJev: false }));
  });

  it('skips the search when the run left no new component without an item', async () => {
    const run = ended(202);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await afterRun(1, [1], accept);

    expect(runComponentItemSearch).not.toHaveBeenCalled();
    expect(drainPairing).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a preview, and keeps a failed verdict', async () => {
    runningSyncs.set(4, ended(301, 'complete', true));
    await afterRun(4, [4], accept);
    expect(joinPlacesClaimingOneItem).not.toHaveBeenCalled();

    const failed = ended(302, 'failed');
    runningSyncs.set(4, failed);
    await afterRun(4, [4], accept);
    expect(failed.status).toBe('failed');
  });

  it('names a failed step, still runs the steps after it, and restores the verdict', async () => {
    const run = ended(401);
    runningSyncs.set(4, run);
    vi.mocked(joinPlacesClaimingOneItem).mockRejectedValueOnce(new Error('the database went away'));

    await afterRun(4, [4], accept);

    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.status).toBe('complete');
    expect(run.statusMessage).toBe('Sync completed: 401; the joining of places claiming one item failed; the server log has the cause; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities; asked whether 2 places are groups of places, and answered that 1 place is a group of places from the World Heritage list');
    expect(run.continues).toBe(false);
  });

  it('keeps what the series check asked on the closing line when the World Heritage list\'s answers fail', async () => {
    const run = ended(402);
    runningSyncs.set(4, run);
    vi.mocked(answerSeriesFromTheList).mockRejectedValueOnce(new Error('the database went away'));

    await afterRun(4, [4], accept);

    expect(run.status).toBe('complete');
    expect(run.statusMessage).toBe('Sync completed: 402; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities; asked whether 2 places are groups of places; the World Heritage list\'s answers failed; the server log has the cause');
  });

  it('fills the places added with a group before the series check, and names the ones it could not write (#3737)', async () => {
    const run = ended(402);
    runningSyncs.set(4, run);
    vi.mocked(fillAddedParts).mockResolvedValueOnce({ places: 6, changed: 5, failed: 1 });

    expect(await afterRun(4, [4], accept)).toEqual(['the places added with a group']);
    expect(run.statusMessage).toContain('; brought 5 places added with a group up to date with Wikidata; 1 place added with a group could not be written, for the cause in the server log; asked whether 2 places');

    vi.mocked(fillAddedParts).mockClear();
    runningSyncs.set(1, ended(403));
    mockedQuery.mockResolvedValue({ rows: [] });
    await afterRun(1, [1], accept);
    expect(fillAddedParts).not.toHaveBeenCalled();
  });

  it('names a join, a pairing or a series answer that failed inside its own step among the failures it answers (#3459)', async () => {
    runningSyncs.set(4, ended(402));
    vi.mocked(joinPlacesClaimingOneItem).mockResolvedValueOnce({ merged: [], refused: [], failed: true });
    vi.mocked(answerSeriesFromTheList).mockImplementationOnce(async (onFailure) => { onFailure?.(); return 0; });
    vi.mocked(drainPairing).mockResolvedValueOnce(null);

    expect(await afterRun(4, [4], accept)).toEqual(['the joining of places claiming one item', 'the pairing of near places', 'the World Heritage list\'s series answers']);
  });

  it('pairs the changed places when the search fails', async () => {
    const run = ended(402);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }] });
    vi.mocked(runComponentItemSearch).mockRejectedValueOnce(new Error('Wikidata went away'));

    await afterRun(1, [1], accept);

    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.statusMessage).toBe('Sync completed: 402; the search for the new components\' items failed; the server log has the cause; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities');
  });

  it('skips the search with its reason where the local Wikidata subset is not built, and still pairs', async () => {
    const run = ended(403);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }, { id: 5002 }] });
    vi.mocked(heldSubset).mockResolvedValueOnce(null);

    await afterRun(1, [1], accept);

    expect(runComponentItemSearch).not.toHaveBeenCalled();
    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.status).toBe('complete');
    expect(run.statusMessage).toBe('Sync completed: 403; 2 components left without an item, since the local Wikidata subset is not built: build it under Public Dumps, then Find component items; 2 changed places paired again with near places, 1 near pair open among them; 124 places crowded out of crowded cities');
  });
});

describe("Jev's reading of the open near pairs, after the pairing (#3370)", () => {
  const PAIRED = '2 changed places paired again with near places, 1 near pair open among them';
  const CROWDED = '124 places crowded out of crowded cities';
  beforeEach(() => {
    vi.useFakeTimers();
    runningSyncs.clear();
    mockedQuery.mockReset();
    vi.mocked(drainPairing).mockClear();
    vi.mocked(refreshCrowding).mockClear();
    jev.readPairs.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('reads once for the pass, right after the pairing, and says what it read, what it kept and what is left', async () => {
    const run = ended(701);
    runningSyncs.set(10, run);
    jev.readPairs.mockResolvedValueOnce({ read: 12, places: 9, left: 3, kept: 370 });

    await afterRun(10, [10], accept, jev);

    expect(jev.readPairs).toHaveBeenCalledTimes(1);
    const [asked] = jev.readPairs.mock.invocationCallOrder;
    expect(asked).toBeGreaterThan(vi.mocked(drainPairing).mock.invocationCallOrder[0]);
    expect(asked).toBeLessThan(vi.mocked(refreshCrowding).mock.invocationCallOrder[0]);
    expect(run.statusMessage).toBe(`Sync completed: 701; ${PAIRED}; read 12 near pairs with Jev, 370 kept, 3 left for the next run; ${CROWDED}`);
  });

  it('is a step of its own, and so are the answers on it, so the last step a run takes is the count it announced', async () => {
    const run = ended(702);
    runningSyncs.set(4, run);
    const steps: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => { steps.push(...(/Step \d+ of \d+:/.exec(line) ?? [])); });

    await afterRun(4, [4], accept, jev);
    log.mockRestore();

    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7].map(step => `Step ${step} of 7:`));
  });

  it('says nothing where every open pair had its judgement', async () => {
    const run = ended(703);
    runningSyncs.set(10, run);
    jev.readPairs.mockResolvedValueOnce({ read: 0, places: 0, left: 0, kept: 382 });

    await afterRun(10, [10], accept, jev);

    expect(run.statusMessage).toBe(`Sync completed: 703; ${PAIRED}; ${CROWDED}`);
  });

  it('asks nothing where AI Settings turned it off, and says nothing of it', async () => {
    const run = ended(704);
    runningSyncs.set(10, run);
    jevSwitch.on.mockResolvedValueOnce(false);

    await afterRun(10, [10], accept, jev);

    expect(jev.readPairs).not.toHaveBeenCalled();
    expect(run.statusMessage).toBe(`Sync completed: 704; ${PAIRED}; ${CROWDED}`);
  });

  it('waits for the next run when a Cancel comes before it, and says so', async () => {
    const run = ended(705);
    runningSyncs.set(10, run);
    vi.mocked(drainPairing).mockImplementationOnce(async () => {
      run.cancel = true;
      return { places: 2, wholeCatalogue: false, open: 1, fromWikidata: 0, fromList: 0 };
    });
    // As the controller answers a run cancelled already: nothing asked, everything left.
    jev.readPairs.mockImplementationOnce(async ({ isCancelled }) => (
      isCancelled() ? { read: 0, places: 0, left: 5, kept: 1 } : { read: 5, places: 5, left: 0, kept: 1 }
    ));

    await afterRun(10, [10], accept, jev);

    expect(run.statusMessage).toBe(`Sync completed: 705; ${PAIRED}; the reading of near pairs with Jev waits for the next run; the display of crowded cities waits for the next run`);
  });

  it('names a failed reading and still runs the steps after it', async () => {
    const run = ended(706);
    runningSyncs.set(10, run);
    jev.readPairs.mockRejectedValueOnce(new Error('the database went away'));

    await afterRun(10, [10], accept, jev);

    expect(run.status).toBe('complete');
    expect(run.statusMessage).toBe(`Sync completed: 706; ${PAIRED}; the reading of near pairs with Jev failed; the server log has the cause; ${CROWDED}`);
  });
});

describe("the catalogue's answer to the near pairs Jev is sure of, after the reading (ADR-0291)", () => {
  const PAIRED = '2 changed places paired again with near places, 1 near pair open among them';
  const CROWDED = '124 places crowded out of crowded cities';
  beforeEach(() => {
    vi.useFakeTimers();
    runningSyncs.clear();
    mockedQuery.mockReset();
    vi.mocked(refreshCrowding).mockClear();
    jev.readPairs.mockClear();
    jev.answerPairs.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  /** The closing line of a run whose answers came to `answers`. */
  async function closingLine(logId: number, answers: { answered: number; left: number }): Promise<string | undefined> {
    const run = ended(logId);
    runningSyncs.set(10, run);
    jev.answerPairs.mockResolvedValueOnce(answers);
    await afterRun(10, [10], accept, jev);
    return run.statusMessage;
  }

  it('answers right after the reading, and says how many it answered and how many are left', async () => {
    expect(await closingLine(711, { answered: 85, left: 2 }))
      .toBe(`Sync completed: 711; ${PAIRED}; answered 85 near pairs two places on Jev's reading, 2 left for the next run; ${CROWDED}`);
    const [answered] = jev.answerPairs.mock.invocationCallOrder;
    expect(answered).toBeGreaterThan(jev.readPairs.mock.invocationCallOrder[0]);
    expect(answered).toBeLessThan(vi.mocked(refreshCrowding).mock.invocationCallOrder[0]);
  });

  it('counts one pair as one, and says nothing where the rule took none', async () => {
    expect(await closingLine(712, { answered: 1, left: 0 }))
      .toBe(`Sync completed: 712; ${PAIRED}; answered 1 near pair two places on Jev's reading; ${CROWDED}`);
    expect(await closingLine(713, { answered: 0, left: 0 })).toBe(`Sync completed: 713; ${PAIRED}; ${CROWDED}`);
  });

  it('answers nothing where AI Settings turned it off, whatever was read before', async () => {
    const run = ended(714);
    runningSyncs.set(10, run);
    // Off for the reading and for the answers on it.
    jevSwitch.on.mockResolvedValueOnce(false).mockResolvedValueOnce(false);

    await afterRun(10, [10], accept, jev);

    expect(jev.answerPairs).not.toHaveBeenCalled();
    expect(run.statusMessage).toBe(`Sync completed: 714; ${PAIRED}; ${CROWDED}`);
  });

  it('leaves the pairs to the next run when a Cancel reaches it, and says so', async () => {
    const run = ended(715);
    runningSyncs.set(10, run);
    jev.readPairs.mockImplementationOnce(async () => {
      run.cancel = true;
      return { read: 5, places: 5, left: 0, kept: 1 };
    });
    // As the pass answers a run cancelled already: nothing answered, every pair left.
    jev.answerPairs.mockImplementationOnce(async ({ isCancelled }) => (isCancelled() ? { answered: 0, left: 3 } : { answered: 3, left: 0 }));

    await afterRun(10, [10], accept, jev);

    expect(run.statusMessage).toBe(`Sync completed: 715; ${PAIRED}; read 5 near pairs with Jev, 1 kept; 3 near pairs Jev is sure of wait for the next run; the display of crowded cities waits for the next run`);
  });

  it('names failed answers and still runs the steps after them', async () => {
    const run = ended(716);
    runningSyncs.set(10, run);
    jev.answerPairs.mockRejectedValueOnce(new Error('the database went away'));

    await afterRun(10, [10], accept, jev);

    expect(run.status).toBe('complete');
    expect(run.statusMessage).toBe(`Sync completed: 716; ${PAIRED}; the answering of near pairs on Jev's reading failed; the server log has the cause; ${CROWDED}`);
  });
});

describe('the outlines of the places the runs moved or gave an item (#3293)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    runningSyncs.clear();
    mockedQuery.mockReset();
    vi.mocked(readPlacesOutlines).mockClear();
    vi.mocked(drainPairing).mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('reads once for the pass, over every run\'s moved places, before the pairing', async () => {
    const first = { ...ended(501), moved: [2914, 4100] };
    const second = { ...ended(502), moved: [2914, 2909] };
    runningSyncs.set(3, first);
    runningSyncs.set(6, second);

    await afterRun(3, [3, 6], accept);

    expect(readPlacesOutlines).toHaveBeenCalledTimes(1);
    expect(readPlacesOutlines).toHaveBeenCalledWith([2909, 2914, 4100], expect.anything());
    expect(vi.mocked(readPlacesOutlines).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(drainPairing).mock.invocationCallOrder[0]);
    expect(second.statusMessage).toMatch(/^Sync completed: 502; 1 outline read again from OpenStreetMap; 2 changed places paired again/);
  });

  it('reads nothing where no run moved a place, and says nothing of it', async () => {
    const run = ended(503);
    runningSyncs.set(4, { ...run, moved: [] });
    runningSyncs.set(5, run);

    await afterRun(4, [4, 5], accept);

    expect(readPlacesOutlines).not.toHaveBeenCalled();
    expect(run.statusMessage).not.toMatch(/outline/);
  });

  it('says the outlines wait where no layer is held, and still pairs', async () => {
    const run = { ...ended(504), moved: [2914] };
    runningSyncs.set(4, run);
    vi.mocked(readPlacesOutlines).mockResolvedValueOnce(null);

    await afterRun(4, [4], accept);

    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.statusMessage).toMatch(/^Sync completed: 504; no OpenStreetMap layer is held, so the outlines and lines wait for its first build; 2 changed places/);
  });

  it('names a failed read and still pairs', async () => {
    const run = { ...ended(505), moved: [2914] };
    runningSyncs.set(4, run);
    vi.mocked(readPlacesOutlines).mockRejectedValueOnce(new Error('the database went away'));

    await afterRun(4, [4], accept);

    expect(drainPairing).toHaveBeenCalledTimes(1);
    expect(run.status).toBe('complete');
    expect(run.statusMessage).toMatch(/^Sync completed: 505; the reading of the places' outlines and lines failed; the server log has the cause; 2 changed places/);
  });

  it('reads after a World Heritage run\'s search, whose items the parts\' fourth tier reads', async () => {
    const run = { ...ended(506), moved: [2914] };
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }] });

    await afterRun(1, [1], accept);

    expect(vi.mocked(runComponentItemSearch).mock.invocationCallOrder.at(-1))
      .toBeLessThan(vi.mocked(readPlacesOutlines).mock.invocationCallOrder[0]);
  });

  it('reads the parts the search\'s answers gave an item with the moved places, though the run moved none of them', async () => {
    const run = { ...ended(507), moved: [4100] };
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }, { id: 5002 }] });
    vi.mocked(runComponentItemSearch).mockImplementationOnce(async (_shown, _operation, scope) => {
      scope.onConfirmed?.([2914]);
      scope.onConfirmed?.([2909]);
      return { sentence: '2 components took an item', candidates: 2, queries: 7 };
    });

    await afterRun(1, [1], accept);

    expect(readPlacesOutlines).toHaveBeenCalledWith([2909, 2914, 4100], expect.anything());
  });

  it('reads the parts a search gave an item before it failed: their answers are committed', async () => {
    const run = ended(509);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }] });
    vi.mocked(runComponentItemSearch).mockImplementationOnce(async (_shown, _operation, scope) => {
      scope.onConfirmed?.([2914]);
      throw new Error('Wikidata went away');
    });

    await afterRun(1, [1], accept);

    expect(readPlacesOutlines).toHaveBeenCalledWith([2914], expect.anything());
  });

  it('reads nothing for a search whose answers gave no part an item, where no place moved', async () => {
    const run = ended(508);
    runningSyncs.set(1, run);
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5001 }] });
    vi.mocked(runComponentItemSearch).mockResolvedValueOnce({ sentence: 'no candidate', candidates: 0, queries: 3 });

    await afterRun(1, [1], accept);

    expect(readPlacesOutlines).not.toHaveBeenCalled();
  });
});
