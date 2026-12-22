/**
 * Why a curator acted (#863), as the writes that ask it take it, the
 * curator's word on where a place belongs in a region, a place taken out
 * of one of its kinds, and whether a place still stands, on its card or as
 * the answer to a visit question. In a module of its own
 * because the barrel (`index.ts`) is at the size the development guide allows;
 * the barrel re-exports it.
 *
 * Each reason is a code from the list the act's surface offers
 * (`@tyr/shared/curationLog`), kept in the act's log entry
 * (`db/curationLogWriter.ts`). Required where every surface of the act asks
 * it: an arrival turned away, a place put back against its kind's rule, kept
 * out of a kind, added to one, created by hand, rejected from, placed in or
 * removed from a region, and recorded as gone or that taken back. Optional
 * elsewhere, where an act sent without one is recorded without one.
 */

import { z } from 'zod/v4';
import {
  ADDITION_REASON_CODES, GONE_REASON_CODES, KIND_START_REMOVE_REASON_CODES, KIND_START_SET_REASON_CODES, REFUSAL_REASON_CODES, REGION_REFUSAL_REASON_CODES,
  PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES, PERIOD_CONFIRM_REASON_CODES, PERIOD_CORRECTION_REASON_CODES, PERIOD_REFUSE_REASON_CODES, SOURCE_ANSWER_REASON_CODES,
  STANDS_REASON_CODES, type CurationReasonCode,
} from '@tyr/shared/curationLog';
import { CHECK_VALUES } from '../db/schema.generated.js';
import {
  DATE_SPANS, EARLIEST_MADE_YEAR, EARLIEST_PLACE_YEAR, isValidPlaceDate, latestDayOnEarth, MEMBERSHIP_ENDING, PERIOD_SAYS, periodOf,
  PLACE_ENDINGS, PLACE_USED, type PlaceEnding,
} from '@tyr/shared/lifetime';
import { TYPE_VOCABULARIES } from '@tyr/shared/placeTypes';
import { bodyRowIdSchema } from './rowId.js';
import { NULL_ISLAND_REFUSAL, offNullIsland } from './nullIsland.js';
import { instantSchema } from './instants.js';

const REASON_CODE = 'Why the curator acted, kept in the log entry the act writes.';
const ALWAYS = `${REASON_CODE} Every screen that takes this act asks why.`;

/**
 * The region the curator had open when acting (#863): the log entry names it
 * as where they were working. It grants nothing: the act's scope is checked
 * as it is without it. Absent, the entry names the region the scope check
 * found, or none.
 */
export const openRegionSchema = bodyRowIdSchema.optional()
  .describe('The region the curator had open when acting, recorded as where they were working; grants nothing.');

/** The reason a refusal gives: an arrival turned away, a place kept out of a kind. */
export const refusalReasonSchema = z.enum(REFUSAL_REASON_CODES).optional().describe(REASON_CODE);
/** The reason an addition by hand gives: a place added to a kind, created, or placed in a region. */
export const additionReasonSchema = z.enum(ADDITION_REASON_CODES).describe(ALWAYS);
/** The reason an answer to a source's value gives. */
export const sourceAnswerReasonSchema = z.enum(SOURCE_ANSWER_REASON_CODES).optional().describe(REASON_CODE);

/**
 * The membership a curator's answer is about (#1264, ADR-0084): a place in two
 * kinds can have an arrival in one and a refusal or a held proposal in the
 * other, and the card the curator answered names which. Optional: absent, the
 * endpoint answers the membership `membershipToAnswerSql` picks, which is the
 * place's only one until a merge (#1247). A membership of another place is no
 * question this place has, and is refused as one already answered.
 */
export const answeredMembershipSchema = bodyRowIdSchema.optional();
const NOTE = z.string().max(1000).optional();

/**
 * A curator's answer to a kind's rule refusing a place: `confirm` keeps the
 * refusal, `override` puts the place back, and `take_back` puts back a place
 * a curator kept out, from that keep-out's row in the place's history (#3084).
 *
 * Only a put-back must say why, from an addition's reasons: it goes against
 * the rule, and every surface that offers it asks. A confirmation agrees with
 * the rule and asks nothing; a reason sent with it is a refusal's. A take-back
 * names the act it takes back instead, as every take-back of the history does.
 *
 * No `expected` block, because only one of the two needs a stale-view check.
 * `confirm` hides, so it collides with the `curated_fields` pin a first
 * answer left. `override` reveals and is idempotent across curators, so it
 * stays open on a pinned row: that is the only way back from a refusal, and
 * a way back an earlier click can close is not one.
 */
