/**
 * What the visits client's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/visited.ts` and `frontend/src/api/trips.ts`
 * call, declared once. That is a reader's visited regions, objects and places,
 * the works they have seen, how far through an object they are, and the trips
 * under a visit of any of them (#2653, ADR-0219 decisions 1 and 2).
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { REGION_CHANGE_ACTS } from '@tyr/shared/regionChanges';
import { REGION_VISIT_HOWS, VISIT_REFERENTS } from '@tyr/shared/visits';
import { z } from 'zod/v4';

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true }).nullable();

/** What a visit is on, exactly one of three (ADR-0219 decision 1). */
export const VisitOf = z.strictObject({
  of: z.enum(VISIT_REFERENTS).describe('A place of the catalogue, a work seen in a museum, or a region of a world view.'),
  id: z.number().int().describe('The place\'s, the work\'s or the region\'s id.'),
}).describe('What a visit is on: the Uffizi, the Mona Lisa, Toscana.');
export type VisitOf = z.infer<typeof VisitOf>;

export const VisitedRegion = z.strictObject({
  region_id: z.number().int(),
  marked_at: timestamp.describe('When the tick was made, not when the traveller was there: that is a trip\'s.'),
  notes: z.string().nullable(),
}).describe('A region the reader has marked visited.');
export type VisitedRegion = z.infer<typeof VisitedRegion>;

export const RegionVisitState = z.strictObject({
  region_id: z.number().int(),
  how: z.enum(REGION_VISIT_HOWS).describe(
    'counted: a visit counts in the region, by a tick on a region of the view\'s counting layer (its leaves) or a'
    + ' place ticked in one, here or in a region under it: Toscana, Italy and Europe after the Uffizi. somewhere:'
    + ' the reader was in it and has not said where on the layer, by a tick above the layer (France), a tick in'
    + ' another view that this view holds only above the layer, or a place in two counted regions whose side is'
    + ' not said (the Øresund Bridge paints the region holding Hovedstaden and Skåne, and neither of them).',
  ),
  name: z.string(),
  parent_region_id: z.number().int().nullable().describe('The region it stands under in the view, or null at the top.'),
  parts: z.number().int().describe('How many regions of today stand directly under it: 20 for Italy, 0 for a leaf.'),
  tick: z.strictObject({
    marked_at: timestamp.describe('When the tick was made, not when the traveller was there: that is a trip\'s.'),
    notes: z.string().nullable(),
  }).nullable().describe('The reader\'s own tick on this region, or null where it is painted by other visits alone.'),
}).describe('A region of the view the reader has visited, and how (ADR-0219 decisions 3 to 5 and 9).');
export type RegionVisitState = z.infer<typeof RegionVisitState>;

export const RegionVisitStates = z.array(RegionVisitState).describe(
  'Every region of one world view the reader has visited, read from their ticks on its regions, their ticks in'
  + ' other views through the region here that holds all of the ticked region\'s divisions, and the places they'
  + ' ticked, by where each place\'s own ground lies. Nothing is stored for it. A whole ticked as a whole paints'
  + ' nothing, nor does a whole or a container visited through a place inside it.',
);
export type RegionVisitStates = z.infer<typeof RegionVisitStates>;

