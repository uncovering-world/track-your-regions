/**
 * What the review queue client's calls answer (ADR-0066): the success bodies of
 * the endpoints `frontend/src/api/reviewQueue.ts` calls, declared once. That is
 * the queue itself, its open questions as points on a map (#2477), a run's batch
 * set aside and brought back, and a page of rows answered at once (#852).
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 *
 * A card's keys follow what the queries select. Keys every query selects but
 * the client has always treated as optional stay optional here, because the
 * cards are built and tested from partial rows. A looser type never promises
 * less than the server sends.
 */

import { VIEW_FIELDS } from '../../db/sourceViews.js';
import { GATE_PASSES } from '../../services/sync/changeSet.js';
import { EVIDENCE_DOORS } from '../../services/sync/fieldEvidence.js';
import { z } from 'zod/v4';
import { LISTING_ENDINGS, PERIOD_SAYS } from '@tyr/shared/lifetime';
import { HandPlacement } from './handPlacement.js';
import { SeriesQuestion } from './seriesQuestion.js';
import { UnplacedWorkCard } from './unplacedWork.js';
import { BorderAsk } from './borderAsk.js';
import { MergeGroup } from './mergeGroup.js';
import { CommonsCredit } from './placeOutline.js';
import { PastSite, Period } from './periods.js';
import { SuccessorProposal } from './replacement.js';
import { PartsAnItemHolds } from './parts.js';
import { SitePoint } from './sitePoint.js';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { WITNESSES } from '../../services/sync/visit/witnesses.js';
import {
  QUEUE_ITEM_KINDS, QUEUE_KINDS, REVIEW_ANSWERS, WAITING_SUBS,
} from '../../controllers/experience/reviewQueueVocabulary.js';
import { CURATION_REASON_CODES } from '@tyr/shared/curationLog';
import { AdmissionWhy } from './admission.js';
import { CardCrowding, ContentKind } from './curation.js';
import { DescriptionSource, MadeDate, WorkVenue } from './experiences.js';
import { LinkedPlace } from './linkedPlace.js';
import { ImageCredit } from './imageCredit.js';
import { AttributedArtists } from './placePeople.js';
import { WorkArticle } from './workFields.js';

export const RegionCrossing = z.strictObject({
  worldView: z.string().describe('The hierarchy whose regions the move crosses.'),
  from: z.string().nullable().describe('The region placement puts the stored point in; null where it is placed in none.'),
  to: z.string().nullable().describe('The region placement puts the proposed point in; null where it is placed in none.'),
}).describe('A hierarchy where a coordinate move places the place in other regions, or out of or into its regions (#2203).');
export type RegionCrossing = z.infer<typeof RegionCrossing>;

/** A timestamp as the wire carries it: an ISO string, from a `Date` or from PostgreSQL's JSON. */
const timestamp = z.iso.datetime({ offset: true });

const SourceMembership = z.enum(CHECK_VALUES.experiences.source_membership);

export const QueueKind = z.enum(QUEUE_KINDS)
  .describe('The class of an open question, which a batch answer names a row by.');
export type QueueKind = z.infer<typeof QueueKind>;

export const WaitingSub = z.enum(WAITING_SUBS).describe('A gated sub-kind a `waiting` question groups (ADR-0025).');
export type WaitingSub = z.infer<typeof WaitingSub>;

export const ReviewAnswer = z.enum(REVIEW_ANSWERS)
  .describe('The two answers every review row has, and the third two kinds have (#852).');
export type ReviewAnswer = z.infer<typeof ReviewAnswer>;

export const FieldEvidence = z.strictObject({
  door: z.enum(EVIDENCE_DOORS).describe('What the field was read through.'),
  of: z.string().describe('The Wikidata item, the World Heritage property\'s number or the OpenStreetMap object.'),
  statement: z.string().describe('What was read of it: a property (P625), the label or description, a dataset field, the outline.'),
  readAt: z.iso.date().describe('The day it was read: a Wikidata subset\'s dump day where the run read the subset.'),
}).describe('What a run read a proposed value from (#2650).');
export type FieldEvidence = z.infer<typeof FieldEvidence>;

export const PlaceNear = z.strictObject({
  name: z.string(),
  what: z.enum(['place', 'region']).describe('A place of the catalogue within 500 m of the point, else the smallest region holding it in the first public world view.'),
}).describe('What a point is near, named from the catalogue alone.');
export type PlaceNear = z.infer<typeof PlaceNear>;

// One field a run proposed, as its field row holds it and the queue serves it:
// `old` is absent where the place held no value, `new` where the source dropped one.
const changedField = {
  field: z.string(),
  old: z.unknown().describe('The stored value the run found. Absent where there was none.'),
  new: z.unknown().describe('The value the source offered.'),
  significance: z.enum(CHECK_VALUES.experience_sync_changes.significance).optional(),
  curatedConflict: z.boolean().optional().describe('A curator had claimed the field, so the stored value won on purpose.'),
  held: z.boolean().optional()
    .describe("The source's gate kept the write out of a row readers see, so a verdict is waiting (ADR-0025)."),
  attributed: z.strictObject({ old: z.array(z.string()), new: z.array(z.string()) }).optional().describe(
    'On a work\'s `artists`: the names of `old` and of `new` held by attribution (ADR-0320). Absent where nobody is in doubt.',
  ),
  passedTheGate: z.enum(GATE_PASSES).optional().describe(
    'On a row the gate holds, a rewrite it let through unasked, and why (#1353): a qualifier added to a name, a credit'
    + ' re-read for the same picture or arriving for it where the place holds none (ADR-0151), an area re-measured by'
    + ' under a tenth, a Wikidata item arriving where the place'
    + ' held none (ADR-0129), a subtitle arriving where the place held none (ADR-0133), a type its kind has no word'
    + ' for, replaced by one it has (ADR-0135), a type moved to another word of its kind (ADR-0193), a field no reader is shown, a text rewritten in its typesetting'
    + ' alone (ADR-0139), a coordinate moved under 250 m, in the same division and no nearer another place (ADR-0140),'
    + ' or how sure the same makers are (ADR-0320).',
  ),
  regionCrossings: z.array(RegionCrossing).optional().describe(
    'On a `location` field of a card: every hierarchy where the move places the place in other regions. Empty where it keeps them.',
  ),
  evidence: FieldEvidence.optional().describe('What the run read the proposed value from. Absent where nothing says.'),
  proposedNear: PlaceNear.nullable().optional().describe(
    'On a `location` field of a card: what the proposed point is near. Null where nothing of the catalogue is.',
  ),
  currentNear: PlaceNear.nullable().optional().describe(
    'On a `location` field of a card: what the point readers see now is near, named as `proposedNear` is. Null where nothing of the catalogue is.',
  ),
};

