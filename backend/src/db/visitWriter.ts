/**
 * A traveller's visits and their trips, written here and nowhere else (#2653,
 * ADR-0069, ADR-0219 decisions 1 and 2): `user_visits`, one row per traveller
 * and thing met, on a place, a work or a region; `user_visit_trips` under a
 * visit of any of the three; and the question a curator's separation asks of
 * a visit (`separated_visit_questions`). The backend lint refuses a write of
 * these tables in any other module.
 *
 * Every write reads what it writes for inside its own statement, under a
 * lock (`placeAtWriteSql`, `visitTargetSql`, `ownTripAtWriteSql`,
 * `ownVisitsAtWriteSql` in `db/visits.ts`): a merge or an untick committing
 * meanwhile is waited for, a folded place takes no visit, and a region or a
 * work cannot go between the read and the write. Which referent the
 * traveller may claim is the caller's to ask; what is written is this
 * module's.
 */

import type { PoolClient } from 'pg';
import type { VisitReferent } from '@tyr/shared/visits';
import { pool, rollbackQuietly } from './index.js';
import { kindRecordSql, MEMBERSHIPS } from './membership.js';
import { linkedForReaderSql, placeClaimableSql, publishedContentSql } from './readerPredicates.js';
import { badRequest, notFound } from '../middleware/errorHandler.js';
import { RESTORE_LIMITS, TOO_MANY_TRIPS, TOO_MUCH_TO_UNDO, TRIPS_PER_VISIT } from '../types/trips.js';
import {
  VISIT_COLUMNS, misfitFactsSql, ownTripAtWriteSql, ownVisitsAtWriteSql, placeAtWriteSql, regionTickableSql,
  regionTickMisfitFactsSql, seenAtLinkSql, tickableSql, tickMisfitFactsSql, tripDaysOf, tripOrderSql, visitOfRow,
  visitTargetSql, type MisfitFacts, type TripDate, type VisitOf,
} from './visits.js';

/** The three referent columns of a visit, as a statement returns them. */
interface ReferentRow { experience_id: number | null; treasure_id: number | null; region_id: number | null }

/** A trip as the writes return it. */
export interface TripRow {
  id: number;
  year: number | null;
  month: number | null;
  day: number | null;
  created_at: Date | null;
}

/**
 * A date the writer refused, written nowhere (#2653, ADR-0224 decision 6):
 * what does not fit, for the caller to word (`misfitFactsSql`), and whether
 * it was the tick itself, on a place that did not stand since 1900
 * (`tickableSql`), rather than its trip's date.
 */
export interface Refused { refused: MisfitFacts; tick: boolean }

/** The conflict target of the one visit per traveller and referent (`user_visits_place` and its siblings). */
function oneVisitSql(of: VisitReferent): string {
  const column = VISIT_COLUMNS[of];
  return `(user_id, ${column}) WHERE ${column} IS NOT NULL`;
}

// =============================================================================
// Ticks
// =============================================================================

/** A place's visit as a tick writes it: `inserted` says the tick made the visit rather than renewed it. */
interface TickedVisit { id: number; marked_at: Date; notes: string | null; rating: number | null; inserted: boolean }

/**
 * A tick on the place `place`, or its visit renewed with `notes` and `rating`
 * where given, on the place as it stands when the row is written: a share
 * lock on it waits for a merge folding it to commit, and a folded place takes
 * no visit (#2120). One that did not stand since 1900 takes none either
 * (ADR-0225 decision 44), and is answered `refused` with why, read in the
 * same statement as the write it refused. Undefined where there is no such
 * place.
 */
export async function tickPlace(
  user: number, place: number, notes: string | null, rating: number | null,
): Promise<TickedVisit | { refused: MisfitFacts } | undefined> {
  const result = await pool.query<TickedVisit & { untickable: MisfitFacts | null }>(`
    WITH place AS (${placeAtWriteSql('$2', `e.id, ${tickMisfitFactsSql('e.id')} AS untickable`)}),
    visit AS (
      INSERT INTO user_visits (user_id, experience_id, notes, rating, marked_at)
      SELECT $1, place.id, $3, $4, NOW() FROM place WHERE place.untickable IS NULL
      ON CONFLICT ${oneVisitSql('place')} DO UPDATE SET
        notes = COALESCE($3, user_visits.notes),
        rating = COALESCE($4, user_visits.rating),
        marked_at = NOW()
      RETURNING id, marked_at, notes, rating, (xmax = 0) AS inserted)
    SELECT visit.*, place.untickable FROM place LEFT JOIN visit ON TRUE
  `, [user, place, notes, rating]);
  const row = result.rows[0];
  if (!row) return undefined;
  const { untickable, ...visit } = row;
  return untickable ? { refused: untickable } : visit;
}

/**
 * *Mark all*: a visit on each of the places `places`, in one statement, each
 * read again under a share lock as it is written, so a place a merge folds
 * meanwhile is skipped (#2120), as is one that takes no tick
 * (`tickableSql`). `marked` is how many places the statement read; `ticked`
 * the places it gave a visit, each as `tickedJson` (a function of the place
 * alias `e`) answers it.
 */
export async function tickPlaces<T>(
  user: number, places: number[], tickedJson: (e: string) => string,
): Promise<{ marked: number; ticked: T[] }> {
  const result = await pool.query<{ marked: number; ticked: T[] }>(`
    WITH places AS (SELECT e.id FROM experiences e
                     WHERE e.id = ANY($2::int[]) AND e.merged_into_id IS NULL AND ${tickableSql('e.id')}
                     FOR SHARE OF e),
    visits AS (
      INSERT INTO user_visits (user_id, experience_id, marked_at)
      SELECT $1, places.id, NOW() FROM places
      ON CONFLICT ${oneVisitSql('place')} DO NOTHING
      RETURNING experience_id
    )
    SELECT (SELECT count(*)::int FROM places) AS marked,
           COALESCE((SELECT json_agg(${tickedJson('e')} ORDER BY e.id)
                       FROM visits JOIN experiences e ON e.id = visits.experience_id), '[]'::json) AS ticked
  `, [user, places]);
  return result.rows[0] ?? { marked: 0, ticked: [] };
}

/**
 * A work seen (ADR-0199 decision 6, ADR-0219 decision 2): the work's visit,
 * and its venue's where `venue` is given, the venue as it stands under the
 * share lock every place visit takes. The caller has asked that the work and
 * the venue's link to it are ones a reader is shown. Answers whether the
 * work's visit and the venue's were made by this write.
 */
