/**
 * A traveller's visits, read one way everywhere (#2120): Map mode's ticks and
 * row state, Discover's list and button, a place's progress and a curator's
 * question whether anyone had been there.
 *
 * A visit is one row of `user_visited_experiences` on the place the traveller
 * ticked: a part, a cast of a work, a place of one point, or a whole ticked
 * as a whole. Nothing is written for a whole when one of its parts is ticked:
 * the whole is visited once a place below it is, at any depth, and its count
 * is read from its offered leaves (`whole_leaves`, ADR-0206). A place a ticked
 * place lies within is visited too, read and never stored (#2125, ADR-0219
 * decision 9): Palace Square after a visit to the Alexander Column. A point
 * counts as visited when its own place is. A visit on a place a merge folded
 * is kept for the merge's undo and never read.
 */

import type { PoolClient } from 'pg';
import { periodOf } from '@tyr/shared/lifetime';
import { pool, rollbackQuietly } from './index.js';
import { hasPinSql } from './readerPredicates.js';
import { placeStandsAtSql } from './placePins.js';
import { badRequest, notFound } from '../middleware/errorHandler.js';
import { RESTORE_LIMITS, TOO_MUCH_TO_UNDO } from '../types/trips.js';

/** A trip's date as the traveller gave it: a year, a month within it and a day within that, each optional. */
export interface TripDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

/**
 * The outer days of a trip's date, written beside it (`user_visit_trips.first_day`
 * and `last_day`): the first and the last day the date may be, as `periodOf`
 * (`@tyr/shared/lifetime`) counts them, so a trip compares with a place's
 * periods by one order of dates (#2008). March 2022 is 1 to 31 March, 2022 the
 * whole year, and a trip with no date has none. The schema holds the columns
 * to the date (`user_visit_trips_outer_days`), so every writer of a trip's
 * date writes them from here.
 */
export function tripDaysOf(date: TripDate): { first_day: number | null; last_day: number | null } {
  if (date.year === null) return { first_day: null, last_day: null };
  const days = periodOf({ year: date.year, month: date.month, day: date.day, span: null, circa: false });
  return { first_day: days.first, last_day: days.last };
}

/**
 * Whether the leaf of the `whole_leaves` row `wl` is one a card lists among its
 * whole's places: offered, and with a pin (`pinsShownSql`). A leaf a curator
 * made shape `none` keeps an offered point and shows no pin, so neither *Mark
 * all* nor a tick reaches it, and a "k of N" counting it never completes.
 */
function leafListedSql(wl: string): string {
  const leaf = `${wl}_leaf`;
  return `${wl}.offered AND EXISTS (SELECT 1 FROM experiences ${leaf} WHERE ${leaf}.id = ${wl}.leaf_id AND ${hasPinSql(leaf)})`;
}

/**
 * Whether the place `place` is a whole a reader is shown by its parts: one of
 * its offered leaves with a pin (`whole_leaves`, ADR-0206, `leafListedSql`),
 * the places at the bottom of its parts at any depth, has a point a reader is
 * shown. Such a place is
 * ticked by its places, so its row shows its state and ticks nothing (#2120).
 * A leaf whose points are all unread or withdrawn does not count, so a reader
 * never learns from the row that unread parts exist. Read over the leaves, as
 * the card lists a whole's places (`pinsShownSql`, ADR-0211): a whole whose
 * parts are wholes with no point of their own is shown by the places inside
 * them, and its row has no checkbox whose tick would land on no place.
 */
export function showsPartsSql(place: string): string {
  return `EXISTS (SELECT 1 FROM whole_leaves sp_wl WHERE sp_wl.whole_id = ${place} AND ${leafListedSql('sp_wl')})`;
}

