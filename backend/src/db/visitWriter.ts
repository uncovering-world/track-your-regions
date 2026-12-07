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
import { badRequest, notFound } from '../middleware/errorHandler.js';
import { RESTORE_LIMITS, TOO_MANY_TRIPS, TOO_MUCH_TO_UNDO, TRIPS_PER_VISIT } from '../types/trips.js';
import {
  VISIT_COLUMNS, ownTripAtWriteSql, ownVisitsAtWriteSql, placeAtWriteSql, seenAtLinkSql, tripDaysOf, tripOrderSql,
  visitOfRow, visitTargetSql, type TripDate, type VisitOf,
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

/** The conflict target of the one visit per traveller and referent (`user_visits_place` and its siblings). */
function oneVisitSql(of: VisitReferent): string {
  const column = VISIT_COLUMNS[of];
  return `(user_id, ${column}) WHERE ${column} IS NOT NULL`;
}

// =============================================================================
// Ticks
// =============================================================================

/**
 * A tick on the place `place`, or its visit renewed with `notes` and `rating`
 * where given, on the place as it stands when the row is written: a share
 * lock on it waits for a merge folding it to commit, and a folded place takes
 * no visit (#2120). Undefined where no place took it; `inserted` says the
 * tick made the visit rather than renewed it.
 */
export async function tickPlace(
  user: number, place: number, notes: string | null, rating: number | null,
): Promise<{ id: number; marked_at: Date; notes: string | null; rating: number | null; inserted: boolean } | undefined> {
  const result = await pool.query<{ id: number; marked_at: Date; notes: string | null; rating: number | null; inserted: boolean }>(`
    INSERT INTO user_visits (user_id, experience_id, notes, rating, marked_at)
    ${placeAtWriteSql('$2', '$1, e.id, $3, $4, NOW()')}
    ON CONFLICT ${oneVisitSql('place')} DO UPDATE SET
      notes = COALESCE($3, user_visits.notes),
      rating = COALESCE($4, user_visits.rating),
      marked_at = NOW()
    RETURNING id, marked_at, notes, rating, (xmax = 0) AS inserted
  `, [user, place, notes, rating]);
  return result.rows[0];
}

/**
 * *Mark all*: a visit on each of the places `places`, in one statement, each
 * read again under a share lock as it is written, so a place a merge folds
 * meanwhile is skipped (#2120). `marked` is how many places the statement
 * read; `ticked` the places it gave a visit, each as `tickedJson` (a
 * function of the place alias `e`) answers it.
 */
export async function tickPlaces<T>(
  user: number, places: number[], tickedJson: (e: string) => string,
): Promise<{ marked: number; ticked: T[] }> {
  const result = await pool.query<{ marked: number; ticked: T[] }>(`
    WITH places AS (SELECT e.id FROM experiences e
                     WHERE e.id = ANY($2::int[]) AND e.merged_into_id IS NULL FOR SHARE OF e),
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
      ${placeAtWriteSql('$3::int', '$1, e.id, NOW()')}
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
 * neither a division nor an outline, and otherwise the visit.
 */
export async function tickRegion(user: number, region: number, notes: string | null): Promise<{
  found: boolean; placeable: boolean; marked_at: Date | null; notes: string | null; inserted: boolean | null;
}> {
  const result = await pool.query<{
    found: boolean; placeable: boolean; marked_at: Date | null; notes: string | null; inserted: boolean | null;
  }>(`
    WITH region AS (SELECT r.id FROM regions r WHERE r.id = $2 FOR KEY SHARE OF r),
    target AS (${visitTargetSql('region', '$2')}),
    visit AS (
      INSERT INTO user_visits (user_id, region_id, notes, marked_at)
      SELECT $1, target.id, $3, NOW() FROM target
      ON CONFLICT ${oneVisitSql('region')} DO UPDATE SET
        marked_at = NOW(), notes = COALESCE($3, user_visits.notes)
      RETURNING marked_at, notes, (xmax = 0) AS inserted)
    SELECT EXISTS (SELECT 1 FROM region) AS found, EXISTS (SELECT 1 FROM target) AS placeable, visit.*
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
 * every tick reads it; a work or a region takes a trip only under a visit
 * the traveller holds, which their row's trips section is shown for. A
 * work's trip names the venue `venue` it was seen at, where the venue's list
 * shows it (`seenAtLinkSql`). A visit already holding TRIPS_PER_VISIT takes
 * no more: 400 in words. 404 where there is nothing to add it to.
 */
export async function addTrip(user: number, visitOf: VisitOf, date: TripDate, venue: number | null): Promise<TripRow> {
  const days = tripDaysOf(date);
  const visit = visitOf.of === 'place'
    ? `pl AS (${visitTargetSql('place', '$2')}),
    visit AS (
      INSERT INTO user_visits (user_id, experience_id, marked_at)
      SELECT $1, pl.id, NOW() FROM pl
      ON CONFLICT ${oneVisitSql('place')} DO UPDATE SET user_id = EXCLUDED.user_id
      RETURNING id)`
    : `wanted AS (SELECT '${visitOf.of}'::text AS referent, $2::int AS id),
    visit AS (${ownVisitsAtWriteSql('$1', 'wanted', 'ov.id')})`;
  const result = await pool.query<Omit<TripRow, 'id'> & { found: boolean; id: number | null }>(`
    WITH ${visit},
    trip AS (
      INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
      SELECT visit.id, $3, $4, $5, $7, $8, ${visitOf.of === 'work' ? seenAtLinkSql('$2', '$9::int') : 'NULL'}
        FROM visit
       WHERE (SELECT count(*) FROM user_visit_trips held WHERE held.visit_id = visit.id) < $6
      RETURNING id, year, month, day, created_at)
    SELECT EXISTS (SELECT 1 FROM visit) AS found, trip.* FROM (SELECT 1) one LEFT JOIN trip ON true
  `, [user, visitOf.id, date.year, date.month, date.day, TRIPS_PER_VISIT, days.first_day, days.last_day,
     ...(visitOf.of === 'work' ? [venue] : [])]);
  const row = result.rows[0];
  if (!row.found) throw notFound(visitOf.of === 'place' ? 'Experience not found' : 'Visit record not found');
  if (row.id === null) throw badRequest(TOO_MANY_TRIPS);
  return { ...row, id: row.id };
}

/** A referent the offer of a date names: what it is on, and for a work, the venue it was seen at. */
export interface TripTarget extends VisitOf { venueId?: number | null }

/**
 * Add one trip with one date to each of the traveller's visits on `targets`:
 * the offer's answer after a tick, one request for a batch (#2120). A visit
 * gone meanwhile, or holding TRIPS_PER_VISIT already, is left out, never
 * ticked here; a referent named twice takes one trip.
 */
export async function addTrips(
  user: number, targets: TripTarget[], date: TripDate,
): Promise<(TripRow & ReferentRow)[]> {
  const days = tripDaysOf(date);
  const result = await pool.query<TripRow & ReferentRow>(`
    WITH wanted AS (
      SELECT DISTINCT ON (w.referent, w.id) w.referent, w.id, w.venue_id
        FROM jsonb_to_recordset($2::jsonb) AS w(referent text, id int, venue_id int)
       ORDER BY w.referent, w.id, w.venue_id NULLS LAST),
    v AS (${ownVisitsAtWriteSql('$1', 'wanted', 'ov.id, ov.experience_id, ov.treasure_id, ov.region_id, wanted.venue_id')}),
    added AS (
      INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
      SELECT v.id, $3, $4, $5, $7, $8, CASE WHEN v.treasure_id IS NOT NULL THEN ${seenAtLinkSql('v.treasure_id', 'v.venue_id')} END
        FROM v
       WHERE (SELECT count(*) FROM user_visit_trips held WHERE held.visit_id = v.id) < $6
      RETURNING id, visit_id, year, month, day, created_at)
    SELECT v.experience_id, v.treasure_id, v.region_id, added.id, added.year, added.month, added.day, added.created_at
      FROM added JOIN v ON v.id = added.visit_id
     ORDER BY v.experience_id NULLS LAST, v.treasure_id NULLS LAST, v.region_id
  `, [user, JSON.stringify(targets.map(t => ({ referent: t.of, id: t.id, venue_id: t.venueId ?? null }))),
     date.year, date.month, date.day, TRIPS_PER_VISIT, days.first_day, days.last_day]);
  return result.rows;
}

/** One trip's new date, moved only while it still holds `from` where that is given. */
export interface TripMove { id: number; date: TripDate; from?: TripDate }

/**
 * Give several of the traveller's trips new dates at once: the offer's
 * "Change" over every referent its line covers, and its question about the
 * dates it guessed with that question's Undo (#2120). Another traveller's
 * trip, one gone meanwhile, or one that no longer holds the date its `from`
 * names is left out and keeps its date. The date is compared on the row
 * being written, so a change committed meanwhile is the one compared.
 */
export async function changeTrips(user: number, moves: TripMove[]): Promise<(TripRow & ReferentRow)[]> {
  const dates = moves.map(({ id, date, from }) => ({
    id, ...date, ...tripDaysOf(date), guarded: from !== undefined, from_year: from?.year, from_month: from?.month, from_day: from?.day,
  }));
  const result = await pool.query<TripRow & ReferentRow>(`
    UPDATE user_visit_trips t SET year = d.year, month = d.month, day = d.day, first_day = d.first_day, last_day = d.last_day
      FROM jsonb_to_recordset($3::jsonb)
             AS d(id int, year int, month int, day int, first_day int, last_day int,
                  guarded boolean, from_year int, from_month int, from_day int),
           (${ownTripAtWriteSql('$1', 'ANY($2::int[])', 'ot.id, ov.experience_id, ov.treasure_id, ov.region_id')}) own
     WHERE t.id = d.id AND own.id = d.id
       AND (NOT d.guarded OR (t.year, t.month, t.day) IS NOT DISTINCT FROM (d.from_year, d.from_month, d.from_day))
     RETURNING own.experience_id, own.treasure_id, own.region_id, t.id, t.year, t.month, t.day, t.created_at
  `, [user, dates.map(date => date.id), JSON.stringify(dates)]);
  return result.rows;
}

/** Change one trip's date: undefined where the traveller holds no such trip. */
export async function changeTrip(user: number, trip: number, date: TripDate): Promise<(TripRow & ReferentRow) | undefined> {
  const days = tripDaysOf(date);
  const result = await pool.query<TripRow & ReferentRow>(`
    UPDATE user_visit_trips t SET year = $3, month = $4, day = $5, first_day = $6, last_day = $7
      FROM (${ownTripAtWriteSql('$1', '$2', 'ot.id, ov.experience_id, ov.treasure_id, ov.region_id')}) own
     WHERE t.id = own.id
     RETURNING t.id, t.year, t.month, t.day, t.created_at, own.experience_id, own.treasure_id, own.region_id
  `, [user, trip, date.year, date.month, date.day, days.first_day, days.last_day]);
  return result.rows[0];
}

/** Remove one trip; the visit stays. Undefined where the traveller holds no such trip. */
export async function removeTrip(user: number, trip: number): Promise<(TripRow & ReferentRow) | undefined> {
  const result = await pool.query<TripRow & ReferentRow>(`
    DELETE FROM user_visit_trips t
     USING (${ownTripAtWriteSql('$1', '$2', 'ot.id, ov.experience_id, ov.treasure_id, ov.region_id')}) own
     WHERE t.id = own.id
     RETURNING t.id, t.year, t.month, t.day, t.created_at, own.experience_id, own.treasure_id, own.region_id
  `, [user, trip]);
  return result.rows[0];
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
// A curator's separation (ADR-0144, #1887), and a world view's deletion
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

/**
 * The ticks on the regions of the world view `view` (an int expression),
 * deleted as a CTE of the statement that deletes the view: the one delete
 * that takes ticks with it, which the admin was shown counted and confirmed
 * (`getDeleteImpact`). Every other delete of a ticked region is refused by the
 * key, checked at the end of the statement, so the ticks go in the same
 * statement as the regions they stand on (#764).
 */
export function viewTicksGoneSql(view: string): string {
  return `DELETE FROM user_visits gone_tick USING regions gone_region
           WHERE gone_region.id = gone_tick.region_id AND gone_region.world_view_id = ${view}`;
}