export const experienceAdmissionBodySchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('confirm'),
    note: NOTE,
    membershipId: answeredMembershipSchema,
    reasonCode: refusalReasonSchema,
    regionId: openRegionSchema,
  }),
  z.object({
    decision: z.literal('override'),
    note: NOTE,
    membershipId: answeredMembershipSchema,
    regionId: openRegionSchema,
    /**
     * Whether later runs keep the row while the rule refuses it for the same
     * reason (the pin, #1367). Absent, they do; false admits it for now and the
     * next run applies the rule again (#1368).
     */
    remember: z.boolean().optional(),
    reasonCode: z.enum(ADDITION_REASON_CODES).describe(`${REASON_CODE} A put-back always says why.`),
  }),
  z.object({
    decision: z.literal('take_back'),
    membershipId: bodyRowIdSchema,
    regionId: openRegionSchema,
    takesBack: bodyRowIdSchema.describe(
      "The keep-out taken back, by its act in the place's history: the curator's own why is that act's (#3084).",
    ),
  }),
]);

/**
 * A curator turning away an arrival (#852, ADR-0053): why, from a refusal's
 * reasons, which every surface that turns an arrival away asks, and the
 * curator's words.
 */
export const refuseArrivalBodySchema = z.object({
  note: NOTE,
  membershipId: answeredMembershipSchema,
  reasonCode: z.enum(REFUSAL_REASON_CODES).describe(`${REASON_CODE} Turning an arrival away always says why.`),
});

/** The reason a place rejected from a region, or removed from one, gives. */
const regionRefusalReasonSchema = z.enum(REGION_REFUSAL_REASON_CODES).describe(ALWAYS);

/**
 * A place rejected from a region: the region, which is also the log entry's,
 * why, and the curator's words, which the rejection keeps as its reason.
 */
export const rejectExperienceBodySchema = z.object({
  regionId: bodyRowIdSchema,
  reason: NOTE.describe('The curator\'s words beside the reason, kept as the rejection\'s reason.'),
  reasonCode: regionRefusalReasonSchema,
});

/**
 * A rejection taken back: the place returns to where its own points put it,
 * which agrees with the placement rule, so no reason is asked.
 */
export const unrejectExperienceBodySchema = z.object({
  regionId: bodyRowIdSchema,
});

/** A place placed in a region by hand: the region, why, and the curator's words. */
export const assignExperienceBodySchema = z.object({
  regionId: bodyRowIdSchema,
  reasonCode: additionReasonSchema,
  note: NOTE,
});

/**
 * A curator's answer about a hand placement whose region an edit changed
 * (ADR-0219 decision 7): keep it in the region it moved to, put it in one of
 * the regions offered, or leave it out of that world view. `regionId` is the
 * region the placement is on as the card showed it.
 */
export const handPlacementAnswerBodySchema = z.object({
  regionId: bodyRowIdSchema,
  answer: z.enum(['keep', 'move', 'leave_out']),
  toRegionId: bodyRowIdSchema.optional().describe('The region offered, for `move` only.'),
}).refine((body) => (body.answer === 'move') === (body.toRegionId !== undefined), {
  message: 'A region is named for a move, and only for a move',
  path: ['toRegionId'],
});

/**
 * A curator's answer to the border ask (#2999): the place stands where its
 * point is (`stands`), its point is off and stands at the coordinate given
 * (`moved`), or the line is drawn off here and the place is in the leaf
 * named (`line`, the line report). `regionId` is the leaf the card showed the
 * point in. No answer stores a region the place is placed in (ADR-0252).
 */
export const borderAnswerBodySchema = z.object({
  regionId: bodyRowIdSchema.describe('The leaf the card showed the point in.'),
  answer: z.enum(CHECK_VALUES.experience_border_answers.answer),
  sideRegionId: bodyRowIdSchema.optional().describe('For `line` only: the leaf the place is in, one the card offered.'),
  latitude: z.number().min(-90).max(90).optional().describe('For `moved` only: where the place stands.'),
  longitude: z.number().min(-180).max(180).optional().describe('For `moved` only: where the place stands.'),
}).refine((body) => (body.answer === 'line') === (body.sideRegionId !== undefined), {
  message: 'A leaf is named for a line drawn off, and only for one',
  path: ['sideRegionId'],
}).refine((body) => (body.answer === 'moved') === (body.latitude !== undefined && body.longitude !== undefined)
  && (body.latitude === undefined) === (body.longitude === undefined), {
  message: 'A coordinate is given for a point that is off, and only for one',
  path: ['latitude'],
}).refine(offNullIsland, NULL_ISLAND_REFUSAL);

