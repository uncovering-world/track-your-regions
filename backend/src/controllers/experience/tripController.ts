/**
 * A traveller's trips (#2120, ADR-0202), under a visit to a place, a work
 * seen or a region alike (#2653, ADR-0219 decision 2): each a time they were
 * there, with a date known to a day, a month, a year or not at all. Their own
 * data: every route is under `/api/users/me` and every read and write is of
 * the caller's own visits. A route naming one trip answers 404 for another
 * traveller's, never 403, so an id says nothing about whose it is; a batch
 * (`addTrips`, `changeTrips`) leaves another traveller's trip, or a referent
 * the caller has no visit on, out of its answer.
 *
 * Every write is `db/visitWriter.ts`'s, which reads the visit or the referent
 * it writes for inside its own statement, under a lock.
 */

import type { z } from 'zod/v4';
import { pool } from '../../db/index.js';
import {
  VISIT_COLUMNS, liveVisitsSql, misfitFactsSql, tripOrderSql, visitOfRow, type MisfitFacts, type VisitOf,
} from '../../db/visits.js';
import * as visitWriter from '../../db/visitWriter.js';
import type { DatedTrips, Refused, TripRow } from '../../db/visitWriter.js';
import { notFound } from '../../middleware/errorHandler.js';
import { regionsVisibleToReaders } from '../../middleware/worldViewVisibility.js';
import { noLongerFitsWords, refusalOf } from './tripMisfit.js';
import type { experienceIdParamSchema, regionIdParamSchema, treasureIdParamSchema } from '../../types/index.js';
import type {
  addTripsBodySchema, changeTripsBodySchema, restoreTripBodySchema, restoreVisitsBodySchema, tripDateBodySchema,
  tripIdParamSchema, workTripBodySchema,
} from '../../types/trips.js';
import type { Trip, TripRemoved, TripSaved, TripsDated, VisitsRestored, VisitTrips } from '../../api/responses/visited.js';

/** A trip as an answer gives it; one whose place's dates changed after it was written says so (`doesNotFit`). */
function tripOf(row: TripRow, misfit: MisfitFacts | null = null): Trip {
  return {
    id: row.id, year: row.year, month: row.month, day: row.day, createdAt: row.created_at?.toISOString() ?? null,
    doesNotFit: misfit && noLongerFitsWords(misfit),
  };
}

/** What a write answered, or its refusal thrown as a 409 in words (`refusalOf`). */
function written<T extends object>(answer: T | Refused): T {
  if ('refused' in answer) throw refusalOf(answer);
  return answer;
}

/** The trips a batch dated, each with its referent, or its refusal thrown. */
function datedOf(answer: DatedTrips): TripsDated {
  const { trips } = written(answer);
  return { success: true, trips: trips.map(row => ({ visitOf: visitOfRow(row), trip: tripOf(row) })) };
}

/**
 * The caller's visit on a referent of `of`, as `lv`, that counts: on a place
 * no merge folded (`liveVisitsSql`), on a work or on a region. `$1` is the
 * caller, `$2` the referent's id.
 */
function ownVisitSql(of: VisitOf['of']): string {
  if (of === 'place') return `${liveVisitsSql('$1')} lv WHERE lv.experience_id = $2`;
  return `user_visits lv WHERE lv.user_id = $1 AND lv.${VISIT_COLUMNS[of]} = $2`;
}

/**
 * The caller's trips under their visit on `visitOf`, newest first, each that
 * no longer fits what stood on its days with why (ADR-0225 decision 41): a
 * trip written before its place's dates changed is flagged and never deleted.
 */
async function tripsOn(caller: Express.User, visitOf: VisitOf): Promise<VisitTrips> {
  const result = await pool.query<{
    visited: boolean;
    trips: (Omit<TripRow, 'created_at'> & { created_at: string | null; misfit: MisfitFacts | null })[];
  }>(`
    SELECT EXISTS (SELECT 1 FROM ${ownVisitSql(visitOf.of)}) AS visited,
           COALESCE((SELECT json_agg(json_build_object('id', tr.id, 'year', tr.year, 'month', tr.month,
                                                       'day', tr.day, 'created_at', tr.created_at,
                                                       'misfit', ${misfitFactsSql('tv.experience_id', 'tr.at_link_id', 'tr.first_day', 'tr.last_day', 'tv.region_id')})
                                     ORDER BY ${tripOrderSql('tr')})
                       FROM user_visit_trips tr JOIN user_visits tv ON tv.id = tr.visit_id
                      WHERE tr.visit_id IN (SELECT lv.id FROM ${ownVisitSql(visitOf.of)})), '[]'::json) AS trips
  `, [caller.id, visitOf.id]);
  const row = result.rows[0];
  return {
    visitOf,
    visited: row.visited,
    trips: row.trips.map(({ misfit, ...trip }) => tripOf(
      { ...trip, created_at: trip.created_at ? new Date(trip.created_at) : null }, misfit,
    )),
  };
}

/**
 * The caller's trips to one place, newest first
 * GET /api/users/me/visited-experiences/:experienceId/trips
 */
export async function getTrips(
  { params: { experienceId }, caller }: { params: z.output<typeof experienceIdParamSchema>; caller: Express.User },
): Promise<VisitTrips> {
  return tripsOn(caller, { of: 'place', id: experienceId });
}

/**
 * The caller's trips to see one work, newest first
 * GET /api/users/me/viewed-treasures/:treasureId/trips
 */
export async function getWorkTrips(
  { params: { treasureId }, caller }: { params: z.output<typeof treasureIdParamSchema>; caller: Express.User },
): Promise<VisitTrips> {
  return tripsOn(caller, { of: 'work', id: treasureId });
}

/**
 * The caller's trips somewhere in one region, newest first
 * GET /api/users/me/visited-regions/:regionId/trips
 */
