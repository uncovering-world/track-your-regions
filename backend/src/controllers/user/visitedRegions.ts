/**
 * The regions a reader has marked visited: /api/users/me/visited-regions.
 *
 * A tick on a region is a visit on that region (`user_visits.region_id`,
 * ADR-0219 decisions 1 and 3), with trips under it as under a place's
 * (`tripController.ts`): "somewhere in Tuscany, around 2015" is a tick on
 * Toscana with one trip of 2015. Written by `db/visitWriter.ts` alone.
 */

import type { z } from 'zod/v4';
import type {
  RegionVisitMarked, RegionVisitUnmarked, Ticked, VisitedRegion, VisitedRegions,
} from '../../api/responses/visited.js';
import { pool } from '../../db/index.js';
import type { UserVisitsRow } from '../../db/schema.generated.js';
import { tickedJsonSql } from '../../db/visits.js';
import { removedVisitsOf, removeVisits, tickRegion } from '../../db/visitWriter.js';
import { failure, notFound } from '../../middleware/errorHandler.js';
import type { regionIdParamSchema, visitedRegionBodySchema, worldViewIdParamSchema } from '../../types/index.js';

/**
 * Why a region with neither a division nor an outline takes no tick
 * (ADR-0219 decision 3): nothing on the map stands for it, and nothing could
 * be read from a tick on it. The screen offers no tick there.
 */
export const UNMAPPED_REGION = 'This region is not on the map yet, so it cannot be marked visited.';

/** A visited region as the region statements select it. */
type VisitedRegionRow = Pick<UserVisitsRow, 'marked_at' | 'notes'> & { region_id: number };

/** A visited region as the answer declares it, key by key. */
function visitedRegionOf(row: VisitedRegionRow): VisitedRegion {
  return { region_id: row.region_id, marked_at: row.marked_at.toISOString(), notes: row.notes };
}

/** The caller's visited regions in one world view. */
export async function getVisitedRegionsInWorldView(
  { params: { worldViewId }, caller }: { params: z.output<typeof worldViewIdParamSchema>; caller: Express.User },
): Promise<VisitedRegions> {
  let rows: VisitedRegionRow[];
  try {
    const result = await pool.query<VisitedRegionRow>(
      `SELECT v.region_id, v.marked_at, v.notes
       FROM user_visits v
       JOIN regions r ON r.id = v.region_id
       WHERE v.user_id = $1 AND r.world_view_id = $2
       ORDER BY v.marked_at DESC`,
      [caller.id, worldViewId],
    );
    rows = result.rows;
  } catch (error) {
    console.error('Error getting visited regions:', error);
    throw failure('Failed to get visited regions', 500);
  }
  return rows.map(visitedRegionOf);
}

/**
 * Mark a region visited, or refresh the mark and keep its notes unless new
 * ones are given. Only a region with ground to read the tick from, a
 * division or an outline (ADR-0219 decision 3): 4,000 of the Wikivoyage
 * view's 4,301 regions have neither and are refused, in words.
 */
export async function markRegionVisited(
  { params: { regionId }, body, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    body: z.output<typeof visitedRegionBodySchema>;
    caller: Express.User;
  },
): Promise<RegionVisitMarked> {
  let written: Awaited<ReturnType<typeof tickRegion>>;
  try {
    written = await tickRegion(caller.id, regionId, body.notes || null);
  } catch (error) {
    console.error('Error marking region as visited:', error);
    throw failure('Failed to mark region as visited', 500);
  }
  if (!written.found) throw notFound('Region not found');
  if (!written.placeable || written.marked_at === null) throw failure(UNMAPPED_REGION, 409);

  // Only a visit the tick made offers a date, at the region's anchor; a
  // region with none yet (its outline waits to be computed) offers none.
  const ticked = written.inserted
    ? (await pool.query<{ ticked: Ticked | null }>(
      `SELECT ${tickedJsonSql({ of: 'region', id: 'r.id' }, 'r.name', 'r.anchor_point')} AS ticked FROM regions r WHERE r.id = $1`,
      [regionId],
    )).rows[0]?.ticked ?? null
    : null;
  return {
    ...visitedRegionOf({ region_id: regionId, marked_at: written.marked_at, notes: written.notes }),
    ticked: ticked ? [ticked] : [],
  };
}

/**
 * Take a region's visited mark away, with its trips, which the answer
 * carries for the untick's Undo (#2120). A region not marked answers no
 * visit removed.
 */
export async function unmarkRegionVisited(
  { params: { regionId }, caller }: { params: z.output<typeof regionIdParamSchema>; caller: Express.User },
): Promise<RegionVisitUnmarked> {
  const rows = await removeVisits(
    'SELECT v.id FROM user_visits v WHERE v.user_id = $1 AND v.region_id = $2 FOR UPDATE OF v',
    [caller.id, regionId],
  );
  return { success: true, regionId, removed: rows[0].taken_visits === 0 ? [] : removedVisitsOf(rows) };
}