/**
 * How many offered leaves the place `place` has, the N of a whole's "k of N"
 * (ADR-0206): places below it at any depth with no parts of their own, a
 * point a reader is shown and a pin its card lists (`leafListedSql`), each
 * counted once however many points it holds.
 * Null on a place with none: a place with no parts, a whole whose parts all
 * wait for a curator, as Wudang's 45 do, and a whole whose parts are only
 * claimed (`listedWholeSql`). A work cast more than once counts its casts, the
 * "stands in 4 places" of *Maman*, never a "k of N" (`castGroupSql`).
 */
export function leafCountSql(place: string): string {
  return `(SELECT NULLIF(count(*), 0)::int FROM whole_leaves lc_wl
            WHERE lc_wl.whole_id = ${place} AND ${leafListedSql('lc_wl')}
              AND (${listedWholeSql(place)} OR ${castGroupSql(place)}))`;
}

/**
 * Whether the place `place` is a whole whose places a source lists in full:
 * one of its leaves is a component of a serial World Heritage site, whose
 * components the World Heritage list publishes, so a "k of N" is shown for it
 * (#2125): the site itself, Seville's with the Giralda a curator added, and a
 * whole above one, as Fujisan's Oshino Hakkai with its ponds. A whole whose
 * parts only a Wikidata statement or a curator claims has no complete list to
 * count against: the Town Hall and Roland on the Marketplace of Bremen,
 * holding the Roland, is visited with it and reads no "1 of 1". Nor does a
 * work cast more than once (`castGroupSql`).
 */
export function listedWholeSql(place: string): string {
  return `EXISTS (SELECT 1 FROM whole_leaves lw_wl
                   JOIN experience_parts lw_p ON lw_p.part_id = lw_wl.leaf_id AND lw_p.reason = 'component'
                  WHERE lw_wl.whole_id = ${place})`;
}

/**
 * Whether the place `place` is a work cast more than once: a whole whose parts
 * are its casts, parts of the reason `copy` (ADR-0225 decision 24, ADR-0232
 * decision 4). Every cast is the work, so a visit to any one is the work seen
 * and no "k of N" is shown (ADR-0206 decision 6): *Maman* in Bilbao is *Maman*
 * seen, never "1 of 4".
 */
export function castGroupSql(place: string): string {
  return `EXISTS (SELECT 1 FROM experience_parts cg_p WHERE cg_p.whole_id = ${place} AND cg_p.reason = 'copy')`;
}

/**
 * Whether the place `place` has a pin of its own (ADR-0218 decision 5): on a
 * whole, an area its parts made, which a reader finds beside its parts. A
 * tick on that pin is a visit on the whole itself (#2120). A serial site,
 * shown by its parts, has none.
 */
export function showsOwnPinSql(place: string): string {
  return `EXISTS (SELECT 1 FROM experiences so_pin WHERE so_pin.id = ${place} AND ${hasPinSql('so_pin')})`;
}

/**
 * The traveller `user`'s visits that count, as a derived table of the visit
 * rows: on a place no merge folded. `user` is an int expression, a bound
 * parameter.
 */
export function liveVisitsSql(user: string): string {
  return `(SELECT lv.* FROM user_visited_experiences lv
             JOIN experiences lv_place ON lv_place.id = lv.experience_id
            WHERE lv.user_id = ${user} AND lv_place.merged_into_id IS NULL)`;
}

/**
 * The places the traveller `user` has visited, as three CTEs for a `WITH`
 * (ADR-0206 decision 1): `ticked`, the places with a visit of their own;
 * `seen`, those and every place one of them lies within
 * (`experience_lies_within`, #2125), the Alexander Column's Palace Square;
 * and `touched`, those and every whole above one at any depth
 * (`place_ancestors()`), each of them visited. A visit on a place since
 * withdrawn counts: the traveller was there. The one statement of what a
 * traveller has visited, for the visit read and a place's own read alike.
 *
 * The walk up is called in FROM on an aggregated array, not on an `ARRAY(...)`
 * subquery: an argument holding a subquery keeps Postgres from inlining the
 * function, and a call it cannot inline is planned as a thousand rows, which
 * turned the caller's per-row EXISTS into hashes over every offered leaf and
 * every point (3.9 ms against 1.1 ms for a traveller of ten visits).
 */