export const ChangedField = z.strictObject(changedField).describe('One field a run proposed to change.');
export type ChangedField = z.infer<typeof ChangedField>;

export const FieldClaim = z.strictObject({
  by: z.string().describe('The curator, or "a curator" where they set no display name; that their account is deleted, where it is.'),
  at: timestamp,
}).describe('Who claimed a field, and when.');
export type FieldClaim = z.infer<typeof FieldClaim>;

export const EarlierAnswer = z.strictObject({
  by: z.string(),
  at: timestamp,
  action: z.enum(['accepted_source', 'declined_source']).optional()
    .describe('Which answer it was. Absent on rows written before refusing was possible.'),
  applied: z.unknown().describe('What that answer was about: the value taken, or the one refused.'),
}).describe('An earlier answer on the same field.');
export type EarlierAnswer = z.infer<typeof EarlierAnswer>;

export const ProposedField = z.strictObject({
  ...changedField,
  claim: FieldClaim.nullable().optional()
    .describe('Who claimed the field. Absent where the claim predates the log, or where the gate holds the field.'),
  decidedBefore: z.array(EarlierAnswer).optional()
    .describe('Every earlier answer on this field, newest first, refusals as well as acceptances.'),
}).describe("One of the object's own fields a run proposed, as its card asks about it.");
export type ProposedField = z.infer<typeof ProposedField>;

export const HeldPart = z.strictObject({
  kind: ContentKind,
  item: z.strictObject({ name: z.string().nullable(), ref: z.string().nullable() })
    .describe('The part as the record names it: the name as the run saw it, never rewritten (ADR-0026).'),
  storedName: z.string().nullable().optional()
    .describe("The stored row's name now, where the row was found, since a part corrected since has another."),
  fields: z.array(ChangedField).describe('The held fields of the part.'),
  placeId: z.number().int().nullable().optional().describe('The place the part is, which a correction is written on.'),
  curatedFields: z.array(z.string()).nullable().optional().describe('The fields a curator has claimed on the stored place.'),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  ordinal: z.number().int().nullable().optional(),
  treasureId: z.number().int().nullable().optional(),
  artists: z.array(z.string()).nullable().optional(),
  attributedArtists: AttributedArtists.nullable().optional(),
  artistsCurated: z.boolean().nullable().optional(),
  workCuratedFields: z.array(z.string()).nullable().optional().describe('The fields a curator has claimed on the stored work.'),
  venueCount: z.number().int().nullable().optional().describe('How many museums hang the work.'),
  venues: z.array(WorkVenue).nullable().optional().describe('Those museums, named.'),
  made: MadeDate.nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  imageCredit: ImageCredit.nullable().optional(),
  treasureType: z.string().nullable().optional(),
  wikipediaUrl: WorkArticle.optional(),
}).describe(
  "One part of an object whose field a gated run held (ADR-0037), with what the stored row adds. The row's fields"
  + ' are null where no offered row answers to the record.',
);
export type HeldPart = z.infer<typeof HeldPart>;

export const CountedWork = z.strictObject({
  name: z.string(),
  type: z.string().nullable(),
  artists: z.array(z.string()),
  attributedArtists: AttributedArtists,
  artistsCurated: z.boolean(),
  imageUrl: z.string().nullable(),
  imageCredit: ImageCredit.nullable().optional(),
  made: MadeDate.nullable(),
  externalId: z.string().describe("The source's own id for the work: a Wikidata QID for everything stored today."),
  wikipediaUrl: WorkArticle.optional(),
}).describe('A famous work the kind\'s rule weighed.');
export type CountedWork = z.infer<typeof CountedWork>;

export const PendingPoint = z.strictObject({
  id: z.number().int().describe("The part's record in the whole, which a publish or a refusal names (ADR-0213)."),
  placeId: z.number().int().describe('The part, which a correction is written on.'),
  name: z.string().nullable(),
  externalRef: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  curatedFields: z.array(z.string()).optional(),
}).describe('An unread part under a row readers already see, by its list line.');
export type PendingPoint = z.infer<typeof PendingPoint>;

export const ShownAt = LinkedPlace.extend({
  kind: z.string().nullable().describe('The kind the museum is listed under, as the row names it beside the link.'),
}).describe('The museum readers already see an unread work in, other than this one, with what a link to its card is built from (#2207).');
export type ShownAt = z.infer<typeof ShownAt>;

export const PendingWork = z.strictObject({
  id: z.number().int(),
  name: z.string().nullable(),
  artists: z.array(z.string()),
  attributedArtists: AttributedArtists,
  artistsCurated: z.boolean(),
  made: MadeDate.nullable(),
  imageUrl: z.string().nullable(),
  iconic: z.boolean(),
  externalId: z.string().optional().describe("The work's own Wikidata id, where the row opens the item from (#806)."),
  treasureType: z.string().nullable().optional(),
  imageCredit: ImageCredit.nullable().optional(),
  curatedFields: z.array(z.string()).nullable().optional(),
  venueCount: z.number().int().nullable().optional(),
  venues: z.array(WorkVenue).nullable().optional().describe('The museums that hang the work, named.'),
  shownAt: ShownAt.nullable().optional().describe(
    'Where readers already see the work, other than here, so the row names the place and links it (#2207); null for a work new to the catalogue.',
  ),
  placedBy: z.literal('wikipedia').nullable().optional()
    .describe("Set where only English Wikipedia's collection shelf places the work here, Wikidata naming no holder (ADR-0166):"
      + ' read off this museum\'s placement of the work.'),
  sitelinks: z.number().int().nullable().optional()
    .describe('How many Wikipedia language editions write about the work (ADR-0082).'),
  wikipediaUrl: WorkArticle.optional(),
}).describe('An unread work under a row readers already see.');
export type PendingWork = z.infer<typeof PendingWork>;

export const WithdrawnPoint = z.strictObject({
  id: z.number().int().describe('The part whose line the list withdrew.'),
  placeId: z.number().int().describe('The part, which a correction is written on.'),
  recordId: z.number().int().describe('The part\'s record in the whole, which the answer is written on (ADR-0216).'),
  name: z.string().nullable(),
  externalRef: z.string().nullable(),
  missingSince: timestamp,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  visited: z.boolean().describe('Whether anyone had been there. The visit survives either answer (ADR-0022).'),
  replacedMetres: z.number().nullable().describe('How far away the list now gives this same part, in metres, rounded to two decimals. Null where it gives it nowhere.'),
  replacedRef: z.string().nullable().describe('The reference the source now lists this same part under, where it renumbered it (#2182). Null where the reference is the same or nothing replaced it.'),
  curatedFields: z.array(z.string()).optional(),
}).describe('A part whose line the list withdrew, waiting on its own verdict.');
export type WithdrawnPoint = z.infer<typeof WithdrawnPoint>;