/**
 * A curator takes a published place out of one of its kinds from the place's
 * card (#2022), with no question asked: the membership named, why, and the
 * region the curator has open.
 */
export const keepOutOfKindBodySchema = z.object({
  membershipId: bodyRowIdSchema,
  note: NOTE,
  reasonCode: z.enum(REFUSAL_REASON_CODES).describe(ALWAYS),
  regionId: openRegionSchema,
});

/** A place removed from a region however it was placed: why, and the curator's words. */
export const removeFromRegionQuerySchema = z.object({
  reasonCode: regionRefusalReasonSchema,
  note: NOTE,
});

/**
 * A hand-made placement undone. No screen offers it, so a reason is taken
 * where a caller gives one and never asked.
 */
export const unassignQuerySchema = z.object({
  reasonCode: z.enum(REGION_REFUSAL_REASON_CODES).optional().describe(REASON_CODE),
});

/**
 * A listing verdict on an object: whether its sources still list it. Every
 * answer clears its `missing_since`. Whether the place still stands is its
 * own answer (`placeStandingBodySchema`): the two share nothing but the lock.
 */
export const placeStateBodySchema = z.object({
  membership: z.enum(CHECK_VALUES.experiences.source_membership),
  note: NOTE,
  regionId: openRegionSchema,
  /**
   * The row as the curator was looking at it: its listing and whether it was
   * flagged, compared under the write lock, for the reason the point's
   * verdict compares it.
   */
  expected: z.object({
    membership: z.enum(CHECK_VALUES.experiences.source_membership),
    flagged: z.boolean(),
  }),
  /**
   * One kind whose source stopped listing the place while another still lists
   * it (#1264): the verdict is that membership's, and `expected` is its own
   * listing and flag. Absent, the verdict is the place's.
   */
  membershipId: bodyRowIdSchema.optional(),
  /**
   * With `former` on a kind whose list is kept outside the catalogue (World
   * Heritage): the day its listing ended, as the card offered it (Wikidata's
   * day, Liverpool's 21 July 2021) or the curator typed it; null where it is
   * not known. Other kinds have no listing to end, and ignore it.
   */
  listingEnded: z.object({
    year: z.number().int().min(1).max(9999),
    month: z.number().int().min(1).max(12).nullable(),
    day: z.number().int().min(1).max(31).nullable(),
  }).refine((d) => isPastDay(d), {
      message: 'A listing ends on a day that exists and is not still ahead',
    })
    .nullable().optional()
    .describe('With former on a World Heritage membership: the day its listing ended, or null where it is not known.'),
}).refine(b => b.listingEnded === undefined || b.membership === 'former', {
  message: 'A listing ends only with a former verdict',
  path: ['listingEnded'],
});

/** Whether a day a curator gives exists, falls no earlier than `earliestYear` and is not still ahead. */
function isPastDay(
  d: { year: number; month: number | null; day: number | null }, earliestYear = EARLIEST_PLACE_YEAR,
): boolean {
  const today = latestDayOnEarth(new Date());
  const date = { ...d, span: null, circa: false };
  return isValidPlaceDate(date, today.year, earliestYear)
    && periodOf(date).first <= periodOf({ ...today, span: null, circa: false }).first;
}

