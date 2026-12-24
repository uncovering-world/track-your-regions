/**
 * When a part of a World Heritage site joined the List, as it is worked out
 * and as the part's record holds it (#3562, ADR-0322).
 */

import type { ListingBasis } from '../../../db/listingWriter.js';
import { CURATOR_SOURCE_ID } from '../../../db/membership.js';

/** When a part joined: the year of the decision that brought it and what a run knew it by, none where a curator set it, or `not-known`. */
export type ListingStart = { year: number; basis: ListingBasis | null } | 'not-known';

/** What a part's record holds of its listing's start. */
export interface HeldStart {
  /** Null where it is not known, and where the record holds no listing (`with_site`). */
  year: number | null;
  /** The record holds no listing: the part joined with its site. */
  with_site: boolean;
  basis: ListingBasis | null;
  /** A curator dated or closed the listing: the run leaves it. */
  settled: boolean;
}

/** `HeldStart` of a record in JSON, over its first listing joined as `rl` (`HELD_START_JOIN`). */
export const HELD_START_SQL = `jsonb_build_object(
  'year', rl.from_year, 'with_site', rl.record_id IS NULL, 'basis', rl.from_basis,
  'settled', COALESCE(rl.ended OR rl.decided_at IS NOT NULL OR rl.source_id = ${CURATOR_SOURCE_ID}, false))`;
export const HELD_START_JOIN = 'LEFT JOIN record_listings rl ON rl.record_id = rec.id AND rl.ordinal = 1';