export const AnsweredPoint = z.strictObject({
  id: z.number().int().describe('The part.'),
  placeId: z.number().int().describe('The part, which a correction is written on.'),
  recordId: z.number().int().describe("The part's record in the whole: a take-back is the record's (ADR-0216)."),
  name: z.string().nullable(),
  externalRef: z.string().nullable(),
  missingSince: timestamp.nullable().describe('Null where a later run found the line again and cleared the flag.'),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  sourceMembership: SourceMembership,
  gone: z.boolean().describe('Whether a curator said the part is gone from the world.'),
  decidedAt: timestamp.nullable(),
  note: z.string().nullable(),
  decidedBy: z.string().nullable().describe(
    "Who last decided, read from the curation log under the log's own scope. Null where the act belongs to a region"
    + ' this reader does not cover, or predates the log.',
  ),
  visited: z.boolean(),
  curatedFields: z.array(z.string()).optional(),
}).describe("A part's withdrawn line a curator has answered, which no reader sees as a result (#544).");
export type AnsweredPoint = z.infer<typeof AnsweredPoint>;

export const RefusedPoint = z.strictObject({
  id: z.number().int().describe("The part's record in the whole, which the take-back names."),
  placeId: z.number().int().describe('The part, which a correction is written on.'),
  name: z.string().nullable(),
  externalRef: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  curatedFields: z.array(z.string()).optional(),
  refusedAt: timestamp.nullable(),
  refusedBy: z.string().nullable(),
  note: z.string().nullable(),
  missingSince: timestamp.nullable().describe('Set where the list has stopped giving the line since it was turned down.'),
  visited: z.boolean(),
  membershipId: z.number().int().nullable()
    .describe('The membership the part is asked through (#1290); its take-back answers through it.'),
}).describe('A part a curator turned down (#859), by its list line.');
export type RefusedPoint = z.infer<typeof RefusedPoint>;

export const RefusedWork = z.strictObject({
  id: z.number().int().describe('The treasure id, which the take-back takes.'),
  name: z.string().nullable(),
  artists: z.array(z.string()),
  attributedArtists: AttributedArtists,
  artistsCurated: z.boolean(),
  made: MadeDate.nullable(),
  externalId: z.string().optional(),
  wikipediaUrl: WorkArticle.optional(),
  curatedFields: z.array(z.string()).nullable().optional(),
  refusedAt: timestamp.nullable(),
  refusedBy: z.string().nullable(),
  note: z.string().nullable(),
  missingSince: timestamp.nullable(),
  membershipId: z.number().int().nullable()
    .describe('The membership the link is asked through — the first offered one whose run placed it (#1290); its take-back answers through it.'),
}).describe('A work link a curator turned down (#859).');
export type RefusedWork = z.infer<typeof RefusedWork>;

const ViewFieldWord = z.enum(VIEW_FIELDS);

export const SourceView = z.strictObject({
  membership_id: z.number().int(),
  kind_id: z.number().int(),
  kind_name: z.string(),
  kind_type: z.string().nullable().describe('The type within its kind the source\'s membership carries (#2217); null where it has none.'),
  source_name: z.string(),
  external_id: z.string().describe(
    "The id the source knows the place by: a Wikidata item, a World Heritage id, or a component's reference in the"
    + ' list ("1209-002") (#2158).',
  ),
  component: z.boolean().describe("Whether this is a serial site's view of the place as one of its components, read off the component's record (ADR-0156)."),
  source_page: z.string().nullable().describe(
    "The page the source's record lives on: the property's page on the World Heritage list for a component — the"
    + ' fallback where the component\'s reference gives no table of parts (#2183) — else the place\'s own World Heritage'
    + ' page or website (#2158).',
  ),
  value: z.string().nullable().describe('The name, subtitle or Wikipedia article as the source reports it; null for a picture or a point.'),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  shown: z.boolean().describe('Whether this is the value readers see now.'),
}).describe("One source's view of one field of a place (#1246).");

export const SourceViewField = z.strictObject({
  field: ViewFieldWord,
  views: z.array(SourceView),
  metres: z.number().int().nullable().describe('For the point: how far apart the farthest two views stand (#2158).'),
}).describe('A field two data sources contradict, with every standing view of it.');
export type SourceViewField = z.infer<typeof SourceViewField>;

export const QuietField = z.strictObject({
  field: ViewFieldWord,
  why: z.enum(['agree', 'one_source', 'answered']).describe(
    'Why the field is not asked: the sources agree, only one reports it, or a curator already chose.',
  ),
  metres: z.number().int().nullable().describe('For the point: how far apart the farthest two views stand.'),
});
export type QuietField = z.infer<typeof QuietField>;

export const ComponentItemProposal = z.strictObject({
  recordId: z.number().int().describe("The component's record, a part's in its site or the site's of its own line: with the item, what an answer names."),
  placeId: z.number().int().describe('The component as a place: the part, or the site for its own line.'),
  pointName: z.string().nullable().describe('What the component is called: its place\'s name.'),
  pointRef: z.string().nullable().describe("The component's reference in the source's list, which no item records."),
  latitude: z.number().nullable().describe("The component's coordinate, its place's."),
  longitude: z.number().nullable(),
  item: z.string().describe('The candidate, a Wikidata item id; with the record, what an answer names.'),
  label: z.string().describe("The item's English label, or its multilingual one; the label most like the component's name only where it has neither."),
  distanceM: z.number().int().describe('Metres from the component to the nearest coordinate the item states; -1 where it states none.'),
  similarity: z.number().describe('How alike the names are, 0 to 1.'),
  exact: z.boolean().describe('The same name, folded, at the same spot: what a batch accept takes, save the ones `openCandidates` leaves to the card (taken back, warned about, or competing with another).'),
  takenBack: z.boolean().describe('A curator confirmed it and took it back (#1336): open again, and no batch confirms it — only a click on it does.'),
  basis: z.enum(CHECK_VALUES.experience_component_item_proposals.basis)
    .describe('The rule that found it: the item says it is part of the site, lies near the component and is of its kind, carries the component\'s number under another inscription, or lies near the component, is of its kind and its label holds a place name of the component\'s; or, for own_number, the component held it by its own World Heritage number until the catalogue refused it (ADR-0301), which a curator took back.'),
  itemLatitude: z.number().nullable().describe('Where the item stands, nearest the component; null on a proposal that kept none.'),
  itemLongitude: z.number().nullable(),
  registerCode: z.string().nullable().describe('The item\'s national register code, the register named first ("LMI CJ-I-s-A-07208"); null where it carries none the finder reads (#1340).'),
  registerDisagrees: z.boolean().describe('Whether the code\'s group differs from the one most of the site\'s coded candidates carry: an architecture entry offered for a Roman fort.'),
  holds: PartsAnItemHolds.describe('The other parts of the site the candidate holds (#1944): it may name more than this component, which the card warns about, and no batch confirms it.'),
  otherSites: z.array(z.strictObject({
    item: z.string().describe("The whole's Wikidata item, which is another catalogue site's item."),
    name: z.string().describe("That site's name."),
  })).describe('The other World Heritage sites Wikidata says the candidate is part of (#1944), by its own P361 or a World Heritage designation\'s: a contradiction the card warns about and no batch confirms. Empty where it names none.'),
  referenceCarriers: z.array(z.strictObject({
    item: z.string().describe('Another Wikidata item that carries the component\'s own World Heritage reference.'),
    label: z.string().describe('Its label, or its id where the subset holds none.'),
  })).describe('The other items Wikidata gives the component\'s own reference to (#1944): another claim on the component, which the card warns about and no batch confirms. Empty where no other item carries it, or no pass has read them yet.'),
  proposedAt: timestamp,
}).describe('A candidate Wikidata item for a World Heritage component whose reference no item records (#1272).');
export type ComponentItemProposal = z.infer<typeof ComponentItemProposal>;

