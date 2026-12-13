/**
 * What the trip routes accept (#2120, ADR-0202): a trip's date, a trip's id,
 * and the visits an untick removed, given back for its Undo. A trip hangs
 * under a visit on a place, a work or a region alike (#2653, ADR-0219
 * decision 2).
 */

import { z } from 'zod/v4';
import { isValidTripDate } from '@tyr/shared/approximateDates';
import { VISIT_REFERENTS } from '@tyr/shared/visits';
import { bodyRowIdSchema, rowIdSchema } from './rowId.js';
import { instantSchema } from './instants.js';

/** A trip's date's fields: a year, a month within it, a day within that, each optional. */
const DATE_FIELDS = {
  year: z.number().int().nullable(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
};

type TripDateFields = { year: number | null; month: number | null; day: number | null };

/** A trip's date held to `isValidTripDate` (`@tyr/shared/approximateDates`), from 1900 to next year. */
function dated<T extends z.ZodRawShape>(shape: T) {
  return z.object({ ...DATE_FIELDS, ...shape }).refine(
    date => isValidTripDate(date as unknown as TripDateFields, new Date().getUTCFullYear() + 1), {
      message: 'A month needs a year, a day needs a month, and the date has to exist, from 1900 to next year',
    },
  );
}

/**
 * A trip's date as the traveller gives it (#2120): a year, a month within
 * it, a day within that, each optional, and all three empty for a trip they
 * do not remember the date of.
 */
export const tripDateBodySchema = dated({});

/**
 * A trip on a work seen, with the venue it was seen at: the museum whose list
 * of works the traveller's trips section stands in (ADR-0225 decision 43).
 */
export const workTripBodySchema = dated({
  experienceId: bodyRowIdSchema.optional().describe('The venue the work was seen at, whose list shows it.'),
});

/** What a visit is on, as a body names it (`VisitOf`). */
const visitOfBodySchema = z.object({
  of: z.enum(VISIT_REFERENTS),
  id: bodyRowIdSchema,
});

export const tripIdParamSchema = z.object({
  tripId: rowIdSchema,
});

/**
 * The most trips adding a trip lets one visit hold (#2120): a trip a day for a
 * year is more than a traveller returns to one place. A merge or a restore
 * can leave a visit with more, which its removal and its Undo still take
 * whole (`RESTORE_LIMITS`).
 */
export const TRIPS_PER_VISIT = 365;

/** A trip added to a visit that already holds `TRIPS_PER_VISIT`, in words. */
export const TOO_MANY_TRIPS = 'A visit holds at most 365 trips: remove one to add another';

/**
 * The most one removal takes and one Undo puts back (#2120), the same
 * numbers on both sides, so a removal never deletes what its Undo would
 * refuse. Unticking a whole with *Unmark all* removes it and every part, and
 * the largest whole holds 758 parts, so 1,000 visits leaves room. 10,000
 * trips is past any traveller (365 a visit is the most a visit takes by
 * adding) and bounds the rows one restore writes into the caller's own
 * visits; a single visit takes up to all of it.
 */
export const RESTORE_LIMITS = { visits: 1000, trips: 10000 } as const;

const RESTORE_TOO_MUCH = 'An Undo puts back at most 1,000 visits and 10,000 trips at once';

/** A removal larger than its Undo could put back, refused before anything is deleted, in words. */
export const TOO_MUCH_TO_UNDO = 'This would remove more than 1,000 visits or 10,000 trips at once, '
  + 'more than an Undo can put back: remove them one region at a time';

/** Visits an untick removed, given back whole for its Undo (#2120). */
export const restoreVisitsBodySchema = z.object({
  visits: z.array(z.object({
    visitOf: visitOfBodySchema,
    markedAt: instantSchema.nullable(),
    notes: z.string().max(2000).nullable(),
    rating: z.number().int().min(1).max(5).nullable(),
    trips: z.array(dated({ venueId: bodyRowIdSchema.nullable().optional() })).max(RESTORE_LIMITS.trips, RESTORE_TOO_MUCH),
  })).min(1).max(RESTORE_LIMITS.visits, RESTORE_TOO_MUCH),
}).refine(body => body.visits.reduce((sum, visit) => sum + visit.trips.length, 0) <= RESTORE_LIMITS.trips, {
  message: RESTORE_TOO_MUCH,
});

/**
 * One trip a removal took, given back for its Undo (#2890): the visit it was
 * under, its date as it was, and for a work's, the venue it was seen at.
 */
export const restoreTripBodySchema = dated({
  visitOf: visitOfBodySchema,
  venueId: bodyRowIdSchema.nullable().optional().describe('For a work, the venue it was seen at.'),
});

/**
 * One date for several things the traveller has just ticked, places, works
 * and regions: the offer's answer (#2120, #2653). They are a set: each takes
 * one trip, so one named twice still takes one. A work names the venue it
 * was seen at, which its trip names in turn.
 */
export const addTripsBodySchema = z.object({
  visits: z.array(visitOfBodySchema.extend({
    venueId: bodyRowIdSchema.nullable().optional().describe('For a work, the venue it was seen at.'),
  })).min(1).max(RESTORE_LIMITS.visits),
  date: tripDateBodySchema,
});

/** A trip named twice in one change of dates, in words. */
export const TRIP_NAMED_TWICE = 'Each trip can be given only one new date';

/**
 * New dates for several of the traveller's trips at once: the offer's
 * "Change" (#2120). Each trip once, since one statement writes them all and
 * two dates for one trip would leave which of them stays undefined. `from`
 * moves a trip only while it still holds that date: the offer's question
 * about the dates it guessed, and its Undo, move only what nobody has
 * changed since, in this tab or another.
 */
export const changeTripsBodySchema = z.object({
  trips: z.array(z.object({
    id: bodyRowIdSchema,
    date: tripDateBodySchema,
    from: tripDateBodySchema.optional().describe('The date the trip must still hold to be moved: a trip changed since is left out.'),
  })).min(1).max(RESTORE_LIMITS.trips),
}).refine(body => new Set(body.trips.map(trip => trip.id)).size === body.trips.length, {
  message: TRIP_NAMED_TWICE,
});
