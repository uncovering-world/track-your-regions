/**
 * Who states a period a record or a place holds: its source, or a curator.
 * `decided_at` says that a curator decided it and `decided_by` who, which is
 * null once their account is deleted (ADR-0225, #1176): what a curator decided
 * is asked of `statedByCurator`, never of `decidedBy` alone.
 */

import { CURATOR_SOURCE_ID } from './membership.js';

export interface StatedBy {
  /** The source whose view it is; `CURATOR_SOURCE_ID` for a curator's own. */
  sourceId: number;
  /** The curator who decided it; null for a run's, and once their account is deleted. */
  decidedBy: number | null;
  /** When a stored decision was made, as its row holds it; absent on a run's and on one being made now, which the write dates. */
  decidedAt?: string | null;
}

/** Whether a curator set a period or decided it: no run writes over that. */
export const statedByCurator = (stated: StatedBy): boolean =>
  stated.decidedBy !== null || stated.decidedAt != null || stated.sourceId === CURATOR_SOURCE_ID;

/** `decided_at` to the microsecond, which a JavaScript date does not hold: what `statedByOf` reads. */
export const DECIDED_TEXT = 'decided_at::text AS decided_text';

/** What `statedByOf` reads of a row. */
export interface DecidedRow { source_id: number; decided_by: number | null; decided_text?: string | null }

/** Who states a row's period, off its `source_id`, `decided_by` and `DECIDED_TEXT`. */
export const statedByOf = (row: DecidedRow): StatedBy => ({
  sourceId: row.source_id, decidedBy: row.decided_by, ...(row.decided_text ? { decidedAt: row.decided_text } : {}),
});

/** Refuse a curator's own period no curator is named on, unless it was decided before: a new act names who made it. */
export function requireDecider(stated: StatedBy): void {
  if (stated.sourceId === CURATOR_SOURCE_ID && stated.decidedBy === null && !stated.decidedAt) {
    throw new RangeError("a curator's period names the curator who decided it");
  }
}