function visitedPlacesCtesSql(user: string): string {
  return `ticked AS MATERIALIZED (SELECT DISTINCT tv.experience_id FROM ${liveVisitsSql(user)} tv),
        seen AS MATERIALIZED (
          SELECT ticked.experience_id FROM ticked
          UNION
          SELECT lw.outer_id FROM experience_lies_within lw JOIN ticked ON ticked.experience_id = lw.inner_id),
        touched AS (
          SELECT seen.experience_id AS place_id FROM seen
          UNION
          SELECT up.place_id FROM (SELECT array_agg(experience_id) AS ids FROM seen) tk
           CROSS JOIN LATERAL place_ancestors(tk.ids) AS up(place_id))`;
}

/**
 * Every place the traveller `user` has visited (`visitedPlacesCtesSql`), with
 * what its row needs: `place_id`, `ticked` (a visit on the place itself),
 * `has_parts` (`showsPartsSql`), `leaves` (its offered leaves, `whole_leaves`)
 * and `leaves_visited` (those the traveller visited, by a visit of their own
 * or to a place within them), which `wholeProgress` turns into its count
 * (`@tyr/shared/visits`, ADR-0206) where the whole's places are listed in full
 * (`listed`, `listedWholeSql`), and `counted_from`, for a place visited only
 * because a ticked place lies within it, the name of one such place, first by
 * name: Palace Square "counted from your visit to the Alexander Column".
 *
 * The walk up is estimated at a few hundred rows, so `has_parts` is asked
 * inside the per-place subquery, where it is one probe per place, and not by
 * the caller over the result, where it was hashed over every point.
 */
export function visitStatesSql(user: string): string {
  return `(WITH ${visitedPlacesCtesSql(user)}
      SELECT touched.place_id,
             EXISTS (SELECT 1 FROM ticked WHERE ticked.experience_id = touched.place_id) AS ticked,
             leaves.has_parts, leaves.leaves, leaves.leaves_visited, ${listedWholeSql('touched.place_id')} AS listed,
             CASE WHEN NOT EXISTS (SELECT 1 FROM ticked WHERE ticked.experience_id = touched.place_id) THEN
               (SELECT inner_place.name FROM experience_lies_within cf
                  JOIN ticked ON ticked.experience_id = cf.inner_id
                  JOIN experiences inner_place ON inner_place.id = cf.inner_id
                 WHERE cf.outer_id = touched.place_id
                 ORDER BY inner_place.name, inner_place.id LIMIT 1) END AS counted_from
        FROM touched
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS leaves,
                 count(*) FILTER (WHERE wl.leaf_id IN (SELECT experience_id FROM seen))::int AS leaves_visited,
                 ${showsPartsSql('touched.place_id')} AS has_parts
            FROM whole_leaves wl
           WHERE wl.whole_id = touched.place_id AND ${leafListedSql('wl')}) leaves)`;
}

/**
 * Whether any traveller has been at the point `point`: a visit on its own
 * place. What a curator's card about a point weighs, since a visit outlives
 * either answer (ADR-0022).
 */
export function someoneVisitedPointSql(point = 'el'): string {
  return `EXISTS (SELECT 1 FROM user_visited_experiences sv
                   JOIN experiences sv_place ON sv_place.id = sv.experience_id
                  WHERE sv.experience_id = ${point}.experience_id AND sv_place.merged_into_id IS NULL)`;
}

/**
 * The rows `columns` for the place `place` (an int expression), read as a
 * visit on it is written or taken back: under a share lock on the place, so a
 * merge folding it commits first and the place it folded is left out, and
 * only where `where` holds of it as well (`e` is the place). What a tick on a
 * place, its untick and the venue a seen work marks write from, inside their
 * statement (#2120).
 */
