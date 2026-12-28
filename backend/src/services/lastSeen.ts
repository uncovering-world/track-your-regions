/**
 * When each signed-in person was last here (`users.last_seen_at`), kept to a
 * few minutes and never at the cost of the requests it is read from.
 *
 * Every authenticated request calls `markSeen`, and an open admin panel sends
 * several a second. A write for each of them queued on the one row of `users`
 * and, on a busy disk, held 19 of the pool's 20 connections, so a run of the
 * catalogue found none. So a person is written at most once in
 * `SEEN_EVERY_MS`, and everybody waiting is written by one statement, the next
 * sent only when the last has ended: one connection at most, however many
 * people there are and however long the disk takes.
 */

import { pool } from '../db/index.js';
import { isReadOnlyPreview } from '../config/previewMode.js';

/** How long a person's last visit stands before a request writes it again. */
export const SEEN_EVERY_MS = 5 * 60 * 1000;

/** When each person was last written, or taken to be, by this process. */
const seenAt = new Map<number, number>();
/** Who the next statement writes. */
let waiting = new Set<number>();
let writing = false;

/** Mark the account seen now, waiting for nothing; a read-only preview of a branch (#2966) touches nothing. */
export function markSeen(userId: number): void {
  if (isReadOnlyPreview()) return;
  const now = Date.now();
  const last = seenAt.get(userId);
  if (last !== undefined && now - last < SEEN_EVERY_MS) return;
  seenAt.set(userId, now);
  waiting.add(userId);
  if (!writing) void writeWaiting();
}

/** Write everybody waiting, one statement after another until nobody is. */
async function writeWaiting(): Promise<void> {
  writing = true;
  while (waiting.size > 0) {
    const ids = [...waiting];
    waiting = new Set();
    try {
      await pool.query('UPDATE users SET last_seen_at = NOW() WHERE id = ANY($1::int[])', [ids]);
    } catch (error) {
      // The next request of each asks again, at once for a write that failed.
      for (const id of ids) seenAt.delete(id);
      console.error('Writing when people were last here failed:', error);
    }
  }
  writing = false;
  forgetOld();
}

/** Drop who has not been here for the interval, so the map holds the people of the last minutes alone. */
function forgetOld(): void {
  const old = Date.now() - SEEN_EVERY_MS;
  for (const [id, at] of seenAt) if (at <= old) seenAt.delete(id);
}
