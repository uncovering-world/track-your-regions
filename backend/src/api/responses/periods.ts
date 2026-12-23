/**
 * A place's periods as the curator's screens read them (#2649, ADR-0217):
 * one period, its two ends, and a place's standing with whose view it is.
 */

import { z } from 'zod/v4';
import { DATED_FACTS, type DatedFact } from '@tyr/shared/datedFacts';
import { CLOSURE_REASONS, DATE_SPANS, PLACE_ENDINGS } from '@tyr/shared/lifetime';

/** One end of a period as a source or a curator states it (`db/placePeriodsWriter.ts`). */
export const PeriodDate = z.strictObject({
  year: z.number().int().describe('A year before the common era is negative.'),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  span: z.enum(DATE_SPANS).nullable().describe('A decade, century or millennium stated by one of its years.'),
  circa: z.boolean(),
  property: z.string().nullable().describe('The Wikidata property it was read from (`P576`), or null.'),
  statement: z.string().nullable().describe('The Wikidata statement it was read from, or null.'),
});
export type PeriodDate = z.infer<typeof PeriodDate>;

/** A point a place stood at, with the region a reader would find it in there. */
export const PastSite = z.strictObject({
  latitude: z.number(),
  longitude: z.number(),
  region: z.string().nullable().describe('The smallest region of the first public world view that holds it; null where none does.'),
});
export type PastSite = z.infer<typeof PastSite>;

export const Period = z.strictObject({
  from: PeriodDate.nullable().describe('When it began; null where that is not known.'),
  ended: z.boolean(),
  until: PeriodDate.nullable().describe('When it ended; null on an open period and on one that ended on a day not known.'),
  ending: z.enum(PLACE_ENDINGS).nullable().describe('How the place stopped standing, on a standing period that ended.'),
  at: PastSite.optional().describe('On a past position (#2893): where the place stood in it.'),
  what: z.string().optional().describe('On a named use (#3133): what the place was used as, a type of a kind it is in (`mosque`).'),
  useClass: z.string().nullable().optional().describe('On a named use (#3133): the Wikidata class it was read from (`Q33506`); null on a use a curator named by hand.'),
  classLabel: z.string().optional().describe(
    "On a source's span not in worship (#3254): the label of the class or the use it was read from (`secularized church`).",
  ),
});
export type Period = z.infer<typeof Period>;

export const KindStanding = z.strictObject({
  kindId: z.number().int(),
  kindName: z.string(),
  gone: z.boolean().describe('Whether the place is gone in this kind: no longer there as what the kind offers it as.'),
  periods: z.array(Period).describe("The kind's own standing periods, in time order."),
  byCurator: z.boolean().describe('Whether a curator set them, or decided the source\'s view.'),
  canAnswer: z.boolean().describe("Whether the requester may answer this kind's standing: its source is in their curator scope."),
}).describe("One kind's standing of its own (#3093), a source's that differs from the place's or a curator's word on that kind: the Serapeum, no longer there in Places of worship.");

export const KindStart = z.strictObject({
  kindId: z.number().int(),
  kindName: z.string(),
  type: z.string().nullable().describe("The place's type in the kind (`memorial`), which names what it became."),
  since: PeriodDate.nullable().describe('When the place became what the kind offers it as; null where that is since it was built.'),
  source: z.string().nullable().describe('Whose word the start is: Curators, or the source a run read it from; null where none is held.'),
  canAnswer: z.boolean().describe("Whether the requester may set it: the kind's source is in their curator scope."),
}).describe('When a place became what a kind that reads a start offers it as (#3133, ADR-0273): the Valentin pens a memorial since 2015.');

export const PlaceStanding = z.strictObject({
  gone: z.boolean().describe('Whether the place is gone: it has standing periods and none is open.'),
  periods: z.array(Period).describe('Its standing periods for every kind, in time order.'),
  kinds: z.array(KindStanding).describe('Each kind that holds a standing of its own, with its periods, a curator\'s that says what the place says included.'),
  source: z.string().nullable().describe('The source whose view they are; null where none is held.'),
  item: z.string().nullable().describe('The Wikidata item that source knows the place by, where its ids are Wikidata\'s.'),
  byCurator: z.boolean().describe('Whether a curator set them, or decided the source\'s view.'),
  founded: PeriodDate.nullable().describe('When the institution the place is was founded (#3174); null where it holds no founding.'),
  foundingByCurator: z.boolean().describe('Whether a curator set the founding or took it off, so no run fills it (#3174).'),
  starts: z.array(KindStart).describe('Each kind the place is in that reads a start of its own (`KINDS_READING_A_START`), with that start.'),
}).describe("A place's standing as the curate dialog shows it (#2649).");
export type PlaceStanding = z.infer<typeof PlaceStanding>;

