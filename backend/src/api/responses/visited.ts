/**
 * What the visits client's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/visited.ts` calls, declared once. That is a
 * reader's visited regions, objects and places, the works they have seen, and
 * how far through an object they are.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { z } from 'zod/v4';

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true }).nullable();

export const VisitedRegion = z.strictObject({
  region_id: z.number().int(),
  visited_at: timestamp,
  notes: z.string().nullable(),
}).describe('A region the reader has marked visited.');
export type VisitedRegion = z.infer<typeof VisitedRegion>;

export const VisitedRegions = z.array(VisitedRegion).describe('The reader\'s visited regions, newest first.');
export type VisitedRegions = z.infer<typeof VisitedRegions>;

export const VisitedExperienceIds = z.strictObject({
  visitedIds: z.array(z.number().int()).describe(
    'The objects the reader has visited: those they ticked, every place one of them lies within (#2125), and every'
    + ' whole above one, at any depth (ADR-0206). The Struve Geodetic Arc after one station is visited, and Palace'
    + ' Square after the Alexander Column.',
  ),
  wholeTickedIds: z.array(z.number().int()).describe(
    'The wholes the reader ticked as a whole, without naming a part: "I was there, I don\'t remember which part".'
    + ' Not a whole showing a pin of its own, where that tick is the pin\'s (#2120).',
  ),
  pinTickedIds: z.array(z.number().int()).describe(
    'The places with a pin of their own the reader ticked themselves, which a pin\'s checkbox shows (ADR-0232 decision 3).'
    + ' A whole visited only through one of its places is visited and its own pin unticked.',
  ),
  wholeProgress: z.array(z.strictObject({
    experienceId: z.number().int(),
    visited: z.number().int().nullable()
      .describe('The offered leaves the reader visited; null for "?": the whole visited and none of them named.'),
    total: z.number().int().describe('The whole\'s offered leaves, one or more.'),
  })).describe(
    'Every whole the reader has been to, at any depth, with its count over its offered leaves (ADR-0206): the'
    + ' Struve Geodetic Arc after one station reads 1 of 34 in every region it is listed in, and ticked as a whole'
    + ' "? of 34". A whole with no offered leaf is not listed, nor one whose places no source lists in full: a'
    + ' whole of parts a Wikidata statement or a curator claims, and a work cast more than once (#2125).',
  ),
  countedFrom: z.array(z.strictObject({
    experienceId: z.number().int(),
    fromName: z.string().describe('A place the reader ticked that lies within it, the first by name.'),
  })).describe(
    'The places visited only because a place the reader ticked lies within them (#2125): Palace Square, counted'
    + ' from a visit to the Alexander Column.',
  ),
  total: z.number().int(),
}).describe('The objects the reader has visited, and how far through each whole of them.');
export type VisitedExperienceIds = z.infer<typeof VisitedExperienceIds>;

/**
 * A place a tick gave a visit it did not have (#2120): its id and name, and
 * where the traveller ticked it, which is what the offer of a date after a
 * tick reads to tell a trip from a backfill.
 */
export const TickedPlace = z.strictObject({
  experienceId: z.number().int(),
  name: z.string(),
  longitude: z.number().describe(
    'Where the tick was: the point ticked, or the place\'s own point for a tick on the place; for a serial site,'
    + ' which has none, the point its World Heritage record gives.',
  ),
  latitude: z.number(),
}).describe('A place a tick gave a visit it did not have.');
export type TickedPlace = z.infer<typeof TickedPlace>;

export const ExperienceVisitMarked = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  experienceName: z.string(),
  id: z.number().int().describe('The visit\'s own row.'),
  marked_at: timestamp.describe('When the tick was made, not when the traveller was there: that is a trip\'s (#2120).'),
  notes: z.string().nullable(),
  rating: z.number().int().nullable(),
  ticked: z.array(TickedPlace).describe('The place, when the tick gave it a visit it did not have: none when it only renewed one, or when the place stands nowhere yet (a serial site none of whose places is shown, ADR-0210).'),
}).describe('An object marked visited, or its visit renewed.');
export type ExperienceVisitMarked = z.infer<typeof ExperienceVisitMarked>;

