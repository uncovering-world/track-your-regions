/**
 * The time limit of a request's reads (ADR-0296).
 *
 * One stranger's slow read must not hold a connection until it ends by itself:
 * the pool is small, and enough of them leave everybody waiting. So what a
 * `GET`'s handler asks the database runs on connections of its own
 * (`db/index.ts`), where PostgreSQL cancels a statement at
 * `REQUEST_READ_LIMIT_MS`, and the error handler answers 503.
 *
 * The registry marks the handler's work (`api/route.ts`), and the pool reads the
 * mark when a connection is asked for, so no controller names a second pool. The
 * mark ends with the handler: what it started and left running is a job, not the
 * request's read, and takes the jobs' connections, which have no limit. The
 * runs, the builds, the computations and every write a request makes are never
 * marked, and keep the limits they set themselves.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** The longest one statement of a request's read may run. */
export const REQUEST_READ_LIMIT_MS = 30_000;

/** The mark of one request's read: open until its handler has answered. */
interface ReadMark {
  open: boolean;
}

const marks = new AsyncLocalStorage<ReadMark>();

/** Run `work` as a request's read: until it settles, what it asks the pool for is a connection with the time limit. */
export async function asRequestRead<T>(work: () => Promise<T>): Promise<T> {
  const mark: ReadMark = { open: true };
  try {
    return await marks.run(mark, work);
  } finally {
    mark.open = false;
  }
}

/** Whether the code running now is a request's read. */
export const inRequestRead = (): boolean => marks.getStore()?.open ?? false;