/** The day a place ended, as a curator gives it: a year, its month, its day, which exists and is not still ahead. */
const placeEndDaySchema = z.object({
  year: z.number().int(),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine((d) => isPastDay(d), { message: 'A place ends on a day that exists and is not still ahead' });

/** A day a curator gives for a held list or a founding, a year before the common era negative. */
export const heldDaySchema = z.object({
  year: z.number().int(),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine((d) => isPastDay(d), { message: 'A day that exists and is not still ahead' });

/** How a place ended, of the endings its own standing takes: a membership's *closed* is not one. */
const placeEndingSchema = z.enum(
  PLACE_ENDINGS.filter((ending) => ending !== MEMBERSHIP_ENDING) as [PlaceEnding, ...PlaceEnding[]],
);

/** A date as a curator's form drew it, compared under the lock: to its precision, or null for none. */
export const shownDateSchema = z.object({
  year: z.number().int(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  span: z.enum(DATE_SPANS).nullable(),
  circa: z.boolean(),
}).nullable();

/**
 * A curator's word on whether a place still stands (ADR-0217 decision 5,
 * #2649): `gone` closes its standing on the day the curator gives, or on none,
 * told how it ended, or not; `stands` opens it again. On a place already gone,
 * `gone` with another day or word corrects its end (Nelson's Pillar's
 * 8 March 1966). A year before the common era is negative (the Colossus of
 * Rhodes, 226 BC).
 *
 * Each answer says why from its own reasons (#863): a place recorded as gone
 * from a gone answer's, its end corrected from a correction's, a gone place
 * that stands from a taken-back one's. Which fits is read under the lock
 * against what the curator saw (`expected.gone`). Naming a kind answers that
 * membership's standing alone (#3093): the Serapeum stands again in Places of
 * worship, its standing in Archaeology unmoved; a museum's ends closed (the
 * Rodin Gallery in 2016), an ending only a kind takes.
 *
 * `founded` sets, changes or takes off the founding of the institution the
 * place is (#3174), the place's and never a kind's, against the founding the
 * curator saw (`expected.founded`), with a correction's reasons: the
 * Gemäldegalerie was founded in 1830.
 *
 * `began` sets, changes or takes off when the place became what a kind offers
 * it as (#3133, ADR-0273), on a kind that reads one (`KINDS_READING_A_START`),
 * against the start the curator saw (`expected.began`): the Genbaku Dome a
 * memorial since 1966, or the Valentin pens one since they were built.
 */
export const placeStandingBodySchema = z.object({
  answer: z.enum(['gone', 'stands', 'founded', 'began']),
  founded: heldDaySchema.nullable().optional()
    .describe('With founded: the day the institution was founded, a year before the common era negative; null takes the founding off.'),
  began: heldDaySchema.nullable().optional()
    .describe("With began: the day the place became what the kind offers it as; null for since it was built, which takes the kind's own start off."),
  until: placeEndDaySchema.nullable().optional()
    .describe('With gone: the day it ended, a year before the common era negative; null or absent where it is not known.'),
  ending: z.enum(PLACE_ENDINGS).nullable().optional()
    .describe(`With gone: how it ended; null or absent where it is not known. ${MEMBERSHIP_ENDING} only with a kind: a museum closes, its building does not.`),
  reasonCode: z.enum(reasonsOf(
    reasonsOf(reasonsOf(GONE_REASON_CODES, STANDS_REASON_CODES), PERIOD_CORRECTION_REASON_CODES),
    reasonsOf(KIND_START_SET_REASON_CODES, KIND_START_REMOVE_REASON_CODES),
  ))
    .describe(`${ALWAYS} A gone answer's reasons, a correction's on a place already gone, a taken-back one's with stands, and with began a start's set or taken-off reasons (own-website and official-notice among them).`),
  note: NOTE,
  regionId: openRegionSchema,
  kindId: bodyRowIdSchema.nullable().optional()
    .describe("The kind whose membership's standing this is (#3093): the place no longer there in that kind, or there again; null or absent for the place's own."),
  /** Whether the place, or its membership in the kind named, was gone as the curator saw it, compared under the write lock. */
  expected: z.object({
    gone: z.boolean(),
    founded: shownDateSchema.optional().describe('With founded: the founding as the curator saw it, null for none.'),
    began: shownDateSchema.optional().describe("With began: the kind's own start as the curator saw it, null for since it was built."),
  }),
}).refine(b => b.answer === 'gone' || (b.until == null && b.ending == null), {
  message: 'Only a gone answer gives a day or says how it ended',
  path: ['until'],
}).refine(b => b.ending !== MEMBERSHIP_ENDING || b.kindId != null, {
  message: 'Only a kind closes: the Rodin Gallery closed as a museum, and its building stands',
  path: ['ending'],
}).refine(b => (b.answer === 'founded') === (b.founded !== undefined) && (b.answer !== 'founded' || b.expected.founded !== undefined), {
  message: 'Only a founded answer gives a founding, and it says the founding it saw',
  path: ['founded'],
}).refine(b => b.answer !== 'founded' || b.kindId == null, {
  message: "A founding is the place's, never a kind's",
  path: ['kindId'],
}).refine(b => (b.answer === 'began') === (b.began !== undefined)
  && (b.answer !== 'began' || (b.expected.began !== undefined && b.kindId != null)), {
  message: 'Only a began answer gives a start, and it names its kind and the start it saw',
  path: ['began'],
});

/** The reasons a standing answer offers, by the answer and whether the place was gone; a founding's are a correction's. */
export function standingReasons(answer: 'gone' | 'stands' | 'founded', wasGone: boolean): readonly CurationReasonCode[] {
  if (answer === 'founded') return PERIOD_CORRECTION_REASON_CODES;
  if (answer === 'stands') return STANDS_REASON_CODES;
  return wasGone ? PERIOD_CORRECTION_REASON_CODES : GONE_REASON_CODES;
}

/** Two surfaces' reasons as one list, each code once, for a body that takes either. */
export function reasonsOf<A extends readonly CurationReasonCode[], B extends readonly CurationReasonCode[]>(
  a: A, b: B,
): Array<A[number] | B[number]> {
  return [...new Set<A[number] | B[number]>([...a, ...b])];
}

/**
 * A curator's answer to a run's question about an offered place with nothing
 * to see (#1770): `refuse` takes the place out of the kind, as the card
 * suggests; `keep` leaves it, and the question is never raised again. A
 * question about a place Jev reads as gone (#3085) is a standing answer:
 * `gone`, with the day it ended and how where the curator knows them and why
 * from a gone answer's reasons, or `stands`, with a reason it was never gone.
 * The server holds each answer to the question it was asked.
 */
export const visitQuestionAnswerBodySchema = z.object({
  decision: z.enum(['keep', 'refuse', 'gone', 'stands']),
  membershipId: bodyRowIdSchema,
  until: placeEndDaySchema.nullable().optional()
    .describe('With gone: the day it ended, a year before the common era negative; null or absent where it is not known.'),
  ending: placeEndingSchema.nullable().optional()
    .describe('With gone: how it ended; null or absent where it is not known.'),
  reasonCode: z.enum(reasonsOf(GONE_REASON_CODES, STANDS_REASON_CODES)).optional()
    .describe('With gone, a gone answer\'s reasons; with stands, a standing one\'s; absent with keep and refuse.'),
  note: NOTE,
}).refine((b) => (b.decision === 'gone' || (b.until == null && b.ending == null)), {
  message: 'Only a gone answer gives a day or says how it ended', path: ['until'],
}).refine((b) => (b.decision === 'gone' || b.decision === 'stands'
  ? (standingReasons(b.decision, false) as readonly string[]).includes(b.reasonCode ?? '')
  : b.reasonCode === undefined), {
  message: 'Choose a reason this answer offers', path: ['reasonCode'],
});

/**
 * When a work was made, as precisely as the curator knows it (#2651): a year, or its month, or its
 * day, from the oldest tools on (`EARLIEST_MADE_YEAR`, so the Clacton Spear's 400,000 BC is
 * sayable). Never a span or circa, which a source states and a curator does not type: strict, so
 * either is refused rather than dropped.
 */
export const workMadeDaySchema = z.strictObject({
  year: z.number().int(),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine((d) => isPastDay(d, EARLIEST_MADE_YEAR), { message: 'A work is made on a day that exists and is not still ahead' });

/** What a use may say (#3133): a type of a kind's vocabulary (`@tyr/shared/placeTypes`). Not in worship is a condition (#3254). */
const USE_VALUES = Object.values(TYPE_VOCABULARIES).flatMap((vocabulary) => vocabulary.map((entry) => entry.value)) as unknown as [string, ...string[]];

/** The most uses a place's list holds (#3133): an answer names each, so the server writes no longer list than one can answer. */
export const MOST_USES = 100;

/**
 * A curator's answer to a place's uses (#3133, ADR-0217 decision 2): a yes or
 * a no to each use the place holds now (`current`, every one of them, in its
 * order), which of the uses the source's list names are said yes to, by their
 * place in it, the rest being said no to, and the uses the curator adds by
 * hand, each a type of the kind, with its days. Hagia
 * Sophia's mosque from 1453 until 1931 is a yes, and a church from 537 until
 * 1453 is added. An added use with no end still holds.
 */
export const usesAnswerSchema = z.strictObject({
  current: z.array(z.strictObject({
    use: z.string().max(400).describe("The use as the card showed it, by its identity (`keyOfUse`, `@tyr/shared/lifetime`)."),
    keep: z.boolean().describe('A yes (true) or a no (false) to it.'),
  })).max(MOST_USES)
    .describe('Each use the place holds now, in its order, as the card showed it, with its answer: none is dropped unseen, and a list that changed since is refused.'),
  confirmed: z.array(z.number().int().min(0).max(99)).max(100)
    .describe("The places in the source's list, counted from 0, of the uses said yes to."),
  added: z.array(z.strictObject({
    what: z.enum(USE_VALUES).describe("What the place was used as: a type of the kind's vocabulary, `church`."),
    from: heldDaySchema.nullable().describe('When it began; null where not known.'),
    until: heldDaySchema.nullable().describe('When it ended; null where it still holds.'),
  })).max(20).describe('The uses the curator adds.'),
});

/**
 * A curator's answer to a list of a place's periods a run held back (#2649,
 * `controllers/experience/heldPeriods.ts`): yes writes the source's list, with
 * the day it ended, how it ended or the day it opened the curator gave
 * instead where one is given (null: not known), or, on the place's uses,
 * the ones the curator says yes to and adds (`usesAnswerSchema`, #3133); no
 * keeps what the place holds.
 * `expected.askedAt` is the day the card says the list was asked, compared
 * under the lock, so a card drawn before the source said something else
 * answers nothing.
 */
export const heldPeriodAnswerBodySchema = z.object({
  recordId: bodyRowIdSchema,
  ofMembership: z.boolean(),
  says: z.enum(PERIOD_SAYS),
  answer: z.enum(['yes', 'no']),
  until: heldDaySchema.nullable().optional().describe('With yes: the day it ended instead of the source\'s; null where not known.'),
  ending: z.enum(PLACE_ENDINGS.filter((ending) => ending !== MEMBERSHIP_ENDING) as [PlaceEnding, ...PlaceEnding[]])
    .nullable().optional().describe('With yes, on the place\'s standing: how it ended instead of the source\'s word; null where not known.'),
  from: heldDaySchema.nullable().optional().describe('With yes: the day it opened instead of the source\'s; null where not known.'),
  ruinStood: z.boolean().optional().describe(
    'With no, on the place\'s standing: its ruin stood in the source\'s long gap, which is written as a ruin over it (#3135).',
  ),
  inRuinsSince: z.boolean().optional().describe(
    'With no, on the place\'s standing the source ends: it stands in ruins since that end, which is written as a ruin from it (#3135).',
  ),
  uses: usesAnswerSchema.optional().describe(
    'With yes, on the place\'s uses where the source or the place names one (#3133): each use the place holds kept or'
    + ' taken off, each the source names said yes to, and those the curator adds, written as the curator\'s list.'
    + ' A use list that neither names is answered as dates, without it.',
  ),
  reasonCode: z.enum(reasonsOf(
    reasonsOf(PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES),
    reasonsOf(PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES),
  )).describe(`${ALWAYS} A confirmation's reasons with yes, a refusal's with no; a past position's own (#2893).`),
  note: NOTE,
  regionId: openRegionSchema,
  expected: z.object({ askedAt: instantSchema }),
}).refine(b => b.answer === 'yes' || (b.until === undefined && b.ending === undefined && b.from === undefined), {
  message: 'Only a yes gives a day or says how it ended',
  path: ['answer'],
}).refine(b => !b.ofMembership || b.ending === undefined, {
  message: 'A kind\'s own standing ends by closing, and takes no other word',
  path: ['ending'],
}).refine(b => !b.ruinStood || (b.answer === 'no' && b.says === 'stood' && !b.ofMembership), {
  message: 'Only a no to the place\'s standing says its ruin stood',
  path: ['ruinStood'],
}).refine(b => !b.inRuinsSince || (b.answer === 'no' && b.says === 'stood' && !b.ofMembership && !b.ruinStood), {
  message: 'Only a no to the place\'s end says it stands in ruins since',
  path: ['inRuinsSince'],
}).refine(b => b.uses === undefined || (b.says === PLACE_USED && b.answer === 'yes'), {
  message: 'Only a yes to a place\'s uses says which',
  path: ['uses'],
}).refine(b => b.uses === undefined || (b.until === undefined && b.ending === undefined && b.from === undefined), {
  message: 'A use gives its days in its own row',
  path: ['uses'],
}).refine(b => b.uses === undefined || b.uses.current.length + b.uses.confirmed.length + b.uses.added.length > 0, {
  message: 'A yes keeps a use or takes one off; a no to every one the source names is the no',
  path: ['uses'],
});
