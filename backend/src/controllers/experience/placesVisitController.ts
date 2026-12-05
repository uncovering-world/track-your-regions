/**
 * A traveller's ticks on every place of an object at once: *Mark all* on a
 * card's places, or *Mark all in region* where the card is read inside one.
 *
 * A visit is a row on a place (#2120, ADR-0232 decision 3): a tick on the
 * Temple of Karnak is the temple's visit, and nothing is written for the whole
 * it is a part of. Ancient Thebes reads the temple's visit through its part
 * (`db/visits.ts`), so Map mode and Discover read one record and agree. A tick
 * on one place is `experienceVisitController`'s; this marks the places an
 * object shows, its own pin and its leaves' (`placePinsSql`).
 */

import type { z } from 'zod/v4';
import type { PlacesMarked, PlacesUnmarked, TickedPlace } from '../../api/responses/visited.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { placePinsSql } from '../../db/placePins.js';
import { placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { placeAtWriteSql, removedVisitsOf, removeVisitsOn, tickedPlaceJsonSql } from '../../db/visits.js';
import { notFound } from '../../middleware/errorHandler.js';
import type { experienceIdParamSchema, markAllPlacesQuerySchema } from '../../types/index.js';

/**
 * The places of the object `place` a reader may claim to have been at, as
 * `id`: its own pin and its offered leaves' (`placePinsSql`), under an object
 * the reader may claim (`placeOrPartOfferedSql`), and only those placed in
 * `region` where one is named. What *Mark all* marks and *Unmark all*
 * clears, so neither reaches a visit on a place the traveller is not shown
 * (#2120). `place` and `region` are bound parameters.
 */
function claimablePlacesSql(place: string, region: string | null): string {
  const inRegion = region
    ? `AND EXISTS (SELECT 1 FROM experience_regions er
                    WHERE er.experience_id = pp.pin_id AND er.region_id = ${region})`
    : '';
  return `SELECT pp.pin_id AS id
    FROM ${placePinsSql()} pp
    JOIN experiences e ON e.id = pp.place_id
    WHERE pp.place_id = ${place} AND ${placeOrPartOfferedSql()}
      ${inRegion}`;
}

/**
 * Mark every place of an object visited, or only those in a region
 * POST /api/users/me/visited-experiences/:experienceId/places
 */
export async function markPlacesVisited(
  { params: { experienceId }, query: q, caller }: {
    params: z.output<typeof experienceIdParamSchema>;
    query: z.output<typeof markAllPlacesQuerySchema>;
    caller: Express.User;
  },
): Promise<PlacesMarked> {
  const regionId = q.regionId ?? null;
  const claimable = await pool.query<{ id: number }>(
    claimablePlacesSql('$1', regionId ? '$2' : null),
    regionId ? [experienceId, regionId] : [experienceId],
  );
  if (claimable.rows.length === 0) throw notFound('Experience not found or has no places in this region');

  // One visit per place, in one statement. Each place is read again as the
  // visit is written, under a share lock: a merge folding it commits first and
  // the place it folded is skipped (#2120). `ticked` is the places the marking
  // gave a visit, each at its pin.
  const written = await pool.query<{ marked: number; ticked: TickedPlace[] }>(`
    WITH places AS (SELECT e.id FROM experiences e
                     WHERE e.id = ANY($2::int[]) AND e.merged_into_id IS NULL FOR SHARE OF e),
    visits AS (
      INSERT INTO user_visited_experiences (user_id, experience_id, marked_at)
      SELECT $1, places.id, NOW() FROM places
      ON CONFLICT (user_id, experience_id) DO NOTHING
      RETURNING experience_id
    )
    SELECT (SELECT count(*)::int FROM places) AS marked,
           COALESCE((SELECT json_agg(${tickedPlaceJsonSql('e')} ORDER BY e.id)
                       FROM visits JOIN experiences e ON e.id = visits.experience_id), '[]'::json) AS ticked
  `, [caller.id, claimable.rows.map(row => row.id)]);
  const placesMarked = written.rows[0]?.marked ?? 0;
  if (placesMarked === 0) throw notFound('Experience not found or has no places in this region');

  return {
    success: true,
    experienceId,
    regionId,
    placesMarked,
    // A place that stands nowhere offers no date (`tickedPlaceJsonSql`).
    ticked: written.rows[0].ticked.filter(Boolean),
  };
}

/**
 * Unmark every place of an object, or only those in a region
 * DELETE /api/users/me/visited-experiences/:experienceId/places
 */
export async function unmarkPlacesVisited(
  { params: { experienceId }, query: q, caller }: {
    params: z.output<typeof experienceIdParamSchema>;
    query: z.output<typeof markAllPlacesQuerySchema>;
    caller: Express.User;
  },
): Promise<PlacesUnmarked> {
  const regionId = q.regionId ?? null;

  // The places whose visits are cleared, as *Mark all* finds them: in one
  // region, its places there; everywhere, the object itself and its places, so
  // no place it shows keeps it visited. One client, so the count reads what
  // the delete left.
  const client = await pool.connect();
  let unusable: Error | undefined;
  let placesUnmarked: number;
  let removed: ReturnType<typeof removedVisitsOf>;
  try {
    await client.query('BEGIN');
    // Each read under a share lock, as every visit write reads what it writes
    // for: a merge folding a place commits first, and the row read again after
    // the wait is a folded place whose visits the merge's Undo keeps, so the
    // fold is asked of the locked row itself.
    const shown = `SELECT e.id FROM experiences e
                    WHERE e.id IN (${claimablePlacesSql('$2', regionId ? '$3' : null)})
                      AND e.merged_into_id IS NULL FOR SHARE OF e`;
    // The object itself, whose card the click is on, only while a reader may
    // be shown it: a stale page never clears a folded or refused place's visit.
    const place = placeAtWriteSql('$2', 'e.id', placeOrPartOfferedSql());
    const places = regionId
      ? 'SELECT shown.id FROM shown'
      : 'SELECT place.id FROM place UNION SELECT shown.id FROM shown';
    // Nothing is deleted where the Undo could not put it all back (#2120).
    const cleared = await removeVisitsOn(client, `
      WITH shown AS (${shown})${regionId ? '' : `, place AS (${place})`}
      SELECT v.id FROM user_visited_experiences v
       WHERE v.user_id = $1 AND v.experience_id IN (${places}) FOR UPDATE OF v
    `, regionId ? [caller.id, experienceId, regionId] : [caller.id, experienceId]);
    removed = cleared[0].taken_visits === 0 ? [] : removedVisitsOf(cleared);
    await client.query('COMMIT');
    // How many places lost their tick, the object's own among them.
    placesUnmarked = removed.length;
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled: it
    // would otherwise carry an open transaction into the next request.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  return { success: true, experienceId, regionId, placesUnmarked, removed };
}
