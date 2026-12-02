/**
 * The drain a curator's answer asks for, run after the answer has committed and
 * off its request (#2719): the answer responds at once, and the places it
 * marked (`mark_pairing_due()`) are paired with near places a moment later, in
 * this process.
 *
 * One drain at a time from here, and never one left behind: an answer that
 * arrives while a drain runs asks for one more, which starts when that one
 * ends and pairs whatever was marked meanwhile. The drain itself still holds
 * the pairing rule's row for its transaction (`drainPairing`), so this one, a
 * run's and the periodic one never pair at the same time.
 *
 * A reader of what the drain writes — the review queue's near pairs — waits
 * for it first (`pairingSettled`), so a place an answer marked is paired
 * before the queue is read again, as it was when the answer waited for it.
 */

import { drainPairing } from './mergeProposalFinder.js';

let pending: Promise<void> | null = null;
let again = false;

/**
 * Pair the places marked so far, after the caller's response: a drain on the
 * next turn of the event loop, or one more after the drain running now.
 * Never throws; a failed drain is logged by `drainPairing` and its marks stay
 * for the next.
 */
export function pairAfterCommit(): void {
  if (pending !== null) {
    again = true;
    return;
  }
  pending = (async () => {
    // Let the answer's response go out before the drain takes a connection.
    await new Promise<void>(resolve => setImmediate(resolve));
    try {
      do {
        again = false;
        await drainPairing();
      } while (again);
    } finally {
      // Synchronous after the last check of `again`: no answer can ask for a
      // drain between that check and this line and be left without one.
      pending = null;
    }
  })();
}

/** Resolves once no drain an answer asked for is waiting or running. */
export async function pairingSettled(): Promise<void> {
  while (pending !== null) await pending;
}