export const ApproximatePointHint = z.strictObject({
  source: z.enum(['osm-ref', 'party', 'item', 'candidate', 'osm-name']).describe(
    "Where the hint comes from: an OpenStreetMap object carrying the component's World Heritage reference, the row"
    + " of the State Party's own table of the site's components matched to it, the component's own Wikidata item,"
    + ' an item the component-item finder proposes for it, or an OpenStreetMap object within 2 km named like it.',
  ),
  ref: z.string().describe(
    "The Wikidata item (Q-number), the OpenStreetMap object (N, W or R and its id), or the table row's own page.",
  ),
  label: z.string().nullable().describe("The hint's name, where it has one."),
  latitude: z.number(),
  longitude: z.number(),
  metres: z.number().int().describe("How far from the component's coordinate the hint stands."),
}).describe('One place a component the list placed only roughly may really stand (#1853).');
export type ApproximatePointHint = z.infer<typeof ApproximatePointHint>;

export const ApproximatePoint = z.strictObject({
  recordId: z.number().int().describe("The component's record, a part's in its site or the site's of its own line: what a namesakes question and Jev's judgements name."),
  placeId: z.number().int().describe("The component as a place, whose coordinate a curator's answer corrects."),
  name: z.string().nullable().describe("The place's name."),
  ref: z.string().nullable().describe("The component's reference in the list."),
  latitude: z.number().describe("The place's coordinate, the list's rough one."),
  longitude: z.number(),
  reason: z.enum(CHECK_VALUES.source_records.reported_location_rough).describe('Why the coordinate is rough: given to the whole minute, or shared with another component of the property.'),
  hints: z.array(ApproximatePointHint).describe("Where it may really stand, the component's own reference first."),
  namesAsked: z.boolean().describe("Whether a curator has asked the full OpenStreetMap for its namesakes with its place's name and coordinate as they are (#2243)."),
}).describe('A component the World Heritage list placed only roughly, which nobody has placed since (#1853).');
export type ApproximatePoint = z.infer<typeof ApproximatePoint>;

const Verdict = z.enum(['admitted', 'refused']);

export const PinQuestion = z.strictObject({
  answer: Verdict.describe("The curator's answer, which the membership holds: put back or kept out."),
  answeredVerdict: Verdict.nullable().describe('What the run said when the curator answered.'),
  answeredWhy: AdmissionWhy.nullable().describe("Why that run refused it; null for an admission, or a pin answered before the codes (#2650)."),
  askedVerdict: Verdict.describe('What a run says now.'),
  askedWhy: AdmissionWhy.nullable().describe('Why it refuses it now; null for an admission.'),
  askedAt: timestamp.describe('When a run first asked this question.'),
  restated: z.boolean().describe('The run says what the curator answered over, the same verdict for the same reason (`sameQuestion`): asked again on request after a rule changed (#1370), not because the rule moved.'),
  answeredAt: timestamp.nullable().describe("When the curator gave the answer the pin stands on."),
  note: z.string().nullable().describe("The note given with it: the curator's own words."),
  systemNote: z.string().nullable().describe(
    'What the system recorded about how the answer came about, where a script answered on the curator\'s behalf'
    + ' (the unread batch answer\'s pins, read as a list, ADR-0096): shown as the system\'s, never quoted as the curator\'s (#2195).',
  ),
}).describe("A curator's admission pin a run no longer agrees with (#1367).");
export type PinQuestion = z.infer<typeof PinQuestion>;

export const VisitQuestion = z.strictObject({
  witnesses: z.array(z.enum(WITNESSES))
    .describe('The visit witnesses that vouched for the place when it was asked (ADR-0128): fewer than two.'),
  reading: z.enum(CHECK_VALUES.experience_visit_questions.reading)
    .describe("Jev's reading of what a visitor finds there: little or nothing visible, not a place, or an object kept elsewhere."),
  confidence: z.number().describe("How sure Jev was of that reading, 0 to 1; a question is raised at 0.7 or more."),
  askedAt: timestamp.describe('When the run asked.'),
}).describe('An offered place few witnesses vouch for and Jev reads as nothing to see (#1770): the suggested answer is to refuse it from the kind.');
export type VisitQuestion = z.infer<typeof VisitQuestion>;

export const HeldPeriod = z.strictObject({
  recordId: z.number().int().describe('The membership whose source reported the list, answered by id.'),
  ofMembership: z.boolean().describe('The membership\'s own standing in its kind (a museum\'s closing), or the place\'s.'),
  says: z.enum(PERIOD_SAYS).describe('What the periods say: that the place stood, was used, or stood at another site before (`sited`, #2893).'),
  source: z.string().describe('The source that reported the list.'),
  askedAt: timestamp.describe('When the run held it back; sent back as `expected.askedAt` with the answer.'),
  today: PastSite.nullable().describe('On past positions: where the place stands today, beside the sites proposed; null on any other list.'),
  current: z.array(Period).describe('What the place holds of it now, in time order: what readers see.'),
  proposed: z.array(Period).describe('What the source says, in time order.'),
  placeStood: z.array(Period).describe(
    "On a membership's own list: the place's own standing, in time order, which a membership's later start is told against"
    + ' (the Valentin submarine pens, built from 1943, a memorial since 2015; #3133). Empty on the place\'s lists.',
  ),
}).describe("A list of a place's periods a run held back for a curator (#2649, ADR-0217 decision 3).");
export type HeldPeriod = z.infer<typeof HeldPeriod>;

