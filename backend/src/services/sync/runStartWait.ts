/**
 * A run's start waits while a heavy job works in the dump worker (#3285,
 * ADR-0276): a dump build or a world view's geometry computation beside a
 * pass can run the host out of memory. The log row is written only once none
 * works (`openRunLog`, `runInputs.ts`); until then the run's card says what it
 * waits for, and a cancel ends the wait.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { busyWords, HostBusy } from '../dumps/heavyJobs.js';
import type { SyncProgress } from './types.js';

/** How often a waiting run asks again. */
const ASK_EVERY_MS = 15_000;
/** How often a waiting run reads its cancel. */
const CANCEL_EVERY_MS = 1_000;

/** Sleep `ms`, ending at once with a throw when the run is cancelled. */
async function pauseUnlessCancelled(progress: SyncProgress, ms: number): Promise<void> {
  const until = Date.now() + ms;
  for (;;) {
    if (progress.cancel) throw new Error('Cancelled while it waited to start.');
    const left = until - Date.now();
    if (left <= 0) return;
    await sleep(Math.min(CANCEL_EVERY_MS, left));
  }
}

/**
 * Open the run's log with `open`, waiting while it is refused because a heavy
 * job works: the run's card says which, the log says so once each time that
 * changes, and the start is asked again every 15 seconds. Once the log is
 * open, the card says again what it said before the wait.
 */
export async function openWhenHostIsFree<T>(
  progress: SyncProgress,
  logPrefix: string,
  open: () => Promise<T>,
  askEveryMs = ASK_EVERY_MS,
): Promise<T> {
  let said = '';
  const before = progress.statusMessage;
  for (;;) {
    try {
      const opened = await open();
      if (said) progress.statusMessage = before;
      return opened;
    } catch (error) {
      if (!(error instanceof HostBusy)) throw error;
      const words = busyWords(error.jobs);
      if (words !== said) console.log('%s %s', logPrefix, words);
      said = words;
      progress.statusMessage = words;
    }
    await pauseUnlessCancelled(progress, askEveryMs);
  }
}
