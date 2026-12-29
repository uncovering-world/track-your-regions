/**
 * `RowKind`, on its own so `queueRows.ts` and `feed/rowSpecific.ts` can both name it
 * without importing each other, and so the review address (`utils/appUrl.ts`) reads which
 * rows a `row` can name from the same list. It imports nothing. `queueRows.ts` re-exports
 * the type — every other consumer keeps writing `import type { RowKind } from './queueRows'`.
 */

/** Which question a row asks. `waiting` is the three gated kinds, grouped. */
export const ROW_KINDS = [
  'missing', 'refused', 'conflicts', 'sources', 'waiting', 'withdrawn', 'component-items', 'merge-proposals',
  'pin-question', 'visit-question', 'approximate-points', 'approximate-unhinted', 'find-sites', 'successors', 'held-periods',
  'time-proposals', 'hand-placements', 'series-questions', 'border-asks', 'unplaced-works',
] as const;
export type RowKind = (typeof ROW_KINDS)[number];