export async function tickWork(
  user: number, work: number, venue: number | null,
): Promise<{ work_ticked: boolean; venue_ticked: boolean }> {
  const result = await pool.query<{ work_ticked: boolean; venue_ticked: boolean }>(`
    WITH work AS (
      INSERT INTO user_visits (user_id, treasure_id, marked_at) VALUES ($1, $2, NOW())
      ON CONFLICT ${oneVisitSql('work')} DO NOTHING
      RETURNING id),
    venue AS (
      INSERT INTO user_visits (user_id, experience_id, marked_at)
      ${placeAtWriteSql('$3::int', '$1, e.id, NOW()', tickableSql('e.id'))}
      ON CONFLICT ${oneVisitSql('place')} DO NOTHING
      RETURNING id)
    SELECT EXISTS (SELECT 1 FROM work) AS work_ticked, EXISTS (SELECT 1 FROM venue) AS venue_ticked
  `, [user, work, venue]);
  return result.rows[0];
}

/**
 * A tick on the region `region`, or its visit renewed with `notes` where
 * given (ADR-0219 decision 3): only on a region with ground to read the tick
 * from (`visitTargetSql`), held by a key-share lock so a delete waits. Answers
 * `found` false for no such region, `placeable` false for a region with
 * neither a division nor an outline, `untickable` with why for a new tick on
 * a region that did not exist since 1900 (`regionTickableSql`, ADR-0225
 * decisions 41 and 44), and otherwise the visit. A closed region takes a tick:
 * Artsakh, ended on 1 January 2024, was there to be visited (#2891). A tick
 * on a region a moved tick was offered answers it: that tick stays where it
 * is, asked no more (ADR-0219 decision 6).
 */
export async function tickRegion(user: number, region: number, notes: string | null): Promise<{
  found: boolean; placeable: boolean; untickable: MisfitFacts | null;
  marked_at: Date | null; notes: string | null; inserted: boolean | null;
}> {
  const result = await pool.query<{
    found: boolean; placeable: boolean; untickable: MisfitFacts | null;
    marked_at: Date | null; notes: string | null; inserted: boolean | null;
  }>(`
    WITH region AS (SELECT r.id FROM regions r WHERE r.id = $2 FOR KEY SHARE OF r),
    target AS (${visitTargetSql('region', '$2')}),
    fit AS (
      SELECT target.id,
             CASE WHEN NOT EXISTS (SELECT 1 FROM user_visits had WHERE had.user_id = $1 AND had.region_id = target.id)
                   AND NOT (${regionTickableSql('target.id')}) THEN ${regionTickMisfitFactsSql('target.id')} END AS untickable
        FROM target),
    visit AS (
      INSERT INTO user_visits (user_id, region_id, notes, marked_at)
      SELECT $1, fit.id, $3, NOW() FROM fit WHERE fit.untickable IS NULL
      ON CONFLICT ${oneVisitSql('region')} DO UPDATE SET
        marked_at = NOW(), notes = COALESCE($3, user_visits.notes)
      RETURNING marked_at, notes, (xmax = 0) AS inserted),
    answered AS (
      UPDATE user_visits asked
         SET former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL
        FROM fit
       WHERE fit.untickable IS NULL
         AND asked.user_id = $1 AND asked.region_id <> fit.id AND fit.id = ANY(asked.offered_region_ids))
    SELECT EXISTS (SELECT 1 FROM region) AS found, EXISTS (SELECT 1 FROM target) AS placeable,
           (SELECT fit.untickable FROM fit) AS untickable, visit.*
      FROM (SELECT 1) one LEFT JOIN visit ON true
  `, [user, region, notes]);
  return result.rows[0];
}

// =============================================================================
// Unticks, and their Undo
// =============================================================================

/**
 * The removal of the traveller's visits `visits` (an int[] expression of
 * their `id`s, locked by an earlier statement of the same transaction), as the
 * tail of a `WITH`: it deletes them only while what it takes fits what its
 * Undo puts back (`RESTORE_LIMITS`), so a removal never deletes a visit its
 * Undo would refuse (#2120). One statement answers a row per removed visit,
 * with its trips as a JSON list of their dates and, on a work's, the venue
 * each was seen at, read in the statement that deletes their visit, which
 * still sees them (their cascade runs after it); and on every row, or on one
 * row when nothing was removed, how many visits and trips the removal would
 * take (`taken_visits`, `taken_trips`).
 */
