/**
 * A traveller's trips (#2120, ADR-0202), under a visit to a place, a work
 * seen or a region alike (#2653): their own data, read and written under
 * /api/users/me. Imported by the trips editor's lazy chunk alone, so a
 * visitor's entry chunk carries none of it.
 */
import type {
  AddTripsBodyVisitsItem, RemovedVisit, TripDateBody, TripRemoved, TripSaved, TripsDated, VisitOf, VisitsRestored,
  VisitTrips,
} from './client.generated';
import {
  deleteUsersMeTripsByTripId, getUsersMeViewedTreasuresByTreasureIdTrips, getUsersMeVisitedExperiencesByExperienceIdTrips,
  getUsersMeVisitedRegionsByRegionIdTrips, patchUsersMeTripsByTripId, postUsersMeTrips,
  postUsersMeViewedTreasuresByTreasureIdTrips, postUsersMeVisitedExperiencesByExperienceIdTrips,
  postUsersMeTripsRestore, postUsersMeVisitedRegionsByRegionIdTrips, postUsersMeVisitsRestore, putUsersMeTrips,
} from './client.generated';

export type {
  RemovedVisit, Ticked, Trip, TripDateBody, TripRemoved, TripSaved, TripsDated, VisitOf, VisitsRestored, VisitTrips,
} from './client.generated';

/** What the offer of a date names a visit by: what it is on, and for a work, the venue it was seen at. */
export type TripTarget = AddTripsBodyVisitsItem;

/** The traveller's trips under their visit on `visitOf`, newest first. */
export async function fetchTrips(visitOf: VisitOf): Promise<VisitTrips> {
  if (visitOf.of === 'work') return getUsersMeViewedTreasuresByTreasureIdTrips(visitOf.id);
  if (visitOf.of === 'region') return getUsersMeVisitedRegionsByRegionIdTrips(visitOf.id);
  return getUsersMeVisitedExperiencesByExperienceIdTrips(visitOf.id);
}

/** A trip under the visit on `visitOf`; a work's names the venue it was seen at. */
export async function addTrip(visitOf: VisitOf, date: TripDateBody, venueId?: number): Promise<TripSaved> {
  if (visitOf.of === 'work') return postUsersMeViewedTreasuresByTreasureIdTrips(visitOf.id, { ...date, experienceId: venueId });
  if (visitOf.of === 'region') return postUsersMeVisitedRegionsByRegionIdTrips(visitOf.id, date);
  return postUsersMeVisitedExperiencesByExperienceIdTrips(visitOf.id, date);
}

export async function changeTrip(tripId: number, date: TripDateBody): Promise<TripSaved> {
  return patchUsersMeTripsByTripId(tripId, date);
}

export async function removeTrip(tripId: number): Promise<TripRemoved> {
  return deleteUsersMeTripsByTripId(tripId);
}

/**
 * A removed trip's Undo (#2890): the trip put back under the visit on `visitOf`
 * with the date it held, and for a work's, the venue the removal named; never
 * refused for a date that no longer fits, which its answer flags.
 */
export async function restoreTrip(visitOf: VisitOf, removed: TripRemoved): Promise<TripSaved> {
  const { year, month, day } = removed.trip;
  return postUsersMeTripsRestore({ visitOf, year, month, day, venueId: removed.venueId });
}

/** An untick's Undo: the visits it removed, each with its trips, put back in one request. */
export async function restoreVisits(visits: RemovedVisit[]): Promise<VisitsRestored> {
  return postUsersMeVisitsRestore({ visits });
}

/** The offer's answer after a tick (#2120): one trip with one date under each visit, in one request. */
export async function addTrips(visits: TripTarget[], date: TripDateBody): Promise<TripsDated> {
  return postUsersMeTrips({ visits, date });
}

/**
 * The offer's question about the dates it guessed, and its Undo: each trip
 * moved to its `date` only while it still holds `from`, in one request.
 */
export async function moveTrips(moves: { id: number; date: TripDateBody; from: TripDateBody }[]): Promise<TripsDated> {
  return putUsersMeTrips({ trips: moves });
}

/** The offer's "Change": the trips its line saved, all given one new date in one request. */
export async function changeTrips(tripIds: number[], date: TripDateBody): Promise<TripsDated> {
  return putUsersMeTrips({ trips: tripIds.map(id => ({ id, date })) });
}