export const PlaceSides = z.array(z.strictObject({
  experienceId: z.number().int(),
  name: z.string(),
  askedOn: z.array(z.number().int()).describe(
    'The smallest regions of the view that hold all of its sides, whose rows ask which side: Europe for the Øresund'
    + ' Bridge in the Administrative view. Empty where the view has no region above all of them.',
  ),
  sides: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string(),
    ticked: z.boolean().describe('A region tick of the reader\'s own stands on it or on a region under it: this side is said.'),
  })).describe('The regions of the view its ground lies on, the lowest of each branch, in name order: Hovedstaden and Skåne.'),
})).describe(
  'The places the reader ticked whose ground lies on two or more regions of one world view, each with the regions it'
  + ' lies on (ADR-0219 decision 5). The answer to "which side" is a region tick of its own, so a side is said by any'
  + ' tick that holds it, and both sides by two ticks. Read from the reader\'s ticks, never stored.',
);
export type PlaceSides = z.infer<typeof PlaceSides>;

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
      .describe('The offered leaves the reader visited; null where it reads "Some of N places": the whole visited and none of them named.'),
    total: z.number().int().describe('The whole\'s offered leaves, one or more.'),
  })).describe(
    'Every whole the reader has been to, at any depth, with its count over its offered leaves (ADR-0206): the'
    + ' Struve Geodetic Arc after one station reads 1 of 34 in every region it is listed in, and ticked as a whole'
    + ' "Some of 34 places". A whole with no offered leaf is not listed, nor one whose places no source lists in full: a'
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
 * What a tick gave a visit it did not have (#2120, #2653): a place, a work
 * seen or a region, its name, and where the traveller ticked it, which is
 * what the offer of a date after a tick reads to tell a trip from a backfill.
 */
export const Ticked = z.strictObject({
  visitOf: VisitOf,
  venueId: z.number().int().nullable().describe('For a work seen, the venue it was seen at, which a trip on it names; null otherwise.'),
  name: z.string(),
  longitude: z.number().describe(
    'Where the tick was: the point ticked, or the place\'s own point for a tick on the place; for a serial site,'
    + ' which has none, the point its World Heritage record gives; for a work, its venue\'s; for a region, its anchor.',
  ),
  latitude: z.number(),
  stood: z.strictObject({
    spans: z.array(z.strictObject({
      from: z.number().int().nullable().describe('The first year a trip may fall in; null where the period gives no start.'),
      until: z.number().int().nullable().describe('The last year a trip may fall in; null on an open period and one that ended on a day not known.'),
    })).describe('Each period, in time order: Nelson\'s Pillar 1809 to 1966; the Cathedral of Christ the Saviour 1883 to 1931, then from 2000.'),
    today: z.boolean().describe('Whether today is one of its days, so a trip of today fits.'),
  }).nullable().describe(
    'When a trip on it may be dated, as a dated trip is held to it (#2653, #3042): the place\'s standing periods, a work\'s'
    + ' venue\'s, a region\'s own; null where none is held, and any date fits. For a work these are its venue\'s alone:'
    + ' when the work hung there and when the venue was closed are left to the save, which refuses a date outside them.',
  ),
}).describe('A place, a work or a region a tick gave a visit it did not have.');
export type Ticked = z.infer<typeof Ticked>;

export const ExperienceVisitMarked = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  experienceName: z.string(),
  id: z.number().int().describe('The visit\'s own row.'),
  marked_at: timestamp.describe('When the tick was made, not when the traveller was there: that is a trip\'s (#2120).'),
  notes: z.string().nullable(),
  rating: z.number().int().nullable(),
  ticked: z.array(Ticked).describe('The place, when the tick gave it a visit it did not have: none when it only renewed one, or when the place stands nowhere yet (a serial site none of whose places is shown, ADR-0210).'),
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
  doesNotFit: z.string().nullable().describe(
    'Why the trip no longer fits what stood on its days, where the dates of its place, its work or the venue changed'
    + ' after it was written, as its traveller reads it: "Nelson\'s Pillar was destroyed on 8 March 1966. Change the'
    + ' date or remove this trip." Null where nothing says it does not fit: a trip with no date is never compared, a trip'
    + ' just added or changed fits or was refused, and the answer of a removal does not compare the trips it took away.'
    + ' A trip a removal\'s Undo puts back is compared, and comes back flagged where it no longer fits.'
    + ' Such a trip is kept, never deleted (ADR-0225 decision 41).',
  ),
}).describe('One trip to a place, with its approximate date: all three parts null is a trip whose date the traveller does not remember (#2120). Only its traveller reads it.');
export type Trip = z.infer<typeof Trip>;

export const VisitTrips = z.strictObject({
  visitOf: VisitOf,
  visited: z.boolean().describe('Whether the traveller holds a visit on it: on the place itself, the work or the region.'),
  trips: z.array(Trip).describe('Newest first, a trip whose date is not known last.'),
}).describe('A traveller\'s trips to one place, one work or one region.');
export type VisitTrips = z.infer<typeof VisitTrips>;

export const TripSaved = z.strictObject({
  success: z.literal(true),
  visitOf: VisitOf,
  trip: Trip,
}).describe('A trip added, its date changed, or a removed trip put back.');
export type TripSaved = z.infer<typeof TripSaved>;