export function removeVisitsSql(visits: string): string {
  return `target AS (SELECT unnest(${visits}) AS id),
    size AS (
      SELECT (SELECT count(*)::int FROM target) AS taken_visits,
             (SELECT count(*)::int FROM user_visit_trips tt WHERE tt.visit_id IN (SELECT id FROM target)) AS taken_trips),
    gone AS (
      DELETE FROM user_visits v USING target, size
       WHERE v.id = target.id
         AND size.taken_visits <= ${RESTORE_LIMITS.visits} AND size.taken_trips <= ${RESTORE_LIMITS.trips}
       RETURNING v.id, v.experience_id, v.treasure_id, v.region_id, v.marked_at, v.notes, v.rating)
    SELECT size.taken_visits, size.taken_trips, removed.*
      FROM size LEFT JOIN (
        SELECT gone.experience_id, gone.treasure_id, gone.region_id, gone.marked_at, gone.notes, gone.rating,
               COALESCE((SELECT json_agg(json_build_object('year', rt.year, 'month', rt.month, 'day', rt.day,
                                                           'venueId', rt_link.experience_id)
                                         ORDER BY ${tripOrderSql('rt')})
                           FROM user_visit_trips rt
                           LEFT JOIN experience_treasures rt_link ON rt_link.id = rt.at_link_id
                          WHERE rt.visit_id = gone.id), '[]'::json) AS trips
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

/** `removeVisitsOn` in a transaction of its own: the untick of one place, one work or one region. */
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
export interface RemovedVisitRow extends ReferentRow {
  taken_visits: number;
  taken_trips: number;
  marked_at: Date | null;
  notes: string | null;
  rating: number | null;
  trips: { year: number | null; month: number | null; day: number | null; venueId: number | null }[] | null;
}

/** A removed visit as the answer gives it back for its Undo (`RemovedVisit`). */
export interface RemovedVisit {
  visitOf: VisitOf;
  markedAt: string | null;
  notes: string | null;
  rating: number | null;
  trips: { year: number | null; month: number | null; day: number | null; venueId: number | null }[];
}

/**
 * The visits a removal took, in the answer's shape (`RemovedVisit`), or its
 * refusal: 404 where there was nothing to remove, and 400 in words where it
 * would take more than an Undo puts back, having deleted nothing.
 */
export function removedVisitsOf(rows: RemovedVisitRow[]): RemovedVisit[] {
  const { taken_visits: visits, taken_trips: trips } = rows[0];
  if (visits === 0) throw notFound('Visit record not found');
  if (visits > RESTORE_LIMITS.visits || trips > RESTORE_LIMITS.trips) throw badRequest(TOO_MUCH_TO_UNDO);
  return rows.map(row => ({
    visitOf: visitOfRow(row),
    markedAt: row.marked_at?.toISOString() ?? null,
    notes: row.notes,
    rating: row.rating,
    trips: row.trips ?? [],
  }));
}

/** One visit an untick removed, as its Undo gives it back. */
export interface VisitToRestore {
  visitOf: VisitOf;
  markedAt: string | null;
  notes: string | null;
  rating: number | null;
  trips: (TripDate & { venueId?: number | null })[];
}

/**
 * Put back visits an untick removed, each with its trips: its Undo (#2120).
 * One transaction, so the Undo of a batch restores all of it or none. A
 * referent the traveller may no longer claim (`visitTargetSql`: a place since
 * folded or refused, a work unread, a region gone or with no ground) takes
 * nothing back; a visit made again meanwhile keeps its own fields and gains
 * the trips. A work's trip names its venue again where the venue's list still
 * shows the work. Answers how many visits were restored.
 */
export async function restoreVisits(user: number, visits: VisitToRestore[]): Promise<number> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  let restored = 0;
  try {
    await client.query('BEGIN');
    for (const visit of visits) {
      const { of } = visit.visitOf;
      const column = VISIT_COLUMNS[of];
      const result = await client.query<{ restored: number }>(`
        WITH pl AS (${visitTargetSql(of, '$2')}),
        visit AS (
          INSERT INTO user_visits (user_id, ${column}, marked_at, notes, rating)
          SELECT $1, pl.id, COALESCE($3::timestamptz, NOW()), $4, $5 FROM pl
          ON CONFLICT ${oneVisitSql(of)} DO UPDATE SET user_id = EXCLUDED.user_id
          RETURNING id),
        trips AS (
          INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
          SELECT visit.id, t.year, t.month, t.day, t.first_day, t.last_day,
                 ${of === 'work' ? seenAtLinkSql('$2', 't.venue_id') : 'NULL'}
            FROM visit CROSS JOIN jsonb_to_recordset($6::jsonb)
                   AS t(year int, month int, day int, first_day int, last_day int, venue_id int)
          RETURNING 1)
        SELECT count(*)::int AS restored FROM visit
      `, [user, visit.visitOf.id, visit.markedAt, visit.notes, visit.rating,
         JSON.stringify(visit.trips.map(trip => ({
           year: trip.year, month: trip.month, day: trip.day, ...tripDaysOf(trip), venue_id: trip.venueId ?? null,
         })))]);
      restored += result.rows[0].restored;
    }
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  return restored;
}

// =============================================================================
// Trips
// =============================================================================

/**
 * Add a trip with the date `date` to the traveller's visit on `visitOf`
 * (#2120, ADR-0219 decision 2). A place is ticked where it was not, read as
 * every tick reads it, and only where it takes a tick (`tickableSql`); a
 * work or a region takes a trip only under a visit the traveller holds,
 * which their row's trips section is shown for. A work's trip names the venue
 * `venue` it was seen at, where the venue's list shows it (`seenAtLinkSql`).
 * A dated trip is held to what stood on its days (`misfitFactsSql`, #2653):
 * one that does not fit is written nowhere, and neither is the tick it would
 * have made, and answered `Refused`. A visit already holding TRIPS_PER_VISIT
 * takes no more: 400 in words. 404 where there is nothing to add it to.
 */
export async function addTrip(
  user: number, visitOf: VisitOf, date: TripDate, venue: number | null,
): Promise<{ trip: TripRow } | Refused> {
  const days = tripDaysOf(date);
  const link = visitOf.of === 'work' ? seenAtLinkSql('$2', '$9::int') : 'NULL';
  const region = visitOf.of === 'region' ? '$2::int' : 'NULL';
  const visit = visitOf.of === 'place'
    ? `pl AS (${visitTargetSql('place', '$2')}),
    fit AS (
      SELECT pl.id, ${misfitFactsSql('pl.id', 'NULL', '$7', '$8')} AS misfit,
             CASE WHEN NOT EXISTS (SELECT 1 FROM user_visits had WHERE had.user_id = $1 AND had.experience_id = pl.id)
                   AND NOT (${tickableSql('pl.id')}) THEN ${tickMisfitFactsSql('pl.id')} END AS untickable
        FROM pl),
    visit AS (
      INSERT INTO user_visits (user_id, experience_id, marked_at)
      SELECT $1, fit.id, NOW() FROM fit WHERE fit.misfit IS NULL AND fit.untickable IS NULL
      ON CONFLICT ${oneVisitSql('place')} DO UPDATE SET user_id = EXCLUDED.user_id
      RETURNING id)`
    : `wanted AS (SELECT '${visitOf.of}'::text AS referent, $2::int AS id),
    held AS (${ownVisitsAtWriteSql('$1', 'wanted', 'ov.id')}),
    fit AS (SELECT held.id, ${misfitFactsSql('NULL', link, '$7', '$8', region)} AS misfit,
                   NULL::json AS untickable FROM held),
    visit AS (SELECT fit.id FROM fit WHERE fit.misfit IS NULL)`;
  const result = await pool.query<Omit<TripRow, 'id'> & {
    found: boolean; id: number | null; misfit: MisfitFacts | null; untickable: MisfitFacts | null;
  }>(`
    WITH ${visit},
    trip AS (
      INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
      SELECT visit.id, $3, $4, $5, $7, $8, ${link}
        FROM visit
       WHERE (SELECT count(*) FROM user_visit_trips held_trip WHERE held_trip.visit_id = visit.id) < $6
      RETURNING id, year, month, day, created_at)
    SELECT EXISTS (SELECT 1 FROM fit) AS found, (SELECT fit.misfit FROM fit) AS misfit,
           (SELECT fit.untickable FROM fit) AS untickable, trip.*
      FROM (SELECT 1) one LEFT JOIN trip ON true
  `, [user, visitOf.id, date.year, date.month, date.day, TRIPS_PER_VISIT, days.first_day, days.last_day,
     ...(visitOf.of === 'work' ? [venue] : [])]);
  const { found, misfit, untickable, ...row } = result.rows[0];
  if (!found) throw notFound(visitOf.of === 'place' ? 'Experience not found' : 'Visit record not found');
  if (untickable) return { refused: untickable, tick: true };
  if (misfit) return { refused: misfit, tick: false };
  if (row.id === null) throw badRequest(TOO_MANY_TRIPS);
  return { trip: { ...row, id: row.id } };
}

/** A referent the offer of a date names: what it is on, and for a work, the venue it was seen at. */
export interface TripTarget extends VisitOf { venueId?: number | null }

/** The trips one write dated, each with its visit's referent; or what it refused, having written none. */
export type DatedTrips = { trips: (TripRow & ReferentRow)[] } | Refused;

/** The rows of a batch's statement: the trips it wrote, or on the one row where it wrote none, what it refused. */
type BatchRow = TripRow & ReferentRow & { refused: MisfitFacts | null };

/** A batch's rows as `DatedTrips`: refused where its first row carries a refusal, which it then wrote alone. */
function datedOf(rows: BatchRow[]): DatedTrips {
  const refused = rows[0]?.refused;
  if (refused) return { refused, tick: false };
  return { trips: rows.map(({ refused: _none, ...row }) => row) };
}

/**
 * Add one trip with one date to each of the traveller's visits on `targets`:
 * the offer's answer after a tick, one request for a batch (#2120). A visit
 * gone meanwhile, or holding TRIPS_PER_VISIT already, is left out, never
 * ticked here; a referent named twice takes one trip. A date that does not
 * fit what stood on one of them (#2653) is written on none, and answered
 * `Refused` for the first.
 */
export async function addTrips(user: number, targets: TripTarget[], date: TripDate): Promise<DatedTrips> {
  const days = tripDaysOf(date);
  const result = await pool.query<BatchRow>(`
    WITH wanted AS (
      SELECT DISTINCT ON (w.referent, w.id) w.referent, w.id, w.venue_id
        FROM jsonb_to_recordset($2::jsonb) AS w(referent text, id int, venue_id int)
       ORDER BY w.referent, w.id, w.venue_id NULLS LAST),
    v AS (${ownVisitsAtWriteSql('$1', 'wanted', 'ov.id, ov.experience_id, ov.treasure_id, ov.region_id, wanted.venue_id')}),
    fit AS (
      SELECT vl.*, ${misfitFactsSql('vl.experience_id', 'vl.link', '$7', '$8', 'vl.region_id')} AS misfit
        FROM (SELECT v.*, CASE WHEN v.treasure_id IS NOT NULL THEN ${seenAtLinkSql('v.treasure_id', 'v.venue_id')} END AS link
                FROM v
               -- A visit that holds its last trip takes none, so it refuses none of the others either.
               WHERE (SELECT count(*) FROM user_visit_trips held WHERE held.visit_id = v.id) < $6) vl),
    refused AS (SELECT fit.misfit FROM fit WHERE fit.misfit IS NOT NULL ORDER BY fit.id LIMIT 1),
    added AS (
      INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
      SELECT fit.id, $3, $4, $5, $7, $8, fit.link
        FROM fit
       WHERE NOT EXISTS (SELECT 1 FROM refused)
      RETURNING id, visit_id, year, month, day, created_at)
    SELECT fit.experience_id, fit.treasure_id, fit.region_id, added.id, added.year, added.month, added.day,
           added.created_at, NULL::json AS refused
      FROM added JOIN fit ON fit.id = added.visit_id
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, refused.misfit FROM refused
     ORDER BY experience_id NULLS LAST, treasure_id NULLS LAST, region_id
  `, [user, JSON.stringify(targets.map(t => ({ referent: t.of, id: t.id, venue_id: t.venueId ?? null }))),
     date.year, date.month, date.day, TRIPS_PER_VISIT, days.first_day, days.last_day]);
  return datedOf(result.rows);
}

/** One trip's new date, moved only while it still holds `from` where that is given. */
export interface TripMove { id: number; date: TripDate; from?: TripDate }

/**
 * Give several of the traveller's trips new dates at once: the offer's
 * "Change" over every referent its line covers, and its question about the
 * dates it guessed with that question's Undo (#2120). Another traveller's
 * trip, one gone meanwhile, or one that no longer holds the date its `from`
 * names is left out and keeps its date. The date is compared on the row
 * being written, so a change committed meanwhile is the one compared. A new
 * date that does not fit what stood on one of them (#2653) moves none, and
 * is answered `Refused` for the first.
 */
export async function changeTrips(user: number, moves: TripMove[]): Promise<DatedTrips> {
  const dates = moves.map(({ id, date, from }) => ({
    id, ...date, ...tripDaysOf(date), guarded: from !== undefined, from_year: from?.year, from_month: from?.month, from_day: from?.day,
  }));
  const result = await pool.query<BatchRow>(`
    WITH own AS (${ownTripAtWriteSql('$1', 'ANY($2::int[])',
      'ot.id, ot.at_link_id, ot.year, ot.month, ot.day, ov.experience_id, ov.treasure_id, ov.region_id')}),
    moving AS (
      SELECT own.*, d.year AS to_year, d.month AS to_month, d.day AS to_day, d.first_day, d.last_day,
             d.guarded, d.from_year, d.from_month, d.from_day,
             ${misfitFactsSql('own.experience_id', 'own.at_link_id', 'd.first_day', 'd.last_day', 'own.region_id')} AS misfit
        FROM own
        JOIN jsonb_to_recordset($3::jsonb)
               AS d(id int, year int, month int, day int, first_day int, last_day int,
                    guarded boolean, from_year int, from_month int, from_day int) ON d.id = own.id
       WHERE NOT d.guarded OR (own.year, own.month, own.day) IS NOT DISTINCT FROM (d.from_year, d.from_month, d.from_day)),
    refused AS (SELECT moving.misfit FROM moving WHERE moving.misfit IS NOT NULL ORDER BY moving.id LIMIT 1),
    moved AS (
      UPDATE user_visit_trips t
         SET year = moving.to_year, month = moving.to_month, day = moving.to_day,
             first_day = moving.first_day, last_day = moving.last_day
        FROM moving
       WHERE t.id = moving.id AND NOT EXISTS (SELECT 1 FROM refused)
         AND (NOT moving.guarded
              OR (t.year, t.month, t.day) IS NOT DISTINCT FROM (moving.from_year, moving.from_month, moving.from_day))
      RETURNING moving.experience_id, moving.treasure_id, moving.region_id, t.id, t.year, t.month, t.day, t.created_at)
    SELECT moved.*, NULL::json AS refused FROM moved
    UNION ALL
    SELECT NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, refused.misfit FROM refused
  `, [user, dates.map(date => date.id), JSON.stringify(dates)]);
  return datedOf(result.rows);
}

/**
 * Change one trip's date: undefined where the traveller holds no such trip,
 * and `Refused`, the date kept, where the new one does not fit what stood on
 * its days (#2653).
 */
export async function changeTrip(
  user: number, trip: number, date: TripDate,
): Promise<{ trip: TripRow & ReferentRow } | Refused | undefined> {
  const days = tripDaysOf(date);
  const result = await pool.query<Partial<TripRow & ReferentRow> & { misfit: MisfitFacts | null }>(`
    WITH own AS (${ownTripAtWriteSql('$1', '$2', 'ot.id, ot.at_link_id, ov.experience_id, ov.treasure_id, ov.region_id')}),
    fit AS (SELECT own.*, ${misfitFactsSql('own.experience_id', 'own.at_link_id', '$6', '$7', 'own.region_id')} AS misfit FROM own),
    changed AS (
      UPDATE user_visit_trips t SET year = $3, month = $4, day = $5, first_day = $6, last_day = $7
        FROM fit
       WHERE t.id = fit.id AND fit.misfit IS NULL
      RETURNING t.id, t.year, t.month, t.day, t.created_at, fit.experience_id, fit.treasure_id, fit.region_id)
    SELECT changed.*, fit.misfit FROM fit LEFT JOIN changed ON true
  `, [user, trip, date.year, date.month, date.day, days.first_day, days.last_day]);
  const row = result.rows[0];
  if (!row) return undefined;
  const { misfit, ...changed } = row;
  if (misfit) return { refused: misfit, tick: false };
  // A trip removed while the change waited for its visit changed nothing.
  return changed.id ? { trip: changed as TripRow & ReferentRow } : undefined;
}

/** A removed trip with its visit's referent, and on a work's, the venue it was seen at (`venue_id`), for its Undo. */
export type RemovedTripRow = TripRow & ReferentRow & { venue_id: number | null };

/** Remove one trip; the visit stays. Undefined where the traveller holds no such trip. */
export async function removeTrip(user: number, trip: number): Promise<RemovedTripRow | undefined> {
  const result = await pool.query<RemovedTripRow>(`
    DELETE FROM user_visit_trips t
     USING (${ownTripAtWriteSql('$1', '$2', 'ot.id, ov.experience_id, ov.treasure_id, ov.region_id')}) own
     WHERE t.id = own.id
     RETURNING t.id, t.year, t.month, t.day, t.created_at, own.experience_id, own.treasure_id, own.region_id,
               (SELECT rl.experience_id FROM experience_treasures rl WHERE rl.id = t.at_link_id) AS venue_id
  `, [user, trip]);
  return result.rows[0];
}

/**
 * Put back one trip a removal took, with the date it held: its Undo (#2890).
 * Only under a visit the traveller holds on `visitOf` (`ownVisitsAtWriteSql`),
 * never ticking: 404 otherwise, so another traveller's visit says nothing. A
 * work's trip names the venue `venue` again where the venue's list still
 * shows the work (`seenAtLinkSql`). The date is not held to what stood on its
 * days, as `restoreVisits` holds none: the trip was written before, and a
 * removal must not delete what its Undo would refuse. One that no longer fits
 * comes back with why (`misfit`), as the trips read flags it (ADR-0225
 * decision 41). A visit holding TRIPS_PER_VISIT already takes no more: 400 in
 * words.
 */
export async function restoreTrip(
  user: number, visitOf: VisitOf, date: TripDate, venue: number | null,
): Promise<{ trip: TripRow; misfit: MisfitFacts | null }> {
  const days = tripDaysOf(date);
  const link = visitOf.of === 'work' ? seenAtLinkSql('$2', '$9::int') : 'NULL';
  const result = await pool.query<Omit<TripRow, 'id'> & { found: boolean; id: number | null; misfit: MisfitFacts | null }>(`
    WITH wanted AS (SELECT '${visitOf.of}'::text AS referent, $2::int AS id),
    held AS (${ownVisitsAtWriteSql('$1', 'wanted', 'ov.id, ov.experience_id, ov.region_id')}),
    trip AS (
      INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
      SELECT held.id, $3, $4, $5, $7, $8, ${link}
        FROM held
       WHERE (SELECT count(*) FROM user_visit_trips held_trip WHERE held_trip.visit_id = held.id) < $6
      RETURNING id, visit_id, at_link_id, year, month, day, first_day, last_day, created_at)
    SELECT EXISTS (SELECT 1 FROM held) AS found, trip.id, trip.year, trip.month, trip.day, trip.created_at,
           ${misfitFactsSql('held.experience_id', 'trip.at_link_id', 'trip.first_day', 'trip.last_day', 'held.region_id')} AS misfit
      FROM (SELECT 1) one LEFT JOIN trip ON true LEFT JOIN held ON held.id = trip.visit_id
  `, [user, visitOf.id, date.year, date.month, date.day, TRIPS_PER_VISIT, days.first_day, days.last_day,
     ...(visitOf.of === 'work' ? [venue] : [])]);
  const { found, misfit, ...row } = result.rows[0];
  if (!found) throw notFound('Visit record not found');
  if (row.id === null) throw badRequest(TOO_MANY_TRIPS);
  return { trip: { ...row, id: row.id }, misfit };
}

// =============================================================================
// A merge of two places, and its undo (ADR-0046 decision 5)
// =============================================================================

/** A traveller's visit to the survivor as it stood before the merge reconciled it. */
interface VisitSnapshot {
  id: number;
  /**
   * `marked_at` as text, to the microsecond the column holds, so the undo can
   * tell an untouched visit. Named as merge records written before the column
   * was renamed (#2120) hold it.
   */
  visited_at: string | null;
  notes: string | null;
  rating?: number | null;
}

/** Visits a merge wrote: the copies, and the reconciled visits as they were and as the merge left them. */
export interface ReconciledVisits {
  inserted: VisitSnapshot[];
  updated: { before: VisitSnapshot; after: VisitSnapshot }[];
  /**
   * The trips the merge copied from a folded visit onto the survivor's (#2120):
   * the undo removes exactly these. A merge recorded before trips copied none.
   */
  trips?: number[];
}

/** Both notes, the survivor's first, each once. */
function joinedNotesSql(survivor: string, folded: string): string {
  return `CASE WHEN COALESCE(${folded}.notes, '') = '' OR ${folded}.notes = ${survivor}.notes THEN ${survivor}.notes
               WHEN COALESCE(${survivor}.notes, '') = '' THEN ${folded}.notes
               ELSE ${survivor}.notes || E'\\n\\n' || ${folded}.notes END`;
}

function pairUp(before: VisitSnapshot[], after: VisitSnapshot[]): ReconciledVisits['updated'] {
  const left = new Map(before.map(visit => [visit.id, visit]));
  return after.map(visit => ({ before: left.get(visit.id)!, after: visit }));
}

/**
 * A traveller who ticked both places ends with one visit (ADR-0046 decision
 * 5): the earlier date, both notes, and where both carry a rating and they
 * differ, the one recorded with the later visit date. One who ticked only the
 * folded place gets that visit on the survivor. Every trip of a folded visit
 * is copied onto the survivor's visit: two trips on one date stay two, since
 * a trip is a time they were there, not a date (#2120, ADR-0202). The folded
 * visits stay on the folded place for the undo. On `client`, inside the
 * merge's transaction.
 */
export async function foldVisits(client: PoolClient, folded: number, survivor: number): Promise<ReconciledVisits> {
  const before = await client.query<VisitSnapshot>(
    `SELECT s.id, s.marked_at::text AS visited_at, s.notes, s.rating
       FROM user_visits s
       JOIN user_visits f ON f.user_id = s.user_id AND f.experience_id = $1
      WHERE s.experience_id = $2`,
    [folded, survivor],
  );
  const after = await client.query<VisitSnapshot>(
    `UPDATE user_visits s
        SET marked_at = LEAST(s.marked_at, f.marked_at),
            notes = ${joinedNotesSql('s', 'f')},
            rating = CASE WHEN s.rating IS NULL THEN f.rating
                          WHEN f.rating IS NULL OR f.rating = s.rating THEN s.rating
                          WHEN f.marked_at > s.marked_at THEN f.rating
                          ELSE s.rating END
       FROM user_visits f
      WHERE f.user_id = s.user_id AND f.experience_id = $1 AND s.experience_id = $2
      RETURNING s.id, s.marked_at::text AS visited_at, s.notes, s.rating`,
    [folded, survivor],
  );
  const inserted = await client.query<VisitSnapshot>(
    `INSERT INTO user_visits (user_id, experience_id, marked_at, notes, rating)
     SELECT f.user_id, $2, f.marked_at, f.notes, f.rating
       FROM user_visits f
      WHERE f.experience_id = $1
        AND NOT EXISTS (SELECT 1 FROM user_visits s WHERE s.experience_id = $2 AND s.user_id = f.user_id)
     RETURNING id, marked_at::text AS visited_at, notes, rating`,
    [folded, survivor],
  );
  const trips = await client.query<{ id: number }>(
    `INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, created_at)
     SELECT s.id, ft.year, ft.month, ft.day, ft.first_day, ft.last_day, ft.created_at
       FROM user_visits f
       JOIN user_visit_trips ft ON ft.visit_id = f.id
       JOIN user_visits s ON s.user_id = f.user_id AND s.experience_id = $2
      WHERE f.experience_id = $1
     RETURNING id`,
    [folded, survivor],
  );
  return { inserted: inserted.rows, updated: pairUp(before.rows, after.rows), trips: trips.rows.map(row => row.id) };
}

/**
 * The visits on the casts of the work `item` whose records carry `keys`,
 * moved onto the museum's work of the same item (ADR-0355 decision 4): the
 * Burghers in Pasadena ticked at their pin read seen at the Norton Simon Museum
 * once it joins. Only from a cast no reader is shown any more, and only where
 * an offered museum holds the work, so a museum whose works are not read yet
 * leaves the visit where it is for the next run. Moved and not copied, so a
 * later untick of the work stays one; a traveller who had seen the work
 * keeps that visit, with the cast's trips, note and rating beside its own.
 * A cast listed in two works until now leaves the other, too, a visit of its own,
 * with no trips, since it read as seen by the cast. With `museum`, the place the
 * cast stands at, the traveller has been there too, as with a work ticked at its
 * venue (`tickWork`), and each trip names it as where the work was seen; a run,
 * which knows only the museums of all of a work's casts, names none. Answers how
 * many visits moved.
 */
export async function moveCastVisits(item: string, keys: readonly string[], museum: number | null = null): Promise<number> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const { rows: moving } = await client.query<{ id: number; work_id: number }>(
      `SELECT v.id, w.id AS work_id
         FROM user_visits v JOIN experiences c ON c.id = v.experience_id
         JOIN treasures w ON w.external_id = $1
        WHERE c.id IN (SELECT rec.experience_id FROM ${MEMBERSHIPS} rec WHERE rec.external_id = ANY($2::text[]) AND rec.part_role = 'copy')
          AND c.merged_into_id IS NULL AND NOT ${placeClaimableSql('c')}
          AND ${publishedContentSql('w')}
          AND EXISTS (SELECT 1 FROM experience_treasures et JOIN experiences m ON m.id = et.experience_id
                       WHERE et.treasure_id = w.id AND ${linkedForReaderSql('m', 'et')})
        ORDER BY v.id FOR UPDATE OF v`,
      [item, keys],
    );
    // One at a time: a traveller may have ticked two casts, and the second meets the visit the first became.
    for (const visit of moving) {
      await client.query(
        `INSERT INTO user_visits (user_id, treasure_id, marked_at)
         SELECT DISTINCT f.user_id, other.id, f.marked_at
           FROM user_visits f
           JOIN ${MEMBERSHIPS} rec ON rec.experience_id = f.experience_id AND rec.part_role = 'copy' AND rec.external_id = ANY($3::text[])
           JOIN ${MEMBERSHIPS} of_work ON of_work.experience_id = rec.whole_id AND ${kindRecordSql('of_work')}
           JOIN treasures other ON other.external_id = of_work.external_id
          WHERE f.id = $1 AND other.id <> $2 AND ${publishedContentSql('other')}
            -- One run may end the two listings minutes apart; one that ended before that no longer read as seen.
            AND (rec.missing_since IS NULL OR rec.missing_since > (
                  SELECT max(own.missing_since) FROM ${MEMBERSHIPS} own
                    JOIN ${MEMBERSHIPS} own_work ON own_work.experience_id = own.whole_id AND own_work.external_id = $4
                   WHERE own.experience_id = f.experience_id AND own.part_role = 'copy') - interval '1 day')
            AND EXISTS (SELECT 1 FROM experience_treasures et JOIN experiences m ON m.id = et.experience_id
                         WHERE et.treasure_id = other.id AND ${linkedForReaderSql('m', 'et')})
         ON CONFLICT DO NOTHING`,
        [visit.id, visit.work_id, keys, item],
      );
      await client.query(
        `INSERT INTO user_visits (user_id, experience_id, marked_at)
         ${placeAtWriteSql('$2::int', '(SELECT f.user_id FROM user_visits f WHERE f.id = $1), e.id, (SELECT f.marked_at FROM user_visits f WHERE f.id = $1)', tickableSql('e.id'))}
         ON CONFLICT ${oneVisitSql('place')} DO NOTHING`,
        [visit.id, museum],
      );
      await client.query(
        `UPDATE user_visit_trips SET at_link_id = ${seenAtLinkSql('$2::int', '$3::int')} WHERE visit_id = $1 AND at_link_id IS NULL`,
        [visit.id, visit.work_id, museum],
      );
      const kept = await client.query<{ id: number }>(
        `UPDATE user_visits s
            SET marked_at = LEAST(s.marked_at, f.marked_at), notes = ${joinedNotesSql('s', 'f')}, rating = COALESCE(s.rating, f.rating)
           FROM user_visits f
          WHERE f.id = $1 AND s.user_id = f.user_id AND s.treasure_id = $2
          RETURNING s.id`,
        [visit.id, visit.work_id],
      );
      if (kept.rowCount === 0) {
        await client.query('UPDATE user_visits SET experience_id = NULL, treasure_id = $2 WHERE id = $1', [visit.id, visit.work_id]);
      } else {
        await client.query('UPDATE user_visit_trips SET visit_id = $2 WHERE visit_id = $1', [visit.id, kept.rows[0].id]);
        await client.query('DELETE FROM user_visits WHERE id = $1', [visit.id]);
      }
    }
    await client.query('COMMIT');
    return moving.length;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The survivor's visits as they stood before the merge: the copies taken
 * away and the reconciled ones put back, each only where nobody has written
 * to it since, so a note or a rating a traveller added afterwards stays with
 * the place. The trips the merge copied go first; a copy then goes only
 * while it holds no trip the traveller added since, which stays with it
 * (#2120). On `client`, inside the undo's transaction.
 */
export async function unfoldVisits(client: PoolClient, visits: ReconciledVisits): Promise<void> {
  const unchanged = 'marked_at IS NOT DISTINCT FROM $2::timestamptz AND notes IS NOT DISTINCT FROM $3 '
    + 'AND rating IS NOT DISTINCT FROM $4::int';
  const values = (visit: VisitSnapshot) => [visit.visited_at, visit.notes, visit.rating ?? null];
  await client.query('DELETE FROM user_visit_trips WHERE id = ANY($1::int[])', [visits.trips ?? []]);
  for (const copy of visits.inserted) {
    await client.query(
      `DELETE FROM user_visits v WHERE v.id = $1 AND ${unchanged}
         AND NOT EXISTS (SELECT 1 FROM user_visit_trips t WHERE t.visit_id = v.id)`,
      [copy.id, ...values(copy)],
    );
  }
  for (const { before, after } of visits.updated) {
    await client.query(
      `UPDATE user_visits SET marked_at = $5, notes = $6, rating = $7 WHERE id = $1 AND ${unchanged}`,
      [before.id, ...values(after), ...values(before)],
    );
  }
}

// =============================================================================
// A curator's separation (ADR-0144, #1887)
// =============================================================================

/**
 * Ask every traveller who ticked the place `original` which of the two
 * places the separation `separation` made they visited: one question per
 * visit, kept on the original place until they answer. Inside the
 * separation's transaction, or its reopening's, where a question already
 * asked is left as it is. Answers how many were asked.
 */
export async function askSeparatedVisits(client: PoolClient, separation: number, original: number): Promise<number> {
  const asked = await client.query(
    `INSERT INTO separated_visit_questions (separation_id, visit_id, user_id)
     SELECT $1, v.id, v.user_id FROM user_visits v WHERE v.experience_id = $2
     ON CONFLICT (separation_id, visit_id) DO NOTHING`,
    [separation, original],
  );
  return asked.rowCount ?? 0;
}

/** A separation undone: its questions nobody answered go, inside the undo's transaction. */
export async function dropSeparatedVisitQuestions(client: PoolClient, separation: number): Promise<void> {
  await client.query('DELETE FROM separated_visit_questions WHERE separation_id = $1 AND answer IS NULL', [separation]);
}

// =============================================================================
// A region that goes: the ticks on it move (ADR-0219 decision 6)
// =============================================================================

/**
 * The regions among `regionIds` a traveller ticked. With `hold`, their ticks
 * are held for the rest of the transaction so an untick waits for the edit:
 * the region writer asks once it has locked the regions, so a tick committed
 * before that lock is read here and one after it waits and finds the region
 * gone. A preview asks without.
 */
export async function tickedRegions(
  client: Pick<PoolClient, 'query'>, regionIds: readonly number[], hold = true,
): Promise<number[]> {
  const held = await client.query<{ region_id: number }>(
    `SELECT v.region_id FROM user_visits v WHERE v.region_id = ANY($1::int[]) ORDER BY v.id${hold ? ' FOR UPDATE OF v' : ''}`,
    [regionIds],
  );
  return [...new Set(held.rows.map(row => row.region_id))].sort((a, b) => a - b);
}

/** Where a tick on a region goes in another world view (`tick_havens()`). */
export interface TickHaven { haven: number; same: boolean; counted: boolean }

/**
 * For each of `regionIds`, the region of another public world view, never
 * `leavingView`, its ticks move to when it goes (`tick_havens()`): one of the
 * same bricks first, then the one of least ground. A region missing from the
 * answer has none.
 */
export async function tickHavens(
  client: Pick<PoolClient, 'query'>, regionIds: readonly number[], leavingView: number,
): Promise<Map<number, TickHaven>> {
  if (regionIds.length === 0) return new Map();
  const result = await client.query<{ region_id: number; haven: number; same: boolean; counted: boolean }>(
    'SELECT h.region_id, h.haven, h.same, h.counted FROM tick_havens($1::int[], $2) h', [regionIds, leavingView],
  );
  return new Map(result.rows.map(row => [row.region_id, { haven: row.haven, same: row.same, counted: row.counted }]));
}

/** The ticks on one region that goes, and where they go. */
export interface TickMove {
  from: number;
  to: number;
  /** The tick still says what it said: `to` holds the same bricks, or is on its view's counting layer. */
  plain: boolean;
  /** `to` is on its view's counting layer once the edit is done. */
  counted: boolean;
  /** The region's name, which a lighter tick keeps: "Tuscany". */
  formerName: string;
  /** The change recorded for the region; none where its world view goes with it. */
  changeId: number | null;
  /** The divisions the region held, its old ground, read before the edit moved anything. */
  divisions: readonly number[];
}

/** A tick's mark of a change in an UPDATE, as expressions: its region's name, its change and its offers. */
interface MarkSql { name: string; change: string; offers: string }

/**
 * What a tick's mark of a change becomes on the region it moves to (`$2`), as
 * the SET list of an UPDATE whose own mark is `mark`, with the values its
 * placeholders take from `$3` on: emptied where the tick counts again; set on
 * a lighter move. A tick already asked keeps its region's name and change,
 * and is offered what lies on the ground it first stood on, never on the
 * region it sat on since: a Tuscany tick asked on Central Italy is not
 * offered Umbria when Central Italy goes. That ground is its change's
 * divisions, or, where its world view went with the change, the offers it had
 * that stay.
 */
function movedMarkSql(
  move: TickMove, offers: number[] | null, leaving: readonly number[], mark: MarkSql,
): { set: string; values: unknown[] } {
  if (move.plain && move.counted) {
    return { set: 'former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL', values: [] };
  }
  const earlier = `CASE WHEN ${mark.change} IS NOT NULL
          THEN tick_offers($2, (SELECT c.division_ids FROM region_changes c WHERE c.id = ${mark.change}), $3::int[])
          ELSE ARRAY(SELECT o FROM unnest(${mark.offers}) AS o WHERE NOT o = ANY($3::int[])) END`;
  if (move.plain) {
    return {
      set: `former_region_name = ${mark.name}, former_change_id = ${mark.change},
            offered_region_ids = CASE WHEN ${mark.name} IS NULL THEN NULL ELSE ${earlier} END`,
      values: [leaving],
    };
  }
  return {
    set: `former_region_name = COALESCE(${mark.name}, $4::varchar),
          former_change_id = CASE WHEN ${mark.name} IS NULL THEN $5::int ELSE ${mark.change} END,
          offered_region_ids = CASE WHEN ${mark.name} IS NULL THEN $6::int[] ELSE ${earlier} END`,
    values: [leaving, move.formerName, move.changeId, offers],
  };
}

/**
 * Move every tick on each region of `moves` to its `to`, on `client` inside
 * the edit's transaction, before the regions are deleted (ADR-0219 decision
 * 6). A traveller who ticked both ends with one visit on `to`: the earlier
 * mark, both notes and the rating as a place merge keeps them, and every trip
 * of both. A tick that no longer says what it said keeps the region's name,
 * the change and the regions now on its old ground (`tick_offers()`, none of
 * `leaving`), for the traveller to answer: "Tuscany was divided in three.
 * Which were you in?". One that counts again is asked nothing.
 */
export async function moveTicks(
  client: Pick<PoolClient, 'query'>, moves: readonly TickMove[], leaving: readonly number[],
): Promise<void> {
  for (const move of moves) {
    const offers = move.plain ? null
      : (await client.query<{ offers: number[] }>(
        'SELECT tick_offers($1, $2::int[], $3::int[]) AS offers', [move.to, move.divisions, leaving],
      )).rows[0].offers;
    const ends = [move.from, move.to];
    await client.query(`
      UPDATE user_visit_trips t SET visit_id = s.id
        FROM user_visits f JOIN user_visits s ON s.user_id = f.user_id AND s.region_id = $2
       WHERE f.region_id = $1 AND t.visit_id = f.id
    `, ends);
    const folded = movedMarkSql(move, offers, leaving, {
      name: 'COALESCE(s.former_region_name, f.former_region_name)',
      change: 'CASE WHEN s.former_region_name IS NULL THEN f.former_change_id ELSE s.former_change_id END',
      offers: 'CASE WHEN s.former_region_name IS NULL THEN f.offered_region_ids ELSE s.offered_region_ids END',
    });
    await client.query(`
      UPDATE user_visits s
         SET marked_at = LEAST(s.marked_at, f.marked_at),
             notes = ${joinedNotesSql('s', 'f')},
             rating = CASE WHEN s.rating IS NULL THEN f.rating
                           WHEN f.rating IS NULL OR f.rating = s.rating THEN s.rating
                           WHEN f.marked_at > s.marked_at THEN f.rating
                           ELSE s.rating END,
             ${folded.set}
        FROM user_visits f
       WHERE f.region_id = $1 AND s.region_id = $2 AND s.user_id = f.user_id
    `, [...ends, ...folded.values]);
    await client.query(`
      DELETE FROM user_visits f USING user_visits s
       WHERE f.region_id = $1 AND s.region_id = $2 AND s.user_id = f.user_id
    `, ends);
    const own = movedMarkSql(move, offers, leaving, {
      name: 'r.former_region_name', change: 'r.former_change_id', offers: 'r.offered_region_ids',
    });
    await client.query(`UPDATE user_visits r SET region_id = $2, ${own.set} WHERE r.region_id = $1`, [...ends, ...own.values]);
  }
}

/** A tick a region edit moved and asked about, as the traveller's answer finds it. */
interface AskedTick { id: number; notes: string | null; offered_region_ids: number[] }

/**
 * The traveller's answer to a tick a region edit moved onto `region` and
 * asked about (ADR-0219 decision 6): each region of `chosen` gets a visit with
 * the tick's note and every trip of it, and the tick stays where it is, asked
 * no more; an empty `chosen` leaves it there. Only regions the tick was
 * offered, each still one a tick may be made on. Answers `found` false where
 * the traveller holds no such tick, `refused` true, having written nothing,
 * where a region chosen is not offered, and otherwise the visits it made.
 */
export async function answerMovedTick(user: number, region: number, chosen: readonly number[]): Promise<{
  found: boolean; refused: boolean; ticked: number;
}> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const asked = (await client.query<AskedTick>(
      `SELECT v.id, v.notes, v.offered_region_ids FROM user_visits v
        WHERE v.user_id = $1 AND v.region_id = $2 AND v.offered_region_ids IS NOT NULL FOR UPDATE OF v`,
      [user, region],
    )).rows[0];
    if (!asked) {
      await client.query('ROLLBACK');
      return { found: false, refused: false, ticked: 0 };
    }
    const wanted = [...new Set(chosen)];
    const targets = await client.query<{ id: number }>(`
      SELECT r.id FROM regions r
       WHERE r.id = ANY($1::int[]) AND r.id = ANY($2::int[]) AND region_placeable(r.id)
       ORDER BY r.id FOR KEY SHARE OF r
    `, [wanted, asked.offered_region_ids]);
    if (targets.rows.length !== wanted.length) {
      await client.query('ROLLBACK');
      return { found: true, refused: true, ticked: 0 };
    }
    const made = await client.query<{ ticked: number }>(`
      WITH visit AS (
        INSERT INTO user_visits (user_id, region_id, notes, marked_at)
        SELECT $1, t, $3, NOW() FROM unnest($2::int[]) AS t
        ON CONFLICT ${oneVisitSql('region')} DO NOTHING
        RETURNING id),
      trips AS (
        INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, created_at)
        SELECT visit.id, o.year, o.month, o.day, o.first_day, o.last_day, o.created_at
          FROM visit CROSS JOIN user_visit_trips o WHERE o.visit_id = $4
        RETURNING 1),
      settled AS (
        UPDATE user_visits SET former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL
         WHERE id = $4
        RETURNING 1)
      SELECT (SELECT count(*)::int FROM visit) AS ticked
    `, [user, targets.rows.map(row => row.id), asked.notes, asked.id]);
    await client.query('COMMIT');
    return { found: true, refused: false, ticked: made.rows[0].ticked };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
