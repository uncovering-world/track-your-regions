/**
 * The queue's counts with the stepped-aside rows taken out (#2718), so the tab, the toolbar and
 * the chips drop by one at the press rather than at the re-read.
 *
 * Only the rows a read still holds are taken out: once the server has counted an answer, its
 * row is gone from the read and the server's own count already says so. Each chip is told what
 * the row is under, where the row itself says it: its kind of question (a waiting row's each
 * gated kind, as the server counts it), its run, and the run's source. A row's regions are not
 * on it, so the region chip keeps its count until the queue is read again.
 */

import type { QueueFacets } from '../../api/reviewQueue';
import { serverRowOf, type QueueRow } from './queueRows';

type Facets = QueueFacets;

/** One less, never below none. */
function less(count: number, by: number): number {
  return Math.max(0, count - by);
}

/** How many of `rows` each value counts, by `valuesOf`. */
function tally<K>(rows: readonly QueueRow[], valuesOf: (row: QueueRow) => readonly K[]): Map<K, number> {
  const counts = new Map<K, number>();
  for (const row of rows) for (const value of valuesOf(row)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** The kinds a row is counted under, in the server's words: a waiting row by each of its gated kinds. */
function kindsOf(row: QueueRow): string[] {
  if (row.kind === 'waiting') return row.subs;
  const server = serverRowOf(row.key);
  return server ? [server.split(':')[0]] : [];
}

/** The total and the facets the first page carries, less the rows stepped aside that it still counts. */
export function countsWithout(
  total: number,
  facets: Facets | undefined,
  aside: readonly QueueRow[],
): { total: number; facets: Facets | undefined } {
  if (aside.length === 0) return { total, facets };
  if (!facets) return { total: less(total, aside.length), facets };
  const byKind = tally(aside, kindsOf);
  const byRun = tally(aside, row => (row.runId === null ? [] : [row.runId]));
  const sourceOfRun = new Map(facets.run.map(run => [run.id, run.sourceId]));
  const bySource = tally(aside, row => {
    const source = row.runId === null ? undefined : sourceOfRun.get(row.runId);
    return source === undefined ? [] : [source];
  });
  return {
    total: less(total, aside.length),
    facets: {
      ...facets,
      kind: facets.kind.map(item => ({ ...item, count: less(item.count, byKind.get(item.kind) ?? 0) })),
      run: facets.run.map(item => ({ ...item, count: less(item.count, byRun.get(item.id) ?? 0) })),
      source: facets.source.map(item => ({ ...item, count: less(item.count, bySource.get(item.id) ?? 0) })),
    },
  };
}