export function placeAtWriteSql(place: string, columns: string, where = 'TRUE'): string {
  return `SELECT ${columns} FROM experiences e
     WHERE e.id = ${place} AND e.merged_into_id IS NULL AND ${where}
     FOR SHARE OF e`;
}

/**
 * Newest first, as a place's card lists its trips: by date, a trip whose date
 * is not known last, and among equal dates the one entered last first.
 * `trip` names the `user_visit_trips` alias.
 */
export function tripOrderSql(trip = 'tr'): string {
  return `${trip}.year DESC NULLS LAST, ${trip}.month DESC NULLS LAST, ${trip}.day DESC NULLS LAST,
          ${trip}.created_at DESC, ${trip}.id DESC`;
}

/**
 * The trip `trip` (an int expression) of the traveller `user`, with `columns`
 * of it (`ot`) and of its visit (`ov`), read as it is changed or removed:
 * under a share lock on the visit, so an untick or a merge of that visit
 * commits first, and only on a place no merge folded. Another traveller's
 * trip, or none, is no row: the caller answers 404 and says nothing more
 * (#2120).
 */
export function ownTripAtWriteSql(user: string, trip: string, columns: string): string {
  return `SELECT ${columns} FROM user_visit_trips ot
     JOIN user_visited_experiences ov ON ov.id = ot.visit_id
     JOIN experiences ov_place ON ov_place.id = ov.experience_id
    WHERE ot.id = ${trip} AND ov.user_id = ${user} AND ov_place.merged_into_id IS NULL
    FOR SHARE OF ov`;
}

/**
 * The rows `columns` of the traveller `user`'s own visits on the places
 * `places` (an int[] expression), read as a trip is written on them: under a
 * share lock on the visit, so an untick committing meanwhile is waited for
 * and its visit left out, and only on a place no merge folded (#2120).
 */
export function ownVisitsAtWriteSql(user: string, places: string, columns: string): string {
  return `SELECT ${columns} FROM user_visited_experiences ov
     JOIN experiences ov_place ON ov_place.id = ov.experience_id
    WHERE ov.user_id = ${user} AND ov.experience_id = ANY(${places}) AND ov_place.merged_into_id IS NULL
    FOR SHARE OF ov`;
}

/**
 * The place `e` a tick gave a visit, as the answer's `TickedPlace` (#2120):
 * what the offer of a date after a tick reads. `at` is where the tick was, a
 * point geometry: the point ticked, or the place's own for a tick on the
 * place (`placeStandsAtSql`), since a point of a place such as the Struve
 * Geodetic Arc can stand hundreds of kilometres from the place's own. NULL
 * where the place stands nowhere, a dispersed whole none of whose places is
 * shown yet and whose record gives no point (ADR-0210): the visit is kept,
 * and no date is offered for a tick with no place to read a trip from.
 */
export function tickedPlaceJsonSql(e: string, at = placeStandsAtSql(e)): string {
  return `(SELECT CASE WHEN ticked_at.at IS NOT NULL
                       THEN json_build_object('experienceId', ${e}.id, 'name', ${e}.name,
                                              'longitude', ST_X(ticked_at.at), 'latitude', ST_Y(ticked_at.at)) END
             FROM (SELECT ${at} AS at) ticked_at)`;
}

/**
 * The removal of the traveller's visits `visits` (an int[] expression of
 * their `id`s, locked by an earlier statement of the same transaction), as the
 * tail of a `WITH`: it deletes them only while what it takes fits what its
 * Undo puts back (`RESTORE_LIMITS`), so a removal never deletes a visit its
 * Undo would refuse (#2120). One statement answers a row per removed visit,
 * with its trips as a JSON list of their dates, read in the statement that
 * deletes their visit, which still sees them (their cascade runs after it);
 * and on every row, or on one row when nothing was removed, how many visits
 * and trips the removal would take (`taken_visits`, `taken_trips`). Run by
 * `removeVisitsOn`, never on its own.
 */