export async function getRegionTrips(
  { params: { regionId }, caller }: { params: z.output<typeof regionIdParamSchema>; caller: Express.User },
): Promise<VisitTrips> {
  return tripsOn(caller, { of: 'region', id: regionId });
}

/**
 * Add a trip to a place, ticking it where the traveller had not yet
 * POST /api/users/me/visited-experiences/:experienceId/trips
 */
export async function addTrip(
  { params: { experienceId }, body, caller }: {
    params: z.output<typeof experienceIdParamSchema>;
    body: z.output<typeof tripDateBodySchema>;
    caller: Express.User;
  },
): Promise<TripSaved> {
  const visitOf: VisitOf = { of: 'place', id: experienceId };
  const { trip } = written(await visitWriter.addTrip(caller.id, visitOf, body, null));
  return { success: true, visitOf, trip: tripOf(trip) };
}

/**
 * Add a trip to a work the traveller has seen, naming the venue it was seen at
 * POST /api/users/me/viewed-treasures/:treasureId/trips
 */
export async function addWorkTrip(
  { params: { treasureId }, body: { experienceId, ...date }, caller }: {
    params: z.output<typeof treasureIdParamSchema>;
    body: z.output<typeof workTripBodySchema>;
    caller: Express.User;
  },
): Promise<TripSaved> {
  const visitOf: VisitOf = { of: 'work', id: treasureId };
  const { trip } = written(await visitWriter.addTrip(caller.id, visitOf, date, experienceId ?? null));
  return { success: true, visitOf, trip: tripOf(trip) };
}

/**
 * Add a trip somewhere in a region the traveller has ticked
 * POST /api/users/me/visited-regions/:regionId/trips
 */
export async function addRegionTrip(
  { params: { regionId }, body, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    body: z.output<typeof tripDateBodySchema>;
    caller: Express.User;
  },
): Promise<TripSaved> {
  const visitOf: VisitOf = { of: 'region', id: regionId };
  const { trip } = written(await visitWriter.addTrip(caller.id, visitOf, body, null));
  return { success: true, visitOf, trip: tripOf(trip) };
}

/**
 * Add one trip with one date under each of several visits the caller holds:
 * the offer's answer after a tick, one request for a batch (#2120)
 * POST /api/users/me/trips
 *
 * A referent with no visit (unticked meanwhile) or whose visit holds
 * TRIPS_PER_VISIT already is left out of the answer, never ticked here.
 */
export async function addTrips(
  { body, caller }: { body: z.output<typeof addTripsBodySchema>; caller: Express.User },
): Promise<TripsDated> {
  return datedOf(await visitWriter.addTrips(caller.id, body.visits, body.date));
}

/**
 * Give several of the caller's trips new dates at once: the offer's "Change"
 * over every referent its line covers, and its question about the dates it
 * guessed with that question's Undo (#2120)
 * PUT /api/users/me/trips
 */
export async function changeTrips(
  { body, caller }: { body: z.output<typeof changeTripsBodySchema>; caller: Express.User },
): Promise<TripsDated> {
  return datedOf(await visitWriter.changeTrips(caller.id, body.trips));
}

/**
 * Change a trip's date
 * PATCH /api/users/me/trips/:tripId
 */
export async function changeTrip(
  { params: { tripId }, body, caller }: {
    params: z.output<typeof tripIdParamSchema>;
    body: z.output<typeof tripDateBodySchema>;
    caller: Express.User;
  },
): Promise<TripSaved> {
  const answer = await visitWriter.changeTrip(caller.id, tripId, body);
  if (!answer) throw notFound('Trip not found');
  const { trip } = written(answer);
  return { success: true, visitOf: visitOfRow(trip), trip: tripOf(trip) };
}

/**
 * Remove a trip; the visit stays, with no date if it was the last
 * DELETE /api/users/me/trips/:tripId
 */
export async function removeTrip(
  { params: { tripId }, caller }: { params: z.output<typeof tripIdParamSchema>; caller: Express.User },
): Promise<TripRemoved> {
  const row = await visitWriter.removeTrip(caller.id, tripId);
  if (!row) throw notFound('Trip not found');
  return { success: true, visitOf: visitOfRow(row), trip: tripOf(row), venueId: row.venue_id };
}

/**
 * Put back one trip a removal took, with the date it held: its Undo, never
 * refused for a date that no longer fits, which it answers flagged (#2890)
 * POST /api/users/me/trips/restore
 */
export async function restoreTrip(
  { body: { visitOf, venueId, ...date }, caller }: { body: z.output<typeof restoreTripBodySchema>; caller: Express.User },
): Promise<TripSaved> {
  const { trip, misfit } = await visitWriter.restoreTrip(caller.id, visitOf, date, venueId ?? null);
  return { success: true, visitOf, trip: tripOf(trip, misfit) };
}

/**
 * Put back visits an untick removed, each with its trips: its Undo
 * POST /api/users/me/visits/restore
 */
export async function restoreVisits(
  { body, caller }: { body: z.output<typeof restoreVisitsBodySchema>; caller: Express.User },
): Promise<VisitsRestored> {
  // A region of a hidden world view is put back by an admin only, as a tick on one is made (#2997): anyone
  // else's is left out as a region that is gone is, so the count says nothing about which hidden ids exist.
  let visits = body.visits;
  if (caller.role !== 'admin') {
    const visible = await regionsVisibleToReaders(visits.filter(visit => visit.visitOf.of === 'region').map(visit => visit.visitOf.id));
    visits = visits.filter(visit => visit.visitOf.of !== 'region' || visible.has(visit.visitOf.id));
  }
  return { success: true, restored: await visitWriter.restoreVisits(caller.id, visits) };
}
