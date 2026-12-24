/**
 * A read-only preview of a branch starts none of the boot's writers (#2966),
 * where an ordinary boot starts every one: the closers of what a previous
 * process left running, the pairing drain, the placement of the world views whose regions changed, the search over a new Wikidata
 * copy, the standing sweep, the erasure of the accounts due (#1176) and the timers. The test stack's boot writes once
 * and starts no timer (#2780).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';

const writers = vi.hoisted(() => ({
  closeOrphanedSyncLogs: vi.fn(async () => ({ closed: 0 })),
  closeOrphanedBuilds: vi.fn(async () => 0),
  closeOrphanedComputations: vi.fn(async () => 0),
  drainPairing: vi.fn(async () => ({ places: 0, wholeCatalogue: false })),
  placeChangedWorldViews: vi.fn(async () => undefined),
  sweepStanding: vi.fn(async () => undefined),
  eraseDueAccounts: vi.fn(async () => undefined),
  deleteExpiredSignUpLinks: vi.fn(async () => undefined),
  deleteExpiredResetLinks: vi.fn(async () => undefined),
  findUserByEmail: vi.fn(async () => null),
  markKeptKeysStale: vi.fn(async () => undefined),
  searchComponentsOfNewCopy: vi.fn(async () => undefined),
}));

vi.mock('./services/sync/syncUtils.js', () => ({
  closeOrphanedSyncLogs: writers.closeOrphanedSyncLogs,
}));
vi.mock('./services/dumps/ledger.js', () => ({ closeOrphanedBuilds: writers.closeOrphanedBuilds }));
vi.mock('./controllers/worldView/computationLedger.js', () => ({ closeOrphanedComputations: writers.closeOrphanedComputations }));
vi.mock('./services/sync/mergeProposalFinder.js', () => ({ drainPairing: writers.drainPairing, pairingSentence: () => '' }));
vi.mock('./services/sync/regionChangePlacement.js', () => ({
  REGION_CHANGES_EVERY_MS: 300_000, placeChangedWorldViews: writers.placeChangedWorldViews,
}));
vi.mock('./services/standingSweep.js', () => ({ STANDING_SWEEP_MS: 3_600_000, sweepStanding: writers.sweepStanding }));
vi.mock('./services/accountDeletion.js', () => ({ ERASURE_EVERY_MS: 3_600_000, eraseDueAccounts: writers.eraseDueAccounts }));
vi.mock('./services/signUpLinks.js', () => ({ deleteExpiredSignUpLinks: writers.deleteExpiredSignUpLinks }));
vi.mock('./services/accountPassword.js', () => ({ deleteExpiredResetLinks: writers.deleteExpiredResetLinks }));
vi.mock('./services/authService.js', () => ({ findUserByEmail: writers.findUserByEmail }));
vi.mock('./services/adminBootstrap.js', () => ({ maybePromoteToAdmin: vi.fn() }));
vi.mock('./controllers/experience/reviewQueueKept.js', () => ({ markKeptKeysStale: writers.markKeptKeysStale }));
vi.mock('./controllers/admin/newCopySearch.js', () => ({
  NEW_COPY_EVERY_MS: 600_000, searchComponentsOfNewCopy: writers.searchComponentsOfNewCopy,
}));

import { startBootWriters } from './bootWriters.js';

const query = vi.fn(async () => ({ rowCount: 0, rows: [] }));
const pool = { query } as unknown as Pool;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the boot writers', () => {
  it('start nothing in a read-only preview: no closer, no statement, no drain, no timer', async () => {
    await startBootWriters(pool, { PREVIEW_READ_ONLY: '1', ADMIN_EMAIL: 'admin@example.test' });
    for (const writer of Object.values(writers)) expect(writer).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('start every closer, the import runs statement, the drain and the sweeps on an ordinary boot', async () => {
    await startBootWriters(pool, { ADMIN_EMAIL: 'admin@example.test' });
    expect(writers.closeOrphanedSyncLogs).toHaveBeenCalled();
    expect(writers.closeOrphanedBuilds).toHaveBeenCalled();
    expect(writers.closeOrphanedComputations).toHaveBeenCalled();
    expect(writers.markKeptKeysStale).toHaveBeenCalled();
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE import_runs'));
    expect(writers.drainPairing).toHaveBeenCalled();
    expect(writers.sweepStanding).toHaveBeenCalled();
    expect(writers.searchComponentsOfNewCopy).toHaveBeenCalled();
    expect(writers.findUserByEmail).toHaveBeenCalledWith('admin@example.test');
    expect(writers.eraseDueAccounts).toHaveBeenCalledTimes(1);
    expect(writers.placeChangedWorldViews).toHaveBeenCalledTimes(1);
    // The drain, the changed world views, the look for a new Wikidata copy, the standing sweep, the token cleanup and the erasure keep running.
    expect(vi.getTimerCount()).toBe(6);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(writers.eraseDueAccounts).toHaveBeenCalledTimes(2);
    // The links of letters nobody used, and the address of a sign-up nobody finished, go at boot and every six hours.
    const cleanups = [writers.deleteExpiredSignUpLinks, writers.deleteExpiredResetLinks];
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 3_600_000);
    for (const cleanup of cleanups) expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('write once and start no timer where the timers are off, as on the test stack', async () => {
    await startBootWriters(pool, { BOOT_TIMERS: 'off' });
    expect(writers.closeOrphanedSyncLogs).toHaveBeenCalled();
    expect(writers.drainPairing).toHaveBeenCalledTimes(1);
    expect(writers.placeChangedWorldViews).toHaveBeenCalledTimes(1);
    expect(writers.searchComponentsOfNewCopy).toHaveBeenCalledTimes(1);
    expect(writers.sweepStanding).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
