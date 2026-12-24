/**
 * The regions a reader has visited: /api/users/me/visited-regions, their ticks
 * and how each region of a view reads visited.
 *
 * A tick on a region is a visit on that region (`user_visits.region_id`,
 * ADR-0219 decisions 1 and 3), with trips under it as under a place's
 * (`tripController.ts`): "somewhere in Tuscany, around 2015" is a tick on
 * Toscana with one trip of 2015. Written by `db/visitWriter.ts` alone.
 */

import type { z } from 'zod/v4';
import type {
  MovedRegionVisitAnswered, MovedRegionVisits, PlaceSides, RegionVisitMarked, RegionVisitStates, RegionVisitUnmarked,
  Ticked, VisitedRegion,
} from '../../api/responses/visited.js';
import { pool } from '../../db/index.js';
import { movedTicks, placeSideOf, placeSides, regionVisitStates } from '../../db/regionVisits.js';
import type { UserVisitsRow } from '../../db/schema.generated.js';
import { tickedJsonSql } from '../../db/visits.js';
import { answerMovedTick, removedVisitsOf, removeVisits, tickRegion } from '../../db/visitWriter.js';
import { badRequest, failure, notFound, readFailure } from '../../middleware/errorHandler.js';
import { refusedTick } from '../experience/tripMisfit.js';
import type {
  experienceIdParamSchema, movedRegionVisitAnswerBodySchema, placeSideBodySchema, regionIdParamSchema,
  visitedRegionBodySchema, worldViewIdParamSchema,
} from '../../types/index.js';
import { loggedError } from '../../middleware/loggedError.js';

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

/**
 * How each region of one world view reads visited for the caller (ADR-0219
 * decision 9): every view, the default and the Administrative included, and
 * their own tick where they made one, for the row's checkbox. Read for the
 * caller alone (`regionVisitStates`).
 */
export async function getRegionVisitStates(
  { params: { worldViewId }, caller }: { params: z.output<typeof worldViewIdParamSchema>; caller: Express.User },
): Promise<RegionVisitStates> {
  let rows: Awaited<ReturnType<typeof regionVisitStates>>;
  try {
    rows = await regionVisitStates(caller.id, worldViewId);
  } catch (error) {
    console.error('Error reading visited regions:', loggedError(error));
    throw readFailure(error, 'Failed to get visited regions');
  }
  return rows.map(row => ({
    region_id: row.region_id,
    how: row.how,
    name: row.name,
    parent_region_id: row.parent_region_id,
    parts: row.parts,
    tick: row.ticked ? { marked_at: row.marked_at?.toISOString() ?? null, notes: row.notes } : null,
  }));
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
  return tickRegionAnswer(caller, regionId, body.notes || null);
}

/** The tick of `markRegionVisited`, and of a place's side, with its answer. */
async function tickRegionAnswer(caller: Express.User, regionId: number, notes: string | null): Promise<RegionVisitMarked> {
  let written: Awaited<ReturnType<typeof tickRegion>>;
  try {
    written = await tickRegion(caller.id, regionId, notes);
  } catch (error) {
    console.error('Error marking region as visited:', loggedError(error));
    throw failure('Failed to mark region as visited', 500);
  }
  if (!written.found) throw notFound('Region not found');
  if (!written.placeable) throw failure(UNMAPPED_REGION, 409);
  if (written.untickable) throw refusedTick(written.untickable);
  if (written.marked_at === null) throw failure(UNMAPPED_REGION, 409);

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
 * The caller's places whose ground lies on two or more regions of one world
 * view, each with its sides and whether one is said (ADR-0219 decision 5):
 * "Øresund Bridge: Hovedstaden or Skåne?" on Europe's row and on the
 * bridge's card. Read for the caller alone (`placeSides`).
 */
export async function getPlaceSides(
  { params: { worldViewId }, caller }: { params: z.output<typeof worldViewIdParamSchema>; caller: Express.User },
): Promise<PlaceSides> {
  const rows = await placeSides(caller.id, worldViewId);
  return rows.map(row => ({ experienceId: row.place_id, name: row.name, askedOn: row.asked_on, sides: row.sides }));
}

/** Why a side is refused: a region the place does not lie on, answered as 409 so the traveller reads it. */
export const NOT_A_SIDE = 'This place does not lie in that region. Pick one of the regions shown.';

/**
 * The caller's answer to which side of the place `experienceId` they were on:
 * a region tick of its own on the region named, as `markRegionVisited`
 * makes, answered the same way. Only a region the place's ground lies on is
 * taken (`placeSideOf`), so the Øresund Bridge takes Hovedstaden or Skåne and
 * refuses Sjælland with 409, having written nothing. 404 where the caller has
 * no visit on the place, whoever else has one.
 */
export async function answerPlaceSide(
  { params: { experienceId }, body: { regionId }, caller }: {
    params: z.output<typeof experienceIdParamSchema>;
    body: z.output<typeof placeSideBodySchema>;
    caller: Express.User;
  },
): Promise<RegionVisitMarked> {
  const side = await placeSideOf(caller.id, experienceId, regionId);
  if (side === 'no visit') throw notFound('No visit on this place');
  if (side === 'not a side') throw failure(NOT_A_SIDE, 409);
  return tickRegionAnswer(caller, regionId, null);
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

/** Why a moved tick's answer is refused: a region chosen that the tick was not offered. */
export const NOT_OFFERED = 'One of the regions chosen is not one this visit was offered. Pick from the regions shown.';

/**
 * The caller's ticks that an edit of a world view moved and turned lighter,
 * still asked about (ADR-0219 decision 6): "Tuscany was divided in three.
 * Which were you in?". Read for the caller alone (`movedTicks`).
 */
export async function getMovedRegionVisits({ caller }: { caller: Express.User }): Promise<MovedRegionVisits> {
  const rows = await movedTicks(caller.id, caller.role === 'admin');
  return rows.map(row => ({
    regionId: row.region_id,
    regionName: row.region_name,
    worldViewId: row.world_view_id,
    worldViewName: row.world_view_name,
    formerRegionName: row.former_region_name,
    change: row.act && row.decided_at ? { act: row.act, decidedAt: row.decided_at.toISOString() } : null,
    offers: row.offers,
    markedAt: row.marked_at.toISOString(),
    notes: row.notes,
    trips: row.trips,
  }));
}

/**
 * The caller's answer to the tick an edit moved onto the region `regionId`:
 * the offered regions they were in, each given a visit with the tick's note
 * and trips, or none, which leaves the tick where it is. The tick is asked no
 * more either way. 404 where the caller holds no such tick; 400 where a region
 * chosen was not offered, having written nothing.
 */
export async function answerMovedRegionVisit(
  { params: { regionId }, body, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    body: z.output<typeof movedRegionVisitAnswerBodySchema>;
    caller: Express.User;
  },
): Promise<MovedRegionVisitAnswered> {
  const answered = await answerMovedTick(caller.id, regionId, body.regionIds);
  if (!answered.found) throw notFound('No moved visit on this region');
  if (answered.refused) throw badRequest(NOT_OFFERED);
  return { ticked: answered.ticked };
}