/** A trip's date: a year, a month within it and a day within that, each null where not known (#2120). */
const tripDateFields = {
  year: z.number().int().nullable(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
};

export const Trip = z.strictObject({
  id: z.number().int(),
  ...tripDateFields,
  createdAt: timestamp,
}).describe('One trip to a place, with its approximate date: all three parts null is a trip whose date the traveller does not remember (#2120). Only its traveller reads it.');
export type Trip = z.infer<typeof Trip>;

export const VisitTrips = z.strictObject({
  experienceId: z.number().int(),
  visited: z.boolean().describe('Whether the traveller holds a visit on the place itself.'),
  trips: z.array(Trip).describe('Newest first, a trip whose date is not known last.'),
}).describe('A traveller\'s trips to one place.');
export type VisitTrips = z.infer<typeof VisitTrips>;

export const TripSaved = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  trip: Trip,
}).describe('A trip added, or its date changed.');
export type TripSaved = z.infer<typeof TripSaved>;

export const TripsDated = z.strictObject({
  success: z.literal(true),
  trips: z.array(z.strictObject({ experienceId: z.number().int(), trip: Trip })),
}).describe('Trips added to several places at once, or several trips given one date: what the offer of a date after a tick writes (#2120).');
export type TripsDated = z.infer<typeof TripsDated>;

export const TripRemoved = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  trip: Trip.describe('The trip as it stood, for its Undo, which adds it again.'),
}).describe('A trip removed; the visit stays, with no date if it was the last.');
export type TripRemoved = z.infer<typeof TripRemoved>;

export const RemovedVisit = z.strictObject({
  experienceId: z.number().int(),
  markedAt: timestamp,
  notes: z.string().nullable(),
  rating: z.number().int().nullable(),
  trips: z.array(z.strictObject(tripDateFields)),
}).describe('A visit an untick removed, with its trips, given back whole so its Undo can restore it.');
export type RemovedVisit = z.infer<typeof RemovedVisit>;

export const ExperienceVisitUnmarked = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  removed: z.array(RemovedVisit),
}).describe('An object no longer marked visited.');
export type ExperienceVisitUnmarked = z.infer<typeof ExperienceVisitUnmarked>;

export const PlacesMarked = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  regionId: z.number().int().nullable().describe('The region the marking was limited to, or null for the whole object.'),
  placesMarked: z.number().int().describe('How many of its places the marking reached, those already visited included.'),
  ticked: z.array(TickedPlace).describe('The places the marking gave a visit they did not have, each at its pin.'),
}).describe('Every place of an object, or of it within a region, marked visited.');
export type PlacesMarked = z.infer<typeof PlacesMarked>;

export const PlacesUnmarked = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  regionId: z.number().int().nullable(),
  placesUnmarked: z.number().int().describe('How many places lost their tick, the object\'s own among them.'),
  removed: z.array(RemovedVisit),
}).describe('Every place of an object, or of it within a region, no longer marked visited.');
export type PlacesUnmarked = z.infer<typeof PlacesUnmarked>;

export const VisitsRestored = z.strictObject({
  success: z.literal(true),
  restored: z.number().int().describe('How many visits were restored with their trips.'),
}).describe('Visits an untick removed, put back with their trips.');
export type VisitsRestored = z.infer<typeof VisitsRestored>;

export const ViewedTreasureIds = z.strictObject({
  viewedTreasureIds: z.array(z.number().int()),
}).describe('The works the reader has marked seen.');
export type ViewedTreasureIds = z.infer<typeof ViewedTreasureIds>;

export const TreasureViewMarked = z.strictObject({
  success: z.literal(true),
  treasureId: z.number().int(),
  treasureName: z.string(),
  experienceId: z.number().int().nullable().describe('The museum marked visited with it, where the call named one.'),
  experienceName: z.string().nullable(),
}).describe('A work marked seen.');
export type TreasureViewMarked = z.infer<typeof TreasureViewMarked>;

export const TreasureViewUnmarked = z.strictObject({
  success: z.literal(true),
  treasureId: z.number().int(),
}).describe('A work no longer marked seen.');
export type TreasureViewUnmarked = z.infer<typeof TreasureViewUnmarked>;