export const PastPosition = z.strictObject({
  id: z.number().int().describe('The row that holds it, which a curator takes it off by.'),
  period: Period,
  source: z.string().describe('Whose word it is: the source a curator confirmed it from, or Curators.'),
}).describe("One of a place's past positions as the Dates section lists it (#2893).");
export type PastPosition = z.infer<typeof PastPosition>;

export const PlacePastPositions = z.strictObject({
  positions: z.array(PastPosition).describe('In time order.'),
  today: PastSite.nullable().describe('Where the place stands today, which the form to add one draws beside the map\'s pin; null on a whole.'),
}).describe("The sites a place stood at before, for the curate dialog (#2893).");
export type PlacePastPositions = z.infer<typeof PlacePastPositions>;

/** The periods of one dated fact, with whose word they are and whether one may be added to them. */
export const HeldDatedFact = z.strictObject({
  fact: z.enum(Object.keys(DATED_FACTS) as [DatedFact, ...DatedFact[]]).describe('Its ruins (`ruined`) or its spans not in worship (`secular`).'),
  periods: z.array(Period).describe('In time order, the one whose start is not known first. A change or a removal names one by sending it back as `seen`.'),
  source: z.string().nullable().describe('Whose word the list is: Curators, or the source a run read it from; null where none is held.'),
  addable: z.boolean().describe('Whether one may be added on this place: a span not in worship only on a place in Places of worship.'),
});

export const PlaceDatedFacts = z.strictObject({
  facts: z.array(HeldDatedFact),
}).describe("The dated facts of a place a curator corrects, for the curate dialog (#3353, ADR-0302): the Church of Our Lady in Dresden in ruins 1945 until 2005, the Old Synagogue in Kraków not in worship since 1958.");
export type PlaceDatedFacts = z.infer<typeof PlaceDatedFacts>;

export const PlaceUse = z.strictObject({
  use: z.string().describe('Its identity (`keyOfUse`), which a curator dates, renames or takes it off by.'),
  what: z.string().nullable().describe('What the place was used as, a type of a kind (`mosque`); null on an end of use no source names.'),
  period: Period,
});

export const PlaceUses = z.strictObject({
  uses: z.array(PlaceUse).describe('In time order: the one whose start is not known first.'),
  source: z.string().nullable().describe('Whose word the list is: Curators, or the source a run read it from; null where none is held.'),
  choices: z.array(z.strictObject({ value: z.string(), label: z.string() }))
    .describe("What a use may be named: the types of the kinds the place is in, World Heritage's criteria left out."),
}).describe('What a place was used as, for the curate dialog (#3133): the Mosque-Cathedral of Córdoba a mosque until 1236 and a cathedral since.');
export type PlaceUses = z.infer<typeof PlaceUses>;

/** Where a closure or a season was read before a curator confirmed it (ADR-0059 decision 2). */
const ReadFrom = z.strictObject({
  osmRef: z.string().describe('The OpenStreetMap object, `way/313659704`.'),
  openingHours: z.string().describe('Its `opening_hours` as it was read.'),
  layerAsOf: z.iso.datetime({ offset: true }).describe('The day the layer it was read from was current to.'),
}).nullable().describe('Null on one a curator entered without a proposal.');

const Decided = {
  decidedBy: z.string().nullable().describe('The curator who confirmed or last corrected it, by name, or that their account is deleted; null where unknown.'),
  decidedByYou: z.boolean(),
  decidedAt: z.iso.datetime({ offset: true }).nullable(),
};

export const PlaceClosure = z.strictObject({
  id: z.number().int().describe('Names the closure in an end or a correction; never reused.'),
  from: PeriodDate.nullable(),
  until: PeriodDate.nullable().describe('Its last day; null where no end is known.'),
  why: z.enum(CLOSURE_REASONS).nullable(),
  inForce: z.boolean().describe('Whether it holds today: begun, and not past its last day. One that does not is not shown to readers.'),
  ahead: z.boolean().describe('Whether it has not begun yet: confirmed today for a renovation from 1 March 2027, shown to readers from that day.'),
  readFrom: ReadFrom,
  ...Decided,
});
export type PlaceClosure = z.infer<typeof PlaceClosure>;

export const PlaceSeason = z.strictObject({
  id: z.number().int(),
  fromMonth: z.number().int(),
  untilMonth: z.number().int(),
  shifts: z.boolean(),
  readFrom: ReadFrom,
  ...Decided,
});
export type PlaceSeason = z.infer<typeof PlaceSeason>;

export const PlaceClosuresAndSeasons = z.strictObject({
  closures: z.array(PlaceClosure).describe('Its closures, the latest first.'),
  seasons: z.array(PlaceSeason),
}).describe("A place's closures and seasons as the curate dialog shows them (#2649, mock C7).");
export type PlaceClosuresAndSeasons = z.infer<typeof PlaceClosuresAndSeasons>;

export const ClosuresChanged = z.strictObject({
  experienceId: z.number().int(),
}).describe('A closure or a season changed.');
export type ClosuresChanged = z.infer<typeof ClosuresChanged>;
