/**
 * What an edit of a world view did to a region, as both sides read it.
 *
 * `REGION_CHANGE_ACTS` is the CHECK list of `region_changes.act` (ADR-0219
 * decision 6): each structural change of a region is a row, written by the
 * one writer of regions in the edit's transaction. A region deleted with its
 * land dropped, merged into the region above it, flattened into its parent,
 * pruned from an imported tree, split, given children, replaced with its view,
 * or closed as an entity (Artsakh, 2024). The backend's generated row type
 * carries the same union from the schema, and
 * `backend/src/db/curationLogActions.test.ts` asks TypeScript whether the two
 * are the same. The curator's card about a hand placement whose region went
 * names the act in words.
 */

export const REGION_CHANGE_ACTS = [
  'deleted', 'merged', 'flattened', 'pruned', 'split', 'gained_children', 'view_replaced', 'closed',
] as const;

export type RegionChangeAct = (typeof REGION_CHANGE_ACTS)[number];