export function removeVisitsSql(visits: string): string {
  return `target AS (SELECT unnest(${visits}) AS id),
    size AS (
      SELECT (SELECT count(*)::int FROM target) AS taken_visits,
             (SELECT count(*)::int FROM user_visit_trips tt WHERE tt.visit_id IN (SELECT id FROM target)) AS taken_trips),
    gone AS (
      DELETE FROM user_visited_experiences v USING target, size
       WHERE v.id = target.id
         AND size.taken_visits <= ${RESTORE_LIMITS.visits} AND size.taken_trips <= ${RESTORE_LIMITS.trips}
       RETURNING v.id, v.experience_id, v.marked_at, v.notes, v.rating)
    SELECT size.taken_visits, size.taken_trips, removed.*
      FROM size LEFT JOIN (
        SELECT gone.experience_id, gone.marked_at, gone.notes, gone.rating,
               COALESCE((SELECT json_agg(json_build_object('year', rt.year, 'month', rt.month, 'day', rt.day)
                                         ORDER BY ${tripOrderSql('rt')})
                           FROM user_visit_trips rt WHERE rt.visit_id = gone.id), '[]'::json) AS trips
          FROM gone) removed ON true`;
}

/**
 * Remove the traveller's visits that `target` selects (a query of their
 * `id`s with `params`, ending `FOR UPDATE OF v`), on `client` inside its open
 * transaction, answering `removeVisitsSql`'s rows (#2120). Two statements:
 * the first takes the locks, the second counts what it takes and deletes it.
 * Not one: a statement reads the snapshot it started with, and a lock it
 * waits for is granted after that, so a trip an `addTrip` committed on the
 * visit while the untick waited would be missing from the count and from
 * `removed` and still go with its visit by the cascade, beyond its Undo. The
 * second statement starts once every visit is held, so it sees every trip
 * committed before, and no trip can be added or changed under a held visit.
 */
export async function removeVisitsOn(
  client: PoolClient, target: string, params: unknown[],
): Promise<RemovedVisitRow[]> {
  const held = await client.query<{ id: number }>(target, params);
  const result = await client.query<RemovedVisitRow>(
    `WITH ${removeVisitsSql('$1::int[]')}`, [held.rows.map(row => row.id)],
  );
  return result.rows;
}

/** `removeVisitsOn` in a transaction of its own: the untick of one place or one point. */
export async function removeVisits(target: string, params: unknown[]): Promise<RemovedVisitRow[]> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const rows = await removeVisitsOn(client, target, params);
    await client.query('COMMIT');
    return rows;
  } catch (error) {
    // A client whose ROLLBACK also failed is destroyed, not pooled.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** A row of `removeVisitsSql`: a removed visit, or none, with what the removal would take. */
export interface RemovedVisitRow {
  taken_visits: number;
  taken_trips: number;
  experience_id: number | null;
  marked_at: Date | null;
  notes: string | null;
  rating: number | null;
  trips: { year: number | null; month: number | null; day: number | null }[] | null;
}

/**
 * The visits a removal took, in the answer's shape (`RemovedVisit`), or its
 * refusal: 404 where there was nothing to remove, and 400 in words where it
 * would take more than an Undo puts back, having deleted nothing.
 */
export function removedVisitsOf(rows: RemovedVisitRow[]) {
  const { taken_visits: visits, taken_trips: trips } = rows[0];
  if (visits === 0) throw notFound('Visit record not found');
  if (visits > RESTORE_LIMITS.visits || trips > RESTORE_LIMITS.trips) throw badRequest(TOO_MUCH_TO_UNDO);
  return rows.map(row => ({
    experienceId: row.experience_id as number,
    markedAt: row.marked_at?.toISOString() ?? null,
    notes: row.notes,
    rating: row.rating,
    trips: row.trips ?? [],
  }));
}
