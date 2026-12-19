/**
 * The drain an answer asks for, off its request (#2719): run after the caller
 * returns, one at a time, one more for an answer that arrives while one runs,
 * and awaited by the queue's read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./mergeProposalFinder.js', () => ({ drainPairing: vi.fn() }));

import { drainPairing } from './mergeProposalFinder.js';
import { pairAfterCommit, pairingSettled } from './pairingAfterCommit.js';

const drain = vi.mocked(drainPairing);
const done = { places: 1, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 };

/** A drain that ends when the test says so. */
function heldDrain(): () => void {
  let release!: () => void;
  drain.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(done); }));
  return () => release();
}

beforeEach(async () => {
  await pairingSettled();
  drain.mockReset();
  drain.mockResolvedValue(done);
});

describe('pairing after an answer has committed', () => {
  it('drains after the caller has returned, not during its call', async () => {
    pairAfterCommit();
    expect(drain).not.toHaveBeenCalled();
    await pairingSettled();
    expect(drain).toHaveBeenCalledTimes(1);
  });

  it('asks for one more drain, not a second at once, when answers arrive while one runs', async () => {
    const release = heldDrain();
    pairAfterCommit();
    await vi.waitFor(() => expect(drain).toHaveBeenCalledTimes(1));
    // Three answers while the first drain holds: one drain after it pairs what they marked.
    pairAfterCommit();
    pairAfterCommit();
    pairAfterCommit();
    expect(drain).toHaveBeenCalledTimes(1);
    release();
    await pairingSettled();
    expect(drain).toHaveBeenCalledTimes(2);
  });

  it('holds a reader until the drain an answer asked for has written its pairs', async () => {
    const release = heldDrain();
    pairAfterCommit();
    let settled = false;
    const reader = pairingSettled().then(() => { settled = true; });
    await vi.waitFor(() => expect(drain).toHaveBeenCalledTimes(1));
    expect(settled).toBe(false);
    release();
    await reader;
    expect(settled).toBe(true);
  });

  it('lets a reader through at once when no drain is asked for', async () => {
    await expect(pairingSettled()).resolves.toBeUndefined();
    expect(drain).not.toHaveBeenCalled();
  });
});