export const HeldPeriodAnswered = z.strictObject({
  experienceId: z.number().int(),
  gone: z.boolean().describe('Whether the place is gone once the answer is written.'),
  ruinWritten: z.boolean().nullable().describe(
    "Whether the ruin a gap's \"its ruin stood\" asks for was written: false where the place's own dates do not take it, and the answer stands; null where none was asked.",
  ),
}).describe('A held list answered.');
export type HeldPeriodAnswered = z.infer<typeof HeldPeriodAnswered>;

/** A day as OpenStreetMap's `opening_hours` states it: a year, and its month and day where given. */
const StatedDay = z.strictObject({
  year: z.number().int(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
});

export const TimeProposal = z.strictObject({
  proposalId: z.number().int().describe('Answered by id.'),
  what: z.enum(['closure', 'season']),
  from: StatedDay.nullable().describe('A closure\'s first day, where stated: Turku Cathedral, 9 February 2026.'),
  until: StatedDay.nullable().describe(
    'A closure\'s last day, where stated: Turku Cathedral, 2 December 2028. Null on the Pergamon Museum\'s "off",'
    + ' which a curator completes.',
  ),
  fromMonth: z.number().int().nullable().describe('A season\'s first open month: May on Verla.'),
  untilMonth: z.number().int().nullable().describe('A season\'s last open month: September on Verla.'),
  osmRef: z.string().describe('The OpenStreetMap object it was read from, `way/313659704`, which the card links to.'),
  openingHours: z.string().describe('The object\'s `opening_hours` as it stands.'),
  osmName: z.string().nullable(),
  osmDescription: z.string().nullable().describe('The object\'s description, or the comment in its opening hours.'),
  layerAsOf: timestamp.describe('The day the layer it was read from is current to: the card\'s "OpenStreetMap, as of".'),
  proposedAt: timestamp,
}).describe(
  "A closure or a season OpenStreetMap's opening hours propose for a place (#2649, ADR-0217 decision 13): nothing is"
  + ' shown until a curator confirms it.',
);
export type TimeProposal = z.infer<typeof TimeProposal>;

export const TimeProposalAnswered = z.strictObject({
  experienceId: z.number().int(),
  proposalId: z.number().int(),
}).describe('A proposal answered.');
export type TimeProposalAnswered = z.infer<typeof TimeProposalAnswered>;

export const PartOf = z.strictObject({
  id: z.number().int().describe('The whole, which a card opens for curation by it (#2293).'),
  name: z.string(),
  unesco_id: z.string().nullable().describe("The World Heritage id the site's run knows the property by."),
  unesco_url: z.string().nullable().describe("The property's page on the World Heritage list."),
  component_ref: z.string().nullable().describe('The reference the list gives the component ("1209-002").'),
}).describe('The serial World Heritage site a place is a component of (#2158), the whole the near-places card names too (#1250).');
export type PartOf = z.infer<typeof PartOf>;

const HeritageDay = z.strictObject({
  year: z.number().int(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  statement: z.string().nullable().describe('The Wikidata statement that dates it, whose id begins with its item: Q2021552$….'),
});
const HeritagePeriod = z.strictObject({
  from: HeritageDay.nullable(),
  ended: z.boolean(),
  until: HeritageDay.nullable().describe('Null on an ended period whose end is not known.'),
});

export const HeritageFacts = z.strictObject({
  criteria: z.array(z.string()).nullable().describe('The criteria the site was inscribed under, in the List\'s order: ["(ii)", "(iii)", "(iv)"].'),
  area_ha: z.number().nullable().describe('The inscribed property\'s area in hectares, the core zone only; null where not given.'),
  listings: z.array(HeritagePeriod.extend({ ending: z.enum(LISTING_ENDINGS).nullable() })),
  stays: z.array(HeritagePeriod).describe('The stays on the List of World Heritage in Danger.'),
}).describe('What the List says of a World Heritage Site, as its run wrote it (#2648).');
export type HeritageFacts = z.infer<typeof HeritageFacts>;

const queueItem = z.strictObject({
  id: z.number().int(),
  external_id: z.string(),
  name: z.string(),
  kind_id: z.number().int(),
  kind_name: z.string(),
  kind_type: z.string().nullable().describe(
    'The type within its kind the membership this card is about carries (#2217): `arch`, `minaret`, `holy site`; null'
    + ' where it carries none. Named in the vocabulary of the kind by the web (`typeLabelFor`).',
  ),
  missing_since: timestamp.nullable(),
  source_membership: SourceMembership,
  gone: z.boolean().describe('Whether the place is gone: it has standing periods and none is open (ADR-0217 decision 5).'),
  kind: z.enum(QUEUE_ITEM_KINDS),
  membership_id: z.number().int().nullable().optional().describe(
    'The membership this card asks about (#1264): an arrival, a held proposal or a refusal is one kind\'s, and an answer'
    + ' sends it back as `membershipId`. Unread contents are asked per membership whose run placed them (#1290), one card'
    + ' each, which their answer is written under. Absent on a card about the place as a whole.',
  ),
  image_url: z.string().nullable().optional(),
  image_credit: ImageCredit.nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  pin_from: z.enum(['outline', 'line']).nullable().optional().describe("Where `latitude` and `longitude` come from when the place holds no coordinate of its own: the pin of its outline or its line, OpenStreetMap's (ADR-0235) unless `pin_commons` names a file; null where they are its coordinate."),
  pin_commons: CommonsCredit.optional().describe('The Commons file the outline that pin stands on is from, where it is one.'),
  website_url: z.string().nullable().optional(),
  unesco_url: z.string().nullable().optional().describe("UNESCO's page about a World Heritage site, apart from the site's own website (#1538)."),
  wikipedia_url: z.string().nullable().optional(),
  article_name: z.string().nullable().optional().describe('The title of its English Wikipedia article, offered as one more name where the card asks about the name (#3476).'),
  object_description: z.string().nullable().optional().describe("What the object is, in a line: its subtitle (Wikidata's line) where it has one, else its description (UNESCO's paragraph, a curator's text) (#1780)."),
  object_description_source: DescriptionSource.optional(),
  object_description_adapted: z.boolean().optional(),
  object_description_wikidata: z.boolean().optional().describe("Whether that line is Wikidata's description of the item, as a run wrote it, rather than a line a curator wrote; the card labels it as Wikidata's (#2187)."),
  region_names: z.array(z.string()).nullable().optional().describe("The regions the object counts in: in the world views readers may see for a curator who is not an admin, in every world view for an admin (#2830)."),
  top_region_names: z.array(z.string()).nullable().optional().describe(
    "The broadest of those regions, a world view's roots and their children, roots first: what the card shows of a list"
    + ' that runs to dozens before it is unfolded (#2195).',
  ),
  part_of: PartOf.nullable().optional(),
  seen_in: z.array(z.string()).optional().describe(
    'On an arrival, a kind its source stopped listing, or a kept-out refusal: the kinds readers already see the place in,'
    + ' through another membership (#1264). Empty where the membership asked about is the whole place. An open refusal'
    + ' carries none, since it is asked only where no other kind offers the place (#1838).',
  ),
  list_kept_outside: z.boolean().optional().describe(
    'On a kind its source stopped listing (#1264): whether that kind\'s list is kept outside the catalogue (World Heritage),'
    + ' so a former ends its listing and the place moves to the section of what is no longer listed, rather than being'
    + ' taken out of the kind. Absent on every other card.',
  ),
  listing_end_offer: z.strictObject({
    wikidata: z.strictObject({
      year: z.number().int(),
      month: z.number().int().nullable(),
      day: z.number().int().nullable(),
      item: z.string().describe('The Wikidata item whose World Heritage designation states the end: Q2021552.'),
      label: z.string().nullable().describe('The item\'s label, the name of the page the card links; null where the subset holds none.'),
    }).nullable().describe('The day Wikidata states the designation ended, or null where it states none.'),
  }).optional().describe(
    'On a missing card whose former would end a World Heritage listing (#2648): the day the card offers as the end of'
    + ' the listing. Absent where the place holds no listed World Heritage membership.',
  ),
  heritage: HeritageFacts.optional().describe('On a World Heritage arrival: what the List says of the site, each fact with where it came from.'),
  admission_whys: z.array(z.strictObject({ kindId: z.number().int(), why: AdmissionWhy })).nullable().optional()
    .describe(
      "Each kind's question about a row a door alone admitted, its code and figures (ADR-0058, #2650): one per kind"
      + ' whose source still lists it; null where none asks.',
    ),
  in_danger: z.boolean().optional(),
  danger_since: z.number().int().nullable().optional().describe('The year the site was listed in danger.'),
  admission_why: AdmissionWhy.nullable().optional().describe(
    "Why this kind turned the row down: the rule's code and the figures it read, or a curator's code (#2650).",
  ),
  answer_reason_code: z.enum(CURATION_REASON_CODES).nullable().optional().describe(
    'The reason the curator gave on keeping it out, the curation log\'s (#863). Kept-out items only.',
  ),
  answered_at: timestamp.nullable().optional().describe('When a curator answered, read from the curation log. Kept-out items only.'),
  answer_note: z.string().nullable().optional().describe("The curator's own words with the answer. Kept-out items only."),
  answer_system_note: z.string().nullable().optional().describe(
    "What the system recorded about how the answer came about, where a script answered on the curator's behalf (#2195). Kept-out items only.",
  ),
  proposed: z.array(ProposedField).nullable().describe(
    'The fields a run proposed. Null on every kind that carries no proposal, never absent.',
  ),
  run_completed_at: timestamp.nullable().optional().describe('When the run whose proposal this is finished. Conflicts and held proposals.'),
  first_asked_run_id: z.number().int().nullable().optional().describe(
    'The run that first proposed the newest of the values this card asks about (ADR-0174). Conflicts and held proposals.',
  ),
  first_asked_at: timestamp.nullable().optional().describe(
    'When that run finished: the date the question carries. On an arrival, when the run that first brought the membership finished.',
  ),
  proposed_parts: z.array(HeldPart).nullable().optional()
    .describe("The held fields of the object's parts. `held` items only, beside `proposed`, which is the object's own."),
  counted_works: z.array(CountedWork).nullable().optional()
    .describe("The famous works the kind's rule weighed, most widely known first, capped at twelve."),
  counted_works_total: z.number().int().nullable().optional().describe('How many works the object holds.'),
  sync_log_id: z.number().int().nullable().optional().describe(
    'The run this card is about. For an `arrival` it is the run that first saw the row and not a pointer to anything'
    + ' held, and null for a row with no first run recorded.',
  ),
  pending_locations: z.number().int().optional(),
  pending_treasures_on_show: z.number().int().optional()
    .describe('How many of the unread works readers already see in another museum.'),
  pending_treasures: z.number().int().optional(),
  pending_points: z.array(PendingPoint).optional(),
  pending_works: z.array(PendingWork).optional(),
  curation_state: z.string().optional().describe('Whether anyone has passed the row. `arrival` items only.'),
  offered_locations: z.number().int().optional().describe('How many parts a reader is shown of the object, whose lines the list still gives.'),
  parts_total: z.number().int().optional().describe(
    'How many components the object is the whole of (ADR-0100, the parts the World Heritage list numbers): a serial'
    + " site's, whose table on the World Heritage list the card links (#2183); a place that is no whole counts none.",
  ),
  withdrawn_points: z.array(WithdrawnPoint).nullable().optional(),
  answered_points: z.array(AnsweredPoint).nullable().optional(),
  answered_points_total: z.number().int().optional(),
  refused_points: z.array(RefusedPoint).nullable().optional(),
  refused_points_total: z.number().int().optional(),
  refused_works: z.array(RefusedWork).nullable().optional(),
  refused_works_total: z.number().int().optional(),
  takeable: z.boolean().optional().describe('Whether the take-back would be accepted at all. `contents-refused` items only.'),
  object_admission: z.string().nullable().optional(),
  object_curation_state: z.string().nullable().optional(),
  source_views: z.array(SourceViewField).nullable().optional()
    .describe('The fields two data sources describe differently, each with every view of it. `sources` items only.'),
  quiet_fields: z.array(QuietField).optional().describe('The fields the `sources` card is not asking about, and why.'),
  component_items: z.array(ComponentItemProposal).nullable().optional().describe(
    "The candidate items of the site's components, the points in the source's order and the better candidate first"
    + ' (#1272). `component-items` items only.',
  ),
  site_points: z.array(SitePoint).nullable().optional().describe(
    'Every place the site is made of, in the source\'s order, each with its own picture where it has one: what the'
    + ' card\'s map draws around the candidates (#1342), and around a point the list placed only roughly (#1853).'
    + ' `component-items`, `approximate-points` and `approximate-unhinted` items only.',
  ),
  approximate_points: z.array(ApproximatePoint).nullable().optional().describe(
    'The components the World Heritage list placed only roughly, each with where it may really stand (#1853).'
    + ' `approximate-points` and `approximate-unhinted` items only.',
  ),
  find_proposals: z.number().int().nullable().optional().describe(
    'How many finds a run proposed for this site from their own points that no curator has answered (#2304).'
    + ' `find-sites` items only; the questions are the place dialog\'s, read by `GET /:id/find-links`.',
  ),
  successor_proposals: z.array(SuccessorProposal).nullable().optional().describe(
    'What Wikidata says stands where this place stood, unanswered (#3022). `successors` items only.',
  ),
  merge_group: MergeGroup.nullable().optional().describe(
    'What this card asks about near places: the group of near places it is the lowest id of (#2829), and the pairs one item'
    + ' proposes that it is the kind\'s place of (#2126). `merge-proposals` items only.',
  ),
  pin_question: PinQuestion.nullable().optional().describe('`pin-question` items only (#1367).'),
  visit_question: VisitQuestion.nullable().optional().describe('`visit-question` items only (#1770).'),
  held_period: HeldPeriod.nullable().optional().describe('`held-periods` items only (#2649): one card per held list.'),
  time_proposal: TimeProposal.nullable().optional().describe('`time-proposals` items only (#2649): one card per proposal.'),
  hand_placement: HandPlacement.nullable().optional().describe('`hand-placements` items only (#2652): one card per placement asked about.'),
  series_question: SeriesQuestion.nullable().optional().describe('`series-questions` items only (#2126): one card per place asked.'),
  border_ask: BorderAsk.nullable().optional().describe('`border-asks` items only (#2999): one card per place asked which side of a border it is on.'),
  crowding: CardCrowding.nullable().optional().describe(
    'How crowded the city of the membership this card asks about is (#2282), so the card offers the window over'
    + ' its type and says whether it is shadowed without reading the window. Null for a kind with no display rule,'
    + ' a type its kind exempts, a place holding a work a reader is shown, a place with no point, or a card about no membership.',
  ),
}).describe('An object waiting on a curator, or one a curator can take a verdict back from.');
/**
 * The item's schema under a name: the answer holds a list of it for each kind of question, and
 * written out for each it is longer than the compiler will write a type.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point: a type alias is written out in full
export interface ReviewQueueItemSchema extends QueueItemShape {}
type QueueItemShape = typeof queueItem;
export const ReviewQueueItem: ReviewQueueItemSchema = queueItem;
export type ReviewQueueItem = z.infer<typeof ReviewQueueItem>;

export const QueueOrderEntry = z.strictObject({
  kind: QueueKind,
  id: z.number().int(),
  askedAt: timestamp.nullable().describe('When the run that raised this question completed. Null for one still in flight.'),
  runId: z.number().int().nullable(),
  subs: z.array(WaitingSub).describe('The gated sub-kinds a `waiting` row groups. An arrival is always alone.'),
}).describe('One open question, in the order the page draws them (ADR-0051).');
export type QueueOrderEntry = z.infer<typeof QueueOrderEntry>;

const paged = z.strictObject({ offset: z.number().int(), hasMore: z.boolean() });

export const ReviewRegionSearchResult = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  path: z.string().describe('Root first: `Europe > Germany > Berlin`.'),
  worldViewId: z.number().int(),
  worldView: z.string().describe('The world view the region is in: two regions may be called Berlin.'),
}).describe('A region a curator may narrow the review feed to, found by name (#1920).');
export type ReviewRegionSearchResult = z.infer<typeof ReviewRegionSearchResult>;
export const ReviewRegionSearchResults = z.array(ReviewRegionSearchResult)
  .describe('The best matches across every public world view, best first, at most ten.');
export type ReviewRegionSearchResults = z.infer<typeof ReviewRegionSearchResults>;

export const QueueFacets = z.strictObject({
  kind: z.array(z.strictObject({ kind: z.enum([...QUEUE_KINDS, ...WAITING_SUBS]), count: z.number().int() })),
  source: z.array(z.strictObject({ id: z.number().int(), name: z.string(), count: z.number().int() })),
  region: z.array(z.strictObject({
    id: z.number().int().nullable().describe('Null is the unplaced bucket: keys with no region row at all.'),
    name: z.string(),
    worldView: z.string().nullable().describe(
      'The world view this root is a root of, null on the unplaced row. A name does not identify a root on its own:'
      + ' two of them are called Europe.',
    ),
    count: z.number().int(),
  })),
  picked: z.strictObject({
    id: z.number().int(),
    name: z.string(),
    path: z.string().describe('Root first: `Europe > Germany > Berlin`.'),
    worldView: z.string(),
  }).nullable().describe(
    'The region `?region=` names, whatever its depth, so the chip can say it when it is none of the roots above'
    + ' (#1920); null when no region is picked or the unplaced bucket is.',
  ),
  run: z.array(z.strictObject({
    id: z.number().int(),
    sourceId: z.number().int(),
    completedAt: timestamp.nullable().describe('Null for a run still in flight.'),
    count: z.number().int(),
    setAside: z.boolean().describe('Whether this curator has already hidden the batch.'),
  })).describe(
    'The runs with open questions, counted before the set-aside exclusion, because a hidden batch is exactly the'
    + ' one the chip has to name, or there is no way back to it. The search still narrows this list.',
  ),
  setAside: z.strictObject({ batches: z.number().int() })
    .describe('How many runs this curator has set aside, which is the unit the chip names.'),
}).describe('What each chip would leave, counted over the union under every other filter the curator set.');
export type QueueFacets = z.infer<typeof QueueFacets>;

export const ReviewQueue = z.strictObject({
  missing: z.array(ReviewQueueItem),
  refused: z.array(ReviewQueueItem).describe('Rows a rule turned down and nobody has answered yet.'),
  keptOut: z.array(ReviewQueueItem).describe('Refusals a curator confirmed, carried because no other surface shows them.'),
  conflicts: z.array(ReviewQueueItem),
  sources: z.array(ReviewQueueItem).describe('Places two data sources describe differently (#1246).'),
  componentItems: z.array(ReviewQueueItem).describe('Serial sites whose components have candidate Wikidata items (#1272).'),
  mergeProposals: z.array(ReviewQueueItem).describe('Places with a near place of a similar name nobody has answered (#1249).'),
  pinQuestions: z.array(ReviewQueueItem).describe("Curators' admission pins a run no longer agrees with (#1367)."),
  visitQuestions: z.array(ReviewQueueItem).describe('Offered places few witnesses vouch for and Jev reads as nothing to see (#1770).'),
  heldPeriods: z.array(ReviewQueueItem).describe("Lists of a place's periods a run held back for a curator, on places readers see (#2649)."),
  timeProposals: z.array(ReviewQueueItem).describe("Closures and seasons OpenStreetMap's opening hours propose for places readers see (#2649)."),
  handPlacements: z.array(ReviewQueueItem).describe('Hand placements whose region an edit of a world view changed, asked where they go (#2652).'),
  seriesQuestions: z.array(ReviewQueueItem).describe('Places the series check asks about: one place, or a group of places (#2126).'),
  borderAsks: z.array(ReviewQueueItem).describe('Point places near another leaf of the base-layer world view, asked which side they are on (#2999).'),
  unplacedWorks: z.array(UnplacedWorkCard).describe('Famous works no place is known to show, each asked where it is shown (#1751). About no place, so they carry none of the facts of the cards beside them.'),
  approximatePoints: z.array(ReviewQueueItem).describe('Serial sites whose components the World Heritage list placed only roughly (#1853).'),
  approximateUnhinted: z.array(ReviewQueueItem).describe('Serial sites with a component the World Heritage list placed only roughly and nothing says where else it may stand (#1903): kept or placed by hand.'),
  successors: z.array(ReviewQueueItem).describe('Places Wikidata says another stands in the stead of, that no curator has answered (#3022).'),
  findSites: z.array(ReviewQueueItem).describe('Sites a run proposed finds for, from the finds\' own points, that no curator has answered (#2304).'),
  arrivals: z.array(ReviewQueueItem),
  held: z.array(ReviewQueueItem),
  contents: z.array(ReviewQueueItem).describe('One per place and membership holding unread rows it placed (#1290).'),
  withdrawn: z.array(ReviewQueueItem),
  answeredWithdrawals: z.array(ReviewQueueItem),
  refusedParts: z.array(ReviewQueueItem),
  limit: z.number().int(),
  order: z.array(QueueOrderEntry).describe('The page, in the one order across every kind. The arrays above are a lookup by id.'),
  total: z.number().int(),
  facets: QueueFacets,
  paging: z.strictObject({
    cursor: z.string().nullable(),
    nextCursor: z.string().nullable(),
    from: z.string().nullable().describe('The key a page opened mid-list began with (at a linked row, or from `from`), to read the list again from; null at its top.'),
    keptOut: paged,
    answeredWithdrawals: paged,
    refusedParts: paged,
  }).describe('The one cursor the open kinds share, beside the three offsets the answered lists page by.'),
}).describe("A page of the curator's review queue (ADR-0051).");
export type ReviewQueue = z.infer<typeof ReviewQueue>;

export const QueueMapQuestion = z.strictObject({
  kind: QueueKind,
  subs: z.array(WaitingSub).describe('The gated sub-kinds a `waiting` question groups, as on `QueueOrderEntry`.'),
}).describe('One open question about the place. Its key is `kind:placeId`, as the list names a row (ADR-0051).');
export type QueueMapQuestion = z.infer<typeof QueueMapQuestion>;

export const QueueMapPlace = z.strictObject({
  placeId: z.number().int().describe('The place every question here is about: the id in each question\'s key.'),
  lon: z.number().describe(
    'The place\'s point, to five decimals (about a metre); for a serial site, which has none, the centre of the'
    + ' frame of its places.',
  ),
  lat: z.number(),
  questions: z.array(QueueMapQuestion).min(1).describe('Its open questions, in the class order the list sorts by.'),
}).describe('A place with open questions under the filters, drawn as one marker.');
export type QueueMapPlace = z.infer<typeof QueueMapPlace>;

export const ReviewQueueMap = z.strictObject({
  places: z.array(QueueMapPlace).describe('Every place with an open question under the filters, unpaged, by id.'),
  unplaced: z.number().int().describe('Open questions under the filters whose place has no point to draw.'),
}).describe("The curator's open questions under the queue's filters, as points on a map (#2477).");
export type ReviewQueueMap = z.infer<typeof ReviewQueueMap>;

export const QueueMapName = z.strictObject({
  placeId: z.number().int(),
  name: z.string(),
}).describe('A place the map draws, by the name its card carries.');
export type QueueMapName = z.infer<typeof QueueMapName>;

export const ReviewQueueMapNames = z.strictObject({
  names: z.array(QueueMapName).describe(
    'The asked places this curator has an open question about under their scope, by id. A place outside it is left out, as one that does not exist is.',
  ),
}).describe("The names of the places a short list on the review queue's map shows (#2501).");
export type ReviewQueueMapNames = z.infer<typeof ReviewQueueMapNames>;

export const RunSetAside = z.strictObject({
  syncLogId: z.number().int(),
  setAside: z.boolean().describe('The state the caller asked for, whether or not a row changed.'),
}).describe("A run's batch set aside for this curator, or brought back (ADR-0051 decision 4).");
export type RunSetAside = z.infer<typeof RunSetAside>;

export const ReviewAnswerDid = z.strictObject({
  published: z.number().int().optional().describe('1 where this answer made the object visible to readers.'),
  locations: z.number().int().optional(),
  treasureLinks: z.number().int().optional(),
  treasures: z.number().int().optional(),
  fields: z.number().int().optional().describe(
    "Held or claimed fields this answer applied, released or refused, the parts' rows counted with the object's.",
  ),
  points: z.number().int().optional().describe('Points answered, for a withdrawn row.'),
  pointsRefused: z.number().int().optional().describe('Points on the same row that refused the answer, for a withdrawn row.'),
  items: z.number().int().optional().describe(
    'Candidate items confirmed or turned down, for a component-items row (#1272): a batch accept takes the exact ones, save the ones `openCandidates` leaves to the card (taken back, warned about, or competing with another).',
  ),
  pairs: z.number().int().optional().describe(
    'Pairs of near places answered, for a merge-proposals row (#1249): a batch accept makes the exact pairs one place, a reject keeps every open near pair two; a pair one Wikidata item proposed is left to the card.',
  ),
  visitQuestions: z.number().int().optional().describe(
    'Questions about a place with nothing to see answered, for a visit-question row (#1770): a reject keeps the place; an accept is refused, since a refusal is answered on the card.',
  ),
  seriesQuestions: z.number().int().optional().describe(
    'Places answered as one place, for a series-questions row (#2126); an accept is refused, since a group\'s parts are ticked on its card.',
  ),
}).describe('What one answer did, counted. The notice sums these per kind and answer.');
export type ReviewAnswerDid = z.infer<typeof ReviewAnswerDid>;

export const ReviewAnswerResult = z.strictObject({
  answer: ReviewAnswer,
  answered: z.array(z.strictObject({
    kind: QueueKind, id: z.number().int(), name: z.string(), answer: ReviewAnswer, did: ReviewAnswerDid,
  })),
  refused: z.array(z.strictObject({
    kind: QueueKind, id: z.number().int(), name: z.string(), error: z.string(),
  })).describe('The rows the server would not answer, each with its reason. The batch goes on without them.'),
  outOfScope: z.number().int().describe("Rows outside the curator's scope, counted rather than named."),
}).describe('The report of one batch answer (#852).');
export type ReviewAnswerResult = z.infer<typeof ReviewAnswerResult>;
