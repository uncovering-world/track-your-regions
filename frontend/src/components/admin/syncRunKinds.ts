/**
 * What the source card says about each kind of run it follows: a sync, a
 * picture repair, and the search for World Heritage components' items (#1272).
 * One table, so a new kind of run is given all of its sentences at once rather
 * than falling through to a sync's.
 */

import type { SyncStatus } from '../../api/admin';

export type RunKind = NonNullable<SyncStatus['kind']>;

interface RunWords {
  /** The run as the subject of "… failed" or "… was cancelled". */
  subject: string;
  /** The chip while it runs; a sync says whether it writes. */
  running: (dryRun: boolean) => string;
  /** The alert once it has finished, from the run's own last words; a sync says whether it wrote. */
  finished: (message: string | undefined, dryRun: boolean) => string;
}

export const RUN_WORDS: Record<RunKind, RunWords> = {
  sync: {
    subject: 'The sync',
    running: (dryRun) => (dryRun ? 'Previewing...' : 'Syncing...'),
    finished: (message, dryRun) => [
      dryRun ? 'Preview completed. It wrote nothing.' : 'Sync completed. Every place it wrote is in its regions already.',
      ...(message ? [`${message.replace(/\.$/, '')}.`] : []),
    ].join(' '),
  },
  repair: {
    subject: 'The picture repair',
    running: () => 'Fixing pictures...',
    finished: (message) => `Pictures repaired: ${message ?? 'done'}.`,
  },
  components: {
    subject: 'The component search',
    running: () => 'Finding component items...',
    finished: (message) => `Component items: ${message ?? 'done'}. Every other candidate waits for a curator's answer.`,
  },
};