export const TripsDated = z.strictObject({
  success: z.literal(true),
  trips: z.array(z.strictObject({ visitOf: VisitOf, trip: Trip })),
}).describe('Trips added under several visits at once, or several trips given one date: what the offer of a date after a tick writes (#2120).');
export type TripsDated = z.infer<typeof TripsDated>;

export const TripRemoved = z.strictObject({
  success: z.literal(true),
  visitOf: VisitOf,
  trip: Trip.describe('The trip as it stood, for its Undo, which puts it back (`POST /api/users/me/trips/restore`).'),
  venueId: z.number().int().nullable().describe('On a trip of a work seen, the venue it was seen at; null otherwise.'),
}).describe('A trip removed; the visit stays, with no date if it was the last.');
export type TripRemoved = z.infer<typeof TripRemoved>;

export const RemovedVisit = z.strictObject({
  visitOf: VisitOf,
  markedAt: timestamp,
  notes: z.string().nullable(),
  rating: z.number().int().nullable(),
  trips: z.array(z.strictObject({
    ...tripDateFields,
    venueId: z.number().int().nullable().describe('On a trip of a work seen, the venue it was seen at; null otherwise.'),
  })),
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
  ticked: z.array(Ticked).describe('The places the marking gave a visit they did not have, each at its pin.'),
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
  ticked: z.array(Ticked).describe('The work and its museum, each where the tick gave it a visit it did not have, at the museum\'s point: none when the call named no museum.'),
}).describe('A work marked seen.');
export type TreasureViewMarked = z.infer<typeof TreasureViewMarked>;

export const TreasureViewUnmarked = z.strictObject({
  success: z.literal(true),
  treasureId: z.number().int(),
  removed: z.array(RemovedVisit),
}).describe('A work no longer marked seen; its museum stays visited.');
export type TreasureViewUnmarked = z.infer<typeof TreasureViewUnmarked>;

export const RegionVisitMarked = z.strictObject({
  ...VisitedRegion.shape,
  ticked: z.array(Ticked).describe('The region, when the tick gave it a visit it did not have and it has a point to stand at.'),
}).describe('A region marked visited, or its visit renewed.');
export type RegionVisitMarked = z.infer<typeof RegionVisitMarked>;

export const MovedRegionVisit = z.strictObject({
  regionId: z.number().int().describe('The region the tick is on now: Central Italy.'),
  regionName: z.string(),
  worldViewId: z.number().int(),
  worldViewName: z.string(),
  formerRegionName: z.string().describe('The region the tick was on before an edit of its world view moved it: Tuscany.'),
  change: z.strictObject({
    act: z.enum(REGION_CHANGE_ACTS),
    decidedAt: z.iso.datetime({ offset: true }),
  }).nullable().describe('The edit that moved it, or null where the world view it was in was deleted.'),
  offers: z.array(z.strictObject({ id: z.number().int(), name: z.string() }))
    .describe('The regions now on the ground of the region it was on, which the reader may choose; none where nothing replaced it.'),
  markedAt: timestamp,
  notes: z.string().nullable(),
  trips: z.array(z.strictObject({
    year: z.number().int().nullable(), month: z.number().int().nullable(), day: z.number().int().nullable(),
  })).describe('The tick\'s trips, newest first.'),
}).describe(
  'A tick an edit of its world view moved and turned lighter (ADR-0219 decision 6): "Tuscany was divided in three.'
  + ' Which were you in?", or "Tuscany is no longer on this map".',
);
export type MovedRegionVisit = z.infer<typeof MovedRegionVisit>;

export const MovedRegionVisits = z.array(MovedRegionVisit).describe('The reader\'s moved ticks still asked about.');
export type MovedRegionVisits = z.infer<typeof MovedRegionVisits>;

export const MovedRegionVisitAnswered = z.strictObject({
  ticked: z.number().int().describe('The regions chosen that the answer gave a visit; one already ticked keeps its own.'),
}).describe('A moved tick answered: it stays where it is, asked no more.');
export type MovedRegionVisitAnswered = z.infer<typeof MovedRegionVisitAnswered>;

export const RegionVisitUnmarked = z.strictObject({
  success: z.literal(true),
  regionId: z.number().int(),
  removed: z.array(RemovedVisit).describe('The visit taken away, with its trips, for its Undo; none where the region was not marked.'),
}).describe('A region no longer marked visited.');
export type RegionVisitUnmarked = z.infer<typeof RegionVisitUnmarked>;
