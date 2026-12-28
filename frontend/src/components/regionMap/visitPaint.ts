/**
 * How each region a traveller has been to is painted (ADR-0350).
 *
 * What is ticked and counted is the smallest region, and it alone is filled: a trip to Moscow fills
 * Moscow and never Russia. A region above it only holds it, and is marked by its border and its name.
 */

import type { RegionVisitHow } from '@tyr/shared/visits';

export type VisitPaint = RegionVisitHow | 'holds';

/** What the paint asks of a region's row in the visits' read. */
interface VisitedRow {
  region_id: number;
  parent_region_id: number | null;
  /** How many regions stand directly under it; none makes it one that is counted. */
  parts: number;
}

export function visitPaints(rows: readonly VisitedRow[], states: ReadonlyMap<number, RegionVisitHow>): Map<number, VisitPaint> {
  const parts = new Map(rows.map((row) => [row.region_id, row.parts]));
  return new Map([...states].map(([id, how]) => [id, how === 'counted' && (parts.get(id) ?? 0) > 0 ? 'holds' : how]));
}

/** The counted regions the open level draws no shape for: Moscow while the map draws Europe's countries. */
export function countedElsewhere(
  rows: readonly VisitedRow[], paints: ReadonlyMap<number, VisitPaint>, level: 'all-leaf' | number,
): number[] {
  if (level === 'all-leaf') return [];
  return rows
    .filter((row) => paints.get(row.region_id) === 'counted' && row.parent_region_id !== level)
    .map((row) => row.region_id);
}
