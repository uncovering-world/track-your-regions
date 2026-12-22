/**
 * What the curation client's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/curation.ts` calls, declared once.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants (the backend's or `@tyr/shared`'s), the schemas of the
 * other modules here, and the pure helpers beside `respond()` in
 * `backend/src/api/`. The generator imports every module here, so nothing a
 * schema imports may open a pool or read the environment on the way to being
 * rendered.
 */

import { VIEW_FIELDS } from '../../db/sourceViews.js';
import { CURATION_LOG_ACTIONS, CURATION_REASON_CODES } from '@tyr/shared/curationLog';
import { IDENTIFIER_SCHEMES, IDENTIFIER_VERDICTS, IDENTIFIER_WORDS } from '@tyr/shared/identifiers';
import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { CONTENT_KINDS } from '../../services/sync/types.js';
import { WEBSITE_OUTCOMES, WEBSITE_REASONS } from '../../services/websiteCheck/checkWebsite.js';
import { PICTURE_CLASSES } from '../../services/pictureClass/classifyPicture.js';
import { placementTogether } from '../placementTogether.js';
import { AdmissionWhy } from './admission.js';
import { PartsAnItemHolds } from './parts.js';
import { ImageCredit, LinkedPlace, MadeDate } from './experiences.js';
import { CLAIM_FIELDS } from '@tyr/shared/placeFields';

export const ContentKind = z.enum(CONTENT_KINDS)
  .describe("Which of an object's contents a part is: one of its points (`locations`) or one of its works (`treasures`).");
export type ContentKind = z.infer<typeof ContentKind>;

export const MembershipCurationState = z.enum(CHECK_VALUES.source_records.curation_state)
  .describe(
    'Where the object stands at the curation gate of its kind. `pending` is shown to nobody but a curator.'
    + ' `auto` and `verified` are shown to readers, `verified` because a person passed it.',
  );
export type MembershipCurationState = z.infer<typeof MembershipCurationState>;

/**
 * A world view whose regions are stale after a publication.
 *
 * Named rather than counted, because a curator cannot fix any of it: a
 * re-assignment is admin-only, and what a region- or source-scoped curator can
 * do is tell an admin which object and which world views. The reason each one
 * gave stays in the server's log. It is a database error string, the curator
 * can do nothing with it, and an admin reading the log has it in full.
 */
export const PlacementFailure = z.strictObject({
  id: z.number().int().nullable()
    .describe('The world view, or null where listing the world views is what failed, so none was attempted.'),
  name: z.string().nullable(),
}).describe('A world view whose regions the publication could not recompute.');
export type PlacementFailure = z.infer<typeof PlacementFailure>;

export const AppliedPart = z.strictObject({
  kind: ContentKind,
  name: z.string().describe('The part as the record names it, which is what the curator saw on the card.'),
  fields: z.array(z.string()).describe('The held fields written to the part now.'),
  claimedFieldsSkipped: z.array(z.string())
    .describe("Held fields left as the curator wrote them, because the part's own claims hold them."),
}).describe('One part publishing wrote to, such as a place renamed or a work re-attributed (ADR-0037).');
export type AppliedPart = z.infer<typeof AppliedPart>;

// Two reasons rather than one, because they ask the curator for different
// things: nothing at all, or a look at the siblings. `partRecord.ts` says when a
// part is ambiguous.
export const PartNotFound = z.strictObject({
  kind: ContentKind,
  name: z.string().describe('The part as the record names it.'),
  reason: z.enum(['withdrawn', 'ambiguous']).describe(
    '`withdrawn`: no offered row answers to the part any more. `ambiguous`: more than one does, and nothing tells them'
    + ' apart, such as a component listed once per country under one reference.',
  ),
}).describe('A part the held proposal names that publishing could not write to. Nothing readers see changed.');
export type PartNotFound = z.infer<typeof PartNotFound>;

const publication = z.strictObject({
  experienceId: z.number().int(),
  curationState: MembershipCurationState.describe("The object's own state after the call. A contents publish leaves it as it was."),
  appliedFields: z.array(z.string()).describe('Held fields written now.'),
  claimedFieldsSkipped: z.array(z.string())
    .describe('Held fields left as the curator wrote them, because the curator claims them.'),
  appliedParts: z.array(AppliedPart)
    .describe('The parts whose held fields were written now. Empty on a contents publish, which leaves the proposal where it was.'),
  // Reported rather than refused: there is nothing to apply and nothing readers
  // see, and a 409 would leave a card that no answer can clear.
  partsNotFound: z.array(PartNotFound).optional()
    .describe('Parts the proposal names that nothing could be written to. Present only when there is one.'),
  fromSyncLogId: z.number().int().nullable()
    .describe('The run whose held proposal was applied, or null when none was held.'),
  heldLeftOpen: z.number().int().describe(
    'Held rows this call left open, at both levels. Non-zero exactly when the card is still standing, because the'
    + ' pointer that keys it was kept. Zero on every call that names no selection.',
  ),
  locationsPublished: z.number().int().describe("Parts of a serial site shown to readers now."),
  treasureLinksPublished: z.number().int().describe("Links to the object's works shown to readers now."),
  treasuresPublished: z.number().int().describe('Works shown to readers now.'),
  // The flag and the list travel together or not at all. A flag without the
  // list is a dead end for the curator, and a list without the flag would make
  // every reader re-derive "did it fail" from an array's length.
  placementFailed: z.literal(true).optional()
    .describe('Set when the publication landed and re-placing the object into its regions did not.'),
  placementFailedWorldViews: z.array(PlacementFailure).min(1).optional()
    .describe('Where the regions are stale now. Present exactly when `placementFailed` is, and never empty.'),
});

export const PublishResult = publication.superRefine(placementTogether)
  .describe('What a publication did, so the page can say it before the refetch.');
export type PublishResult = z.infer<typeof PublishResult>;

export const AdmissionPin = z.strictObject({
  experienceId: z.number().int(),
  name: z.string(),
  membershipId: z.number().int(),
  kindName: z.string(),
  answer: z.enum(CHECK_VALUES.source_records.admission)
    .describe("The curator's answer the pin holds: put back (`admitted`) or kept out (`refused`)."),
  answeredWhy: AdmissionWhy.nullable().describe(
    "Why the rule refused it when the answer was given: the refusal a put-back overrode, or the one a kept-out answer"
    + " agreed with; null where the pin answered the run's admission (a curator's own refusal of an arrival), or was"
    + ' answered before the codes (#2650).',
  ),
  answeredAt: z.iso.datetime({ offset: true }).nullable().describe('When the answer was given.'),
  note: z.string().nullable().describe("The curator's own words with the answer."),
  systemNote: z.string().nullable().describe(
    "What the system recorded about how the answer came about, where a script answered on the curator's behalf (#2195).",
  ),
  curatorName: z.string().nullable().describe(
    'Who answered, as they chose to be named; null where they chose nothing or where the act lies outside the'
    + " caller's regions, as in the curation log.",
  ),
  added: z.boolean().describe(
    "Whether the answer is a curator's add to a kind no run offered the place in (#2035), listed here once a run"
    + ' came to list it: a put-back of nothing, since no rule turned it down.',
  ),
  questioned: z.boolean().describe('Whether a run no longer agrees with it, and the review queue asks about it (#1367).'),
  canHandBack: z.boolean().describe(
    "Whether the pin can be handed back to the next run; false for a curator's own refusal of an arrival, which a"
    + ' source publishing a list would never take back by itself, and whose way back is the put-back.',
  ),
}).describe("A curator's admission pin on one membership (#1369).");
export type AdmissionPin = z.infer<typeof AdmissionPin>;

export const AdmissionPins = z.strictObject({
  pins: z.array(AdmissionPin).describe('By kind, then by place.'),
  more: z.boolean().describe('Whether more pins stand in scope than the list carries.'),
}).describe("The admission pins in a curator's scope (#1369).");
export type AdmissionPins = z.infer<typeof AdmissionPins>;

export const AdmissionPinHandedBack = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int(),
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe('The verdict the row keeps until the next run of its source decides.'),
}).describe('An admission pin handed back (#1369): the next run decides.');
export type AdmissionPinHandedBack = z.infer<typeof AdmissionPinHandedBack>;

export const PinQuestionAnswered = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int(),
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe("The verdict now standing: the curator's, kept, or the rule's, written in its place."),
  pinned: z.boolean().describe('Whether the pin still stands: true after `keep`, false after `release`.'),
}).describe("A curator's answer to a run that asked again about their admission pin (#1367).");
export type PinQuestionAnswered = z.infer<typeof PinQuestionAnswered>;

export const VisitQuestionAnswered = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int(),
  answer: z.enum(CHECK_VALUES.experience_visit_questions.answer),
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe('The verdict now standing on the membership: refused by the curator, or admitted as before.'),
}).describe("A curator's answer to a run's question about an offered place with nothing to see (#1770).");
export type VisitQuestionAnswered = z.infer<typeof VisitQuestionAnswered>;

export const KeptOutOfKind = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int(),
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe('The verdict now standing on the membership: refused, by the curator.'),
}).describe("A curator's refusal of a published place from one of its kinds, from the place's own card (#2022).");
export type KeptOutOfKind = z.infer<typeof KeptOutOfKind>;

export const KindAddedToPlace = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int().describe('The membership the add wrote: admitted, published and pinned.'),
  kindId: z.number().int(),
}).describe("A place put into a kind no run offers it in, by a curator from its card (#2035).");
export type KindAddedToPlace = z.infer<typeof KindAddedToPlace>;

export const ArrivalAnsweredWithKind = z.strictObject({
  experienceId: z.number().int(),
  membershipId: z.number().int().describe('The membership the add wrote in the chosen kind: admitted, published and pinned.'),
  kindId: z.number().int(),
  kind: z.string().describe('The chosen kind, by name.'),
  arrivalMembershipId: z.number().int().describe('The arrival the answer was about.'),
  fromKind: z.string().describe('The kind that brought the place, by name.'),
  stays: z.boolean().describe('Whether the place also stays in the kind that brought it.'),
  arrivalPublished: z.boolean().describe('Whether the arrival was published in its own kind; false where it was kept out.'),
  arrivalWaits: z.string().nullable().describe('Why the arrival could not be published where it stays, the add standing; null otherwise.'),
}).describe('An arrival answered with the kind it belongs in instead (#2213).');
export type ArrivalAnsweredWithKind = z.infer<typeof ArrivalAnsweredWithKind>;

// Here rather than beside the review card it was made for: the place's kinds read it too, and `reviewQueue.ts` imports this module.
export const CardCrowding = z.strictObject({
  limit: z.number().int().describe('How many better-known places of a type shadow a place in this kind.'),
  radiusKm: z.number().describe('The radius they are counted within.'),
  around: z.number().int().describe(
    'How many places of the kind and type lie within the radius, the place itself included: what the window lists.'),
  shadowed: z.boolean().describe('Whether the display shadows it: in the tail now, or for a new arrival, once passed.'),
  outrankedBy: z.number().int().nullable().describe(
    'For a shadowed place, how many places of its type within the radius count above it, as the recount stored it'
    + ' (`membership_crowding`, ADR-0180); null for a place the display shows.'),
  measured: z.boolean().describe('Whether its fame is measured: a place that arrived after the last run has no score, and until a run measures it only the places a curator keeps on the list count above it (#2420).'),
  betterKnown: z.number().int().nullable().describe(
    'How many places of its type within the radius have a higher score than it, the rule\'s own count where that is zero; '
    + 'for a place not measured yet, how many a curator keeps on the list count above it.'),
  measuringRun: z.string().nullable().describe(
    'For a place not measured yet, the source of the run in progress whose end measures it; null where none runs, and for a measured place.'),
  measurable: z.boolean().describe(
    'Whether a run can measure it: its source knows it by a Wikidata item. A place a curator made by hand is never measured.'),
}).describe("How crowded a membership's city is (ADR-0172, ADR-0180): on a review card, and on a kind of a place's curation dialog.");
export type CardCrowding = z.infer<typeof CardCrowding>;

/** Where one kind of a place stands, as the place's card says it. */
export const PlaceKindState = z.enum(['offered', 'waiting', 'kept-out', 'refused']);

export const PlaceKindStanding = z.strictObject({
  membershipId: z.number().int(),
  kindId: z.number().int(),
  kindName: z.string(),
  type: z.string().nullable().describe("The type within the kind, as the membership holds it; null where it has none."),
  state: PlaceKindState.describe(
    'offered: readers find the place in this kind; waiting: an arrival a curator has not passed; kept-out: a'
    + " curator's refusal, pinned; refused: the kind's rule refuses it.",
  ),
  why: AdmissionWhy.nullable().describe(
    "Why a refused or kept-out membership is out: the rule's code and figures, or a curator's (`curator`,"
    + ' `nothing-to-see`, `no-longer-listed`); null where none is recorded yet.',
  ),
  answerReasonCode: z.enum(CURATION_REASON_CODES).nullable().describe(
    "The reason the curator gave on keeping it out (#863), the curation log's; null where none was given.",
  ),
  added: z.boolean().describe('Whether a curator put the place into this kind by hand, no run offering it there (#2035).'),
  answeredAt: z.iso.datetime({ offset: true }).nullable().describe('When a curator kept it out, or added it.'),
  note: z.string().nullable().describe("The curator's words on keeping it out, or on adding it."),
  curatorName: z.string().nullable().describe(
    'Who kept it out or added it, as they chose to be named; null where they chose nothing or the act lies outside'
    + ' the caller\'s regions, as in the curation log.',
  ),
  canAnswer: z.boolean().describe("Whether the caller's scope reaches this kind's source, so they may take it out or put it back."),
  crowding: CardCrowding.nullable().describe(
    "How crowded the place's city is in this kind (#2282), so the row offers the crowded city's window over its type."
    + ' Null for a kind with no display rule, a type its kind exempts, a place holding a work a reader is shown, or a'
    + ' place with no point.'),
}).describe('One kind of a place, with where it stands (#2022).');

export const AddableKind = z.strictObject({
  kindId: z.number().int(),
  kindName: z.string(),
}).describe('A kind the caller may put the place into (#2035).');

export const PlaceKindStandings = z.strictObject({
  kinds: z.array(PlaceKindStanding),
  addable: z.array(AddableKind).describe(
    'The kinds the place has no membership in, World Heritage Sites aside, whose source the caller\'s scope reaches.',
  ),
}).describe("Every kind a place belongs to, for the curator's card (#2022), and the kinds it may be added to.");
export type PlaceKindStandings = z.infer<typeof PlaceKindStandings>;

// The shared lists, held to the schema's CHECKs by `curationLogActions.test.ts`.
export const IdentifierScheme = z.enum(IDENTIFIER_SCHEMES);
export const IdentifierVerdict = z.enum(IDENTIFIER_VERDICTS);

/** One identifier a place carries, as the registry holds it and as a curator may have settled it (#1896). */
export const PlaceIdentifier = z.strictObject({
  scheme: IdentifierScheme,
  value: z.string(),
  identifies: z.boolean().describe('Whether a run finds this place by the value: it names this place and no other live one.'),
  claimsIdentity: z.boolean().describe('Whether some column, or the curator, says the value is this place; false where it only refers to it.'),
  basis: z.array(z.string()).describe('The columns that carry the value for this place: membership, site-items, component-item (the item of a list line on its record in World Heritage components, of a part or of the site itself, ADR-0156, ADR-0200), component, curator.'),
  verdict: IdentifierVerdict.nullable().describe("The curator's word standing on it, or null where the sources decide."),
  note: z.string().nullable(),
  others: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string(),
    identifies: z.boolean(),
  })).describe('The other live places the registry holds the value on.'),
});
export type PlaceIdentifier = z.infer<typeof PlaceIdentifier>;

export const PlaceIdentifiers = z.strictObject({
  experienceId: z.number().int(),
  identifiers: z.array(PlaceIdentifier),
}).describe("A place's external identifiers, for its curation dialog (#1896).");
export type PlaceIdentifiers = z.infer<typeof PlaceIdentifiers>;

export const IdentifierSettled = z.strictObject({
  experienceId: z.number().int(),
  scheme: IdentifierScheme,
  value: z.string(),
  verdict: z.enum(IDENTIFIER_WORDS),
  identifies: z.boolean().describe('Whether the value identifies this place now.'),
}).describe("A curator's word on one identifier, written (#1896).");
export type IdentifierSettled = z.infer<typeof IdentifierSettled>;

/**
 * Publish's own answer with the verdict in front: a curator who clicks "Put it
 * back" on an arrival gets the verdict and the publication that came with it,
 * in the shape the review page already says in one sentence.
 *
 * Never a held field. An override does not answer a proposal, which is
 * `/publish`'s question, so the fields that report one are pinned to their
 * empty values here rather than only described as empty.
 */
export const AdmissionResult = publication.omit({ partsNotFound: true }).extend({
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe('The verdict now standing: `admitted` after an override, `refused` after a confirm.'),
  published: z.boolean().describe(
    'Whether this override also made the object visible. True only where the object was unread and the verdict was'
    + ' `override`: putting a gated arrival back is what publishes it (ADR-0025), while overriding the refusal of a'
    + ' visible object says nothing about whether anyone has read it.',
  ),
  curationState: MembershipCurationState.describe("The object's own state after the call, unchanged when `published` is false."),
  appliedFields: z.array(z.string()).max(0).describe('Always empty: an override never applies a held field.'),
  claimedFieldsSkipped: z.array(z.string()).max(0).describe('Always empty, for the same reason.'),
  appliedParts: z.array(AppliedPart).max(0)
    .describe("Always empty: a held field of a part is a proposal too, and an override answers none."),
  fromSyncLogId: z.null().describe('Always null, for the same reason.'),
  heldLeftOpen: z.literal(0).describe(
    'Always zero: an override answers no held row, so it leaves none open either. A row holding a proposal keeps'
    + ' its pointer and its own card through an override.',
  ),
}).superRefine(placementTogether).describe('What answering a refusal did.');
export type AdmissionResult = z.infer<typeof AdmissionResult>;

// The pair every answer carries whose call may re-place the object, in
// `PublishResult`'s words. A partial of `publication` so each schema below takes
// the same two keys with the same descriptions, and `placementTogether` holds them.
export const placement = publication.pick({ placementFailed: true, placementFailedWorldViews: true });

const SourceMembership = z.enum(CHECK_VALUES.experiences.source_membership)
  .describe('Whether the source still lists it: `former` once it has delisted it.');
export const ExperienceStateResult = z.strictObject({
  experienceId: z.number().int(),
  sourceMembership: SourceMembership,
}).describe("An object's listing as a curator's verdict left it.");
export type ExperienceStateResult = z.infer<typeof ExperienceStateResult>;

export const ExperienceStandingResult = z.strictObject({
  experienceId: z.number().int(),
  gone: z.boolean().describe(
    'Whether it is gone: it has standing periods and none is open (ADR-0217 decision 5). A curator\'s gone closes'
    + ' them, and taking it back opens the last one again.',
  ),
}).describe("Whether a place stands, as a curator's answer left it.");
export type ExperienceStandingResult = z.infer<typeof ExperienceStandingResult>;

export const PartRecordStateResult = placement.extend({
  recordId: z.number().int(),
  experienceId: z.number().int().describe('The place whose card asked, which the answer was logged under.'),
  sourceMembership: z.enum(CHECK_VALUES.source_records.source_membership),
  gone: z.boolean().describe(
    "Whether the part is gone from the world: a curator said so, and its standing periods are closed.",
  ),
  offeredToReaders: z.boolean().describe('Whether a reader is shown the part now.'),
}).superRefine(placementTogether).describe("A part's line the list withdrew, as a curator's verdict on its record left it.");
export type PartRecordStateResult = z.infer<typeof PartRecordStateResult>;

export const PlaceCorrected = placement.extend({
  success: z.literal(true),
  placeId: z.number().int(),
  imageCredit: ImageCredit.nullable().optional().describe(
    "Who is named under the place's new picture (#1270). Present only where the picture changed. Null where the"
    + ' picture was taken off, where it is an /images/ path we host, and where Commons did not answer in time; a'
    + ' credit whose author is null is Commons answering with a licence and nobody named.',
  ),
}).superRefine(placementTogether).describe(
  "What a curator's correction to a place's name, position, picture or description did.",
);
export type PlaceCorrected = z.infer<typeof PlaceCorrected>;

export const WorkEditResult = z.strictObject({
  success: z.literal(true),
  treasureId: z.number().int(),
  claimed: z.array(z.enum(CLAIM_FIELDS.treasures))
    .describe('The columns this edit took ownership of, which a later run no longer touches.'),
  imageCredit: ImageCredit.nullable().optional().describe(
    'Who is named under the new picture. Present only where the picture changed, and null where Commons named nobody'
    + ' in time.',
  ),
}).describe("What a curator's correction to a work did.");
export type WorkEditResult = z.infer<typeof WorkEditResult>;

export const FindSiteLink = z.strictObject({
  treasure_id: z.number().int(),
  name: z.string(),
  treasure_type: z.string(),
  made: MadeDate.nullable(),
  state: z.enum(['proposed', 'confirmed'])
    .describe('Proposed by a run and not answered yet, or confirmed by a curator; a refused pair is not listed.'),
  origin: z.enum(['coordinate', 'curator']).describe("Proposed from the find's own coordinate, or made by a curator."),
  distance_m: z.number().int().nullable().describe("How far the find's coordinate lies from the site's point, where a run proposed it."),
  shown_at: z.array(LinkedPlace).describe('The museums a reader may be sent to that show the find.'),
  image_url: z.string().nullable().describe("The find's own picture, which the question shows beside it (#2304)."),
  image_credit: ImageCredit.nullable().describe("Whose photograph the find's picture is, shown with it."),
}).describe('A find a run proposed as coming from this site, or one a curator confirmed (#2242).');

export const FindSiteLinks = z.strictObject({
  experienceId: z.number().int(),
  links: z.array(FindSiteLink),
}).describe("The finds a site's curator is asked about, and those already linked to it.");
export type FindSiteLinks = z.infer<typeof FindSiteLinks>;

export const FindSiteCandidate = FindSiteLink.pick({
  treasure_id: true, name: true, treasure_type: true, made: true, shown_at: true,
}).describe('A find a curator may link to the site by hand (#2242).');

export const FindSiteCandidates = z.strictObject({
  experienceId: z.number().int(),
  candidates: z.array(FindSiteCandidate),
}).describe('The finds named like a curator\'s words that may be linked to the site, the best known first.');
export type FindSiteCandidates = z.infer<typeof FindSiteCandidates>;

export const FindSiteLinkAnswerResult = z.strictObject({
  success: z.literal(true),
  treasureId: z.number().int(),
  answer: z.enum(['confirmed', 'refused']),
}).describe("A curator's answer on where a find comes from.");
export type FindSiteLinkAnswerResult = z.infer<typeof FindSiteLinkAnswerResult>;

export const AcceptSourceResult = placement.extend({
  experienceId: z.number().int(),
  applied: z.array(z.string()).describe("The fields now holding the source's value."),
  released: z.array(z.string()).describe("Fields whose claim was given up without a write: a dispersed whole's coordinate, which it holds none of."),
  releasedCredit: z.boolean()
    .describe("Whether taking the source's picture also dropped the credit the curator's own edit wrote for it."),
  fromSyncLogId: z.number().int().describe('The run whose proposal was taken.'),
}).superRefine(placementTogether).describe("What taking the source's value for claimed fields did.");
export type AcceptSourceResult = z.infer<typeof AcceptSourceResult>;

export const DeclineSourceResult = z.strictObject({
  experienceId: z.number().int(),
  declined: z.array(z.string()).describe("The fields whose proposal was turned down, the curator's value kept."),
  fromSyncLogId: z.number().int(),
}).describe("What standing by the curator's own value did.");
export type DeclineSourceResult = z.infer<typeof DeclineSourceResult>;

export const DeclinedPart = z.strictObject({
  kind: ContentKind,
  name: z.string().describe('The part as the record names it.'),
  fields: z.array(z.string()),
}).describe('One part a refusal of held rows reached.');
export type DeclinedPart = z.infer<typeof DeclinedPart>;

export const DeclineHeldResult = z.strictObject({
  experienceId: z.number().int(),
  declinedFields: z.array(z.string()).describe("The object's own fields refused now."),
  declinedParts: z.array(DeclinedPart).describe('The parts refused now, grouped as the card grouped them.'),
  fromSyncLogId: z.number().int(),
  heldLeftOpen: z.number().int()
    .describe('Held rows still open. Zero means the card is gone and the pointer with it.'),
}).describe('What refusing held rows of a gated proposal settled.');
export type DeclineHeldResult = z.infer<typeof DeclineHeldResult>;

export const RefuseArrivalResult = z.strictObject({
  experienceId: z.number().int(),
  admission: z.literal('refused'),
  why: AdmissionWhy.describe("A curator's refusal: the code the membership now holds."),
}).describe("A curator's no to an arrival (ADR-0053).");
export type RefuseArrivalResult = z.infer<typeof RefuseArrivalResult>;

export const RefuseContentsResult = placement.extend({
  experienceId: z.number().int(),
  locationsRefused: z.number().int(),
  treasureLinksRefused: z.number().int(),
}).superRefine(placementTogether).describe('What turning down the unread points and works of an object did.');
export type RefuseContentsResult = z.infer<typeof RefuseContentsResult>;

export const UnrefuseContentsResult = placement.extend({
  experienceId: z.number().int(),
  locationsRestored: z.number().int(),
  treasureLinksRestored: z.number().int(),
  recordIds: z.array(z.number().int()).describe('Exactly which points came back.'),
  treasureIds: z.array(z.number().int()).describe('Exactly which works came back, by treasure id.'),
}).superRefine(placementTogether).describe('What asking again about turned-down points and works did.');
export type UnrefuseContentsResult = z.infer<typeof UnrefuseContentsResult>;

export const RegionMembershipResult = z.strictObject({
  success: z.literal(true),
  experienceId: z.number().int(),
  regionId: z.number().int(),
}).describe("What rejecting, unrejecting, assigning, unassigning or removing an object in a region did: it is done.");
export type RegionMembershipResult = z.infer<typeof RegionMembershipResult>;

export const ExperienceEditResult = placement.extend({
  success: z.literal(true),
  experienceId: z.number().int(),
  curatedFields: z.array(z.string()).describe("Every field the curator now claims on the object, this edit's included."),
}).describe("What a curator's edit of an object's fields did.");
export type ExperienceEditResult = z.infer<typeof ExperienceEditResult>;

export const CommemorationCandidate = z.strictObject({
  item: z.string().describe('The Wikidata item.'),
  label: z.string().describe('Its English label, or the label Wikidata\'s search shows where it has none in English.'),
  description: z.string().nullable()
    .describe('Its English description, which tells two people or events of one name apart; null where it has none.'),
  articleUrl: z.string().nullable().describe('Its English Wikipedia article, or null where it has none.'),
}).describe('A person or event a curator may add to whom a place commemorates (#2144).');
export type CommemorationCandidate = z.infer<typeof CommemorationCandidate>;

export const CommemorationCandidates = z.strictObject({
  candidates: z.array(CommemorationCandidate).describe('Best match first, as Wikidata\'s search ranks them; at most eight.'),
}).describe('The Wikidata items a name finds, for a curator\'s list of whom a place commemorates.');
export type CommemorationCandidates = z.infer<typeof CommemorationCandidates>;

export const ManualExperienceCreated = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  externalId: z.string().describe('The id the manual source gave it.'),
}).describe('The object a curator created by hand.');
export type ManualExperienceCreated = z.infer<typeof ManualExperienceCreated>;

export const CurationLogEntry = z.strictObject({
  id: z.number().int(),
  action: z.enum(CURATION_LOG_ACTIONS),
  region_id: z.number().int().nullable(),
  region_name: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable()
    .describe('What the act changed, in the shape its action writes.'),
  created_at: z.iso.datetime({ offset: true }).nullable(),
  curator_name: z.string().nullable().describe(
    'The curator as they chose to be named, or that their account is deleted; null where they chose nothing — or where no curator acted: the catalogue\'s'
    + ' own merge of two places sharing a Wikidata item (ADR-0086).',
  ),
  folded_id: z.number().int().nullable().describe(
    'The entry a standing merge folded into this place, when the act was about that entry rather than about the place'
    + ' itself; null on the place\'s own acts (#1366).',
  ),
  folded_name: z.string().nullable().describe('The folded entry\'s name, beside `folded_id`.'),
  kind_id: z.number().int().nullable().describe('The kind the act was about; null where it names none.'),
  kind_name: z.string().nullable().describe('The kind the act was about, by name; null where it names none.'),
  membership_id: z.number().int().nullable().describe(
    'The membership the act was about while it lives — what a keep-out taken back from its row puts back (#3084); null where it names none.',
  ),
  reason_code: z.enum(CURATION_REASON_CODES).nullable().describe("The curator's why, from the reasons the act offers; null where it gave none."),
  takeable: z.boolean().describe(
    'Whether the row is a keep-out its history can still take back (#3084): no answer about its membership came after it, '
    + 'asked of the whole log, a later answer outside the caller\'s scope included; false for every other act.',
  ),
  batch: z.strictObject({
    id: z.uuid(),
    count: z.number().int().describe('How many places the one click took this act on, this one included.'),
  }).nullable().describe('The batch the act was one of (#957): one click over many places; null for an act on this place alone.'),
}).describe("One act of the object's curation log.");
export type CurationLogEntry = z.infer<typeof CurationLogEntry>;

export const CurationLog = z.array(CurationLogEntry)
  .describe('The newest fifty acts on the object, and on the entries merged into it, that the curator may see, newest first.');
export type CurationLog = z.infer<typeof CurationLog>;

export const MergeUndone = z.strictObject({
  mergeId: z.number().int(),
  survivorId: z.number().int().describe('The place that stayed, which keeps what was written to it after the merge.'),
  foldedId: z.number().int().describe('The place that is a place of its own again.'),
}).describe('A merge of two places undone (ADR-0086): what it moved is back where it came from.');
export type MergeUndone = z.infer<typeof MergeUndone>;

export const MembershipSeparated = z.strictObject({
  separationId: z.number().int(),
  originalId: z.number().int().describe('The place the membership left, which keeps its other kinds, its visits and its own records.'),
  separatedId: z.number().int().describe('The new place, holding the membership with the points and works it places.'),
}).describe('One kind\'s membership of a place separated into a place of its own (ADR-0144).');
export type MembershipSeparated = z.infer<typeof MembershipSeparated>;

export const SeparationUndone = z.strictObject({
  separationId: z.number().int(),
  mergeId: z.number().int().describe('The merge that put the two back together, which its own undo takes apart again.'),
  originalId: z.number().int().describe('The place that is whole again.'),
  separatedId: z.number().int().describe('The place the separation made, folded back into the original.'),
}).describe('A separation undone (ADR-0144): the place it made merged back into the original.');
export type SeparationUndone = z.infer<typeof SeparationUndone>;

const ViewFieldWord = z.enum(VIEW_FIELDS);

export const ViewsChosen = placement.extend({
  experienceId: z.number().int(),
  fields: z.array(ViewFieldWord).describe('The fields answered.'),
  changed: z.array(ViewFieldWord).describe('The fields whose value the place now shows differently.'),
}).superRefine(placementTogether).describe('A curator\'s choice between two sources\' views of a place (#1246): the place shows the chosen source\'s value of each field, and the question stays answered until a source sends something different.');
export type ViewsChosen = z.infer<typeof ViewsChosen>;

export const ComponentItemsAnswered = z.strictObject({
  experienceId: z.number().int(),
  accepted: z.number().int().describe("Candidates confirmed: each component's record now carries its item as a curator's choice."),
  refused: z.number().int().describe('Candidates turned down, never proposed again.'),
  pictured: z.number().int().describe("Of the confirmed, how many parts took the item's picture, with its credit."),
}).describe("A curator's answer to the candidate Wikidata items of a site's components (#1272).");
export type ComponentItemsAnswered = z.infer<typeof ComponentItemsAnswered>;

export const MergeProposalsAnswered = z.strictObject({
  experienceId: z.number().int().describe('The place the card is about, each pair\'s anchor: the lower id of a near pair, the kind\'s place of a shared item\'s.'),
  merged: z.array(z.strictObject({
    proposalId: z.number().int(),
    mergeId: z.number().int().describe('The merge the answer ran, which the history can undo.'),
  })).describe('Pairs answered one place: the other place is folded into this one. A merge that committed is listed here whatever happened after it; where its answer could not be recorded, the same pair is in `refused` too, with why.'),
  two: z.number().int().describe('Pairs answered two places: kept apart, never proposed again.'),
  partOf: z.number().int().describe('Pairs answered one part of the other: recorded on the proposal, nothing merged.'),
  refused: z.array(z.strictObject({
    proposalId: z.number().int(),
    error: z.string(),
  })).describe('Pairs the answer could not be written for — answered meanwhile, a merge the catalogue refused, or a pair outside the caller\'s sources — each with why; the others stand. A pair also in `merged` was merged and its answer not recorded: one pair, not two.'),
}).describe("A curator's answer to pairs of near places with similar names (#1249).");
export type MergeProposalsAnswered = z.infer<typeof MergeProposalsAnswered>;

export const MergeProposalTakenBack = z.strictObject({
  proposalId: z.number().int(),
  answer: z.enum(['part_of', 'two']).describe('The answer taken back.'),
  partId: z.number().int().nullable().describe('The place a *part of* answer named as the part; null for *two places*.'),
  catalogue: z.boolean().describe("Whether the answer was the pass's, a *part of* read off Wikidata (ADR-0150) or a *two places* from the World Heritage list (ADR-0272) or on Jev's reading (ADR-0291), rather than a curator's."),
}).describe("A near pair's answer taken back (#1991): the pair is open on the review queue again, and the catalogue never answers it again.");
export type MergeProposalTakenBack = z.infer<typeof MergeProposalTakenBack>;

export const LiesWithinRefused = z.strictObject({
  proposalId: z.number().int().describe('The pair the no is recorded on, answered two places, which the history takes back.'),
  innerId: z.number().int(),
  outerId: z.number().int(),
}).describe(
  'A curator\'s no to a place lying within another (#2125): the pair is two places on that question, and the place no'
  + ' longer lies within the other until the answer is taken back.',
);
export type LiesWithinRefused = z.infer<typeof LiesWithinRefused>;

export const ViewSuggestions = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no suggestion, nothing else changes.'),
  suggestions: z.array(z.strictObject({
    field: ViewFieldWord,
    membershipId: z.number().int().describe('The view Jev would show.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  })),
}).describe("Jev's suggested answer to the sources card (#1260), per field it could answer; never applied.");
export type ViewSuggestions = z.infer<typeof ViewSuggestions>;

export const PointItemTakenBack = z.strictObject({
  recordId: z.number().int().describe("The component's record the item came off."),
  item: z.string().describe("The Wikidata item taken off the component's record."),
  cleared: z.array(z.enum(['image_url', 'description', 'metadata.wikipediaUrl']))
    .describe('What the confirmation had written with the item and came off with it; a field a curator claimed since stays.'),
  followed: z.array(z.enum(['image_url', 'description', 'metadata.wikipediaUrl']))
    .describe("What changed to the item another site's curator chose for the same part, which the part shows now (#1944); empty where no such choice stands."),
}).describe("A confirmed component item taken back (#1317): the component has no item again, and the candidate is back in the queue, open (#1336).");
export type PointItemTakenBack = z.infer<typeof PointItemTakenBack>;

export const CatalogueRefusalTakenBack = z.strictObject({
  recordId: z.number().int().describe("The component's record the candidate was refused for."),
  item: z.string().describe('The candidate Wikidata item, open again.'),
}).describe("The catalogue's refusal of a component candidate on Jev's reading taken back (#3139, ADR-0271): the candidate is back in the queue, open and marked taken back, so only a curator answers it again.");
export type CatalogueRefusalTakenBack = z.infer<typeof CatalogueRefusalTakenBack>;

const PartField = z.enum(['image_url', 'subtitle', 'metadata.wikipediaUrl']);

export const PartItems = z.strictObject({
  experienceId: z.number().int().describe('The part.'),
  keeps: z.array(z.strictObject({
    field: PartField,
    because: z.enum(['curator', 'kind']).describe('`curator`: a curator edited it; `kind`: the part has a kind of its own, which filled it.'),
  })).describe("The part's fields a new item leaves as they are, and why."),
  records: z.array(z.strictObject({
    recordId: z.number().int().describe("The part's record in one of its sites."),
    siteId: z.number().int().describe('The site the record is in.'),
    siteName: z.string().describe("The site's name."),
    ref: z.string().describe("The component's reference on the World Heritage List."),
    item: z.string().nullable().describe("The record's Wikidata item, or null where it has none."),
    chosen: z.boolean().describe('Whether a curator chose the item, or chose none: no run changes it.'),
    holds: PartsAnItemHolds.describe('The other parts of the site the record\'s item holds: it may name more than this part. Empty once a curator answered for the item: chose it, or said it only refers to the part.'),
    otherChoice: z.strictObject({
      siteName: z.string().describe('The other site.'),
      item: z.string().nullable().describe('The item a curator chose there, or null where they chose none.'),
    }).nullable().describe(
      "The curator's choice on the part's record in another site, where one stands: no run writes the part's picture, subtitle"
      + ' and article while it does, so handing this record back to the run gives the part that choice\'s instead.',
    ),
  })),
}).describe("A part's records in its sites, each with the Wikidata item that gives the part its picture, subtitle and article (#1944).");
export type PartItems = z.infer<typeof PartItems>;

export const PartItemPreview = z.strictObject({
  item: z.string().describe('The Wikidata item previewed.'),
  label: z.string().nullable().describe("The item's English label, else its label for every language."),
  description: z.string().nullable().describe("The item's English description: the subtitle it would give the part."),
  imageUrl: z.string().nullable().describe("The item's picture, a Commons file address."),
  imageCredit: ImageCredit.nullable().describe("The picture's credit, as Commons gives it; null only with no picture. A file Commons no longer holds is read as no picture, and a credit Commons did not answer for refuses the preview."),
  articleUrl: z.string().nullable().describe("The item's Wikipedia article: its English one, else the one in another language the item links that the chooser takes (#1964)."),
  metres: z.number().int().nullable().describe("How far the item's coordinate is from the part's point on the World Heritage List."),
  heldBy: z.strictObject({ id: z.number().int(), name: z.string() }).nullable()
    .describe('The part or place the item already is, which refuses it here; null where none is.'),
}).describe('What a Wikidata item would give a part, read before a curator names it as the part\'s item (#1944).');
export type PartItemPreview = z.infer<typeof PartItemPreview>;

export const PartItemSet = z.strictObject({
  recordId: z.number().int().describe("The part's record written."),
  item: z.string().nullable().describe("The record's item now, or null."),
  was: z.string().nullable().describe('The item the card showed before.'),
  fields: z.array(PartField).describe("The part's fields written or cleared with the item; one a curator claimed stays."),
}).describe("A part's item named, taken off or handed back to the run on its own card (#1944).");
export type PartItemSet = z.infer<typeof PartItemSet>;

export const ComponentItemSuggestions = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no judgement, nothing else changes.'),
  suggestions: z.array(z.strictObject({
    recordId: z.number().int().describe("The component's record the candidate is proposed for."),
    item: z.string().describe('The candidate judged, a Wikidata item id.'),
    judgement: z.enum(CHECK_VALUES.experience_component_item_suggestions.judgement)
      .describe('`same`: the item is the component; `part_of`: a part inside it; `contains`: a wider place that holds it; `other`: another place; `unsure`: the facts do not decide it.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  })),
}).describe("Jev's judgement of the candidate items of a site's components (#1272), per candidate it could judge; a suggestion, save a sure *same* the search pass accepts as the catalogue's answer (ADR-0264).");
export type ComponentItemSuggestions = z.infer<typeof ComponentItemSuggestions>;

export const PointNamesakesAnswer = z.strictObject({
  recordId: z.number().int().describe("The roughly placed component's record asked about."),
  found: z.number().int().describe('How many objects named like the component are now its hints.'),
  asked: z.boolean().describe("False where the component had been asked already with its place's name and coordinate, and the kept answer stands."),
}).describe("What the full OpenStreetMap answered about a roughly placed component's namesakes (#2243).");
export type PointNamesakesAnswer = z.infer<typeof PointNamesakesAnswer>;

export const PointHintSuggestions = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no judgement, nothing else changes.'),
  suggestions: z.array(z.strictObject({
    recordId: z.number().int().describe("The roughly placed component's record the hint is for."),
    source: z.enum(CHECK_VALUES.experience_point_hint_suggestions.source).describe('Where the hint comes from.'),
    ref: z.string().describe("The hint's own id: an OpenStreetMap object's (`W194252618`) or a Wikidata item's."),
    judgement: z.enum(CHECK_VALUES.experience_point_hint_suggestions.judgement)
      .describe('`same`: the hint is where the component stands; `other`: another place.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  })),
}).describe("Jev's judgement of the hints of where a site's roughly placed components stand (#1913), per hint it could judge; never applied.");
export type PointHintSuggestions = z.infer<typeof PointHintSuggestions>;

export const MergeProposalSuggestions = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no judgement, nothing else changes.'),
  suggestions: z.array(z.strictObject({
    proposalId: z.number().int().describe('The pair judged.'),
    judgement: z.enum(CHECK_VALUES.experience_merge_suggestions.judgement)
      .describe('`one`: the two are one place; `two`: two places; `part_of`: one lies within the other, which one being the curator\'s to say.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  })),
}).describe("Jev's judgement of the pairs of near places with similar names a place is the lower id of (#1249), per pair it could judge; a suggestion, save a sure *two* standing apart, which the step after a run makes the catalogue's answer (ADR-0291).");
export type MergeProposalSuggestions = z.infer<typeof MergeProposalSuggestions>;

export const VisitSuggestion = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no reading, nothing else changes.'),
  suggestion: z.strictObject({
    reading: z.enum(CHECK_VALUES.experience_visit_suggestions.reading)
      .describe('`visit`: something to see or enter; `part`: a part of a larger place; `object`: a thing kept elsewhere; '
        + '`gone`: it stood and was taken down; `nothing`: little or nothing visible; `not-a-place`: a culture, a kingdom, '
        + 'a period, an institution or a city\'s ancient name; `group`: a group of separate places known under one name; '
        + '`other-kind`: visited for something the place\'s kinds do not offer.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  }).nullable().describe('None where the place is not arriving, or Jev could not read it.'),
}).describe("Jev's reading of what a visitor finds at a place arriving for a curator (#1768); never applied.");
export type VisitSuggestion = z.infer<typeof VisitSuggestion>;

export const KindSuggestion = z.strictObject({
  configured: z.boolean().describe('Whether this deployment asks Jev at all. False: no reading, nothing else changes.'),
  suggestion: z.strictObject({
    reading: z.enum(CHECK_VALUES.experience_kind_suggestions.reading)
      .describe('`live`: a kind of the catalogue; `planned`: a place kind the coverage register plans; `none`: neither.'),
    kind: z.strictObject({
      id: z.number().int(),
      name: z.string(),
      held: z.enum(['offered', 'arriving', 'kept_out']).nullable().describe(
        'The place\'s membership in that kind, where it has one, so it cannot be put into it: `offered`, readers find it there; '
        + '`arriving`, it waits there too, for a curator or behind better-known places of a crowded city; '
        + '`kept_out`, a rule or a curator kept it out. Null where it has none.'),
    }).nullable().describe('The live kind Jev names; null for any other reading.'),
    plannedKind: z.strictObject({
      slug: z.string().describe("The register's slug."),
      name: z.string(),
      issue: z.number().int().nullable().describe('The issue that owns building it, where the register names one.'),
      belongs: z.boolean().nullable().describe("A curator's answer whether the place belongs to it; null until answered."),
    }).nullable().describe('The planned kind Jev names; null for any other reading.'),
    confidence: z.number().describe('Its confidence, 0 to 1.'),
  }).nullable().describe('None where the place is not arriving, or Jev could not read it.'),
}).describe("Jev's reading of which kind, live or planned, a place arriving for a curator belongs to (#2342); never applied.");
export type KindSuggestion = z.infer<typeof KindSuggestion>;

export const PlannedKindAnswered = z.strictObject({
  experienceId: z.number().int(),
  plannedKind: z.string().describe("The planned kind's slug in the register."),
  belongs: z.boolean(),
}).describe("A curator's answer whether a place belongs to a kind the coverage register plans (#2342).");
export type PlannedKindAnswered = z.infer<typeof PlannedKindAnswered>;

export const NearbyPicture = z.strictObject({
  file: z.string().describe("The file's name on Wikimedia Commons."),
  url: z.string().describe('The address the catalogue stores a picture by: what a pick sends as `imageUrl`.'),
  distanceM: z.number().int().describe('Metres from the point to where the file is geotagged.'),
  credit: ImageCredit,
});

export const NearbyPictures = z.strictObject({
  radiusM: z.number().int().describe('How far from the point a file may stand.'),
  pictures: z.array(NearbyPicture).describe('Picture files only, nearest first; a geotag says where the camera stood, not what it shows.'),
}).describe("The Commons files geotagged near a point, for a curator to pick the point's picture from (#1341).");
export type NearbyPictures = z.infer<typeof NearbyPictures>;

export const WebsiteCheckResult = z.strictObject({
  url: z.string().describe('The website, as the catalogue holds it or a proposal brings it.'),
  outcome: z.enum(WEBSITE_OUTCOMES).describe(
    'Whether it still answers: `answers` (the final page answered 2xx or 3xx), `dead` (the domain does not resolve, the'
    + ' connection is refused, the page answers 404 or 410, or a domain-parking host answers), or `unclear` (anything'
    + ' else, which says nothing about what a browser would see).',
  ),
  reason: z.enum(WEBSITE_REASONS).describe('Why, in a word the card turns into a sentence.'),
  status: z.number().int().nullable().describe("The final page's HTTP status, where one answered."),
  checkedAt: z.string().describe('When the address was checked; an outcome is kept for a day.'),
}).describe('One official website on a review card, checked (#2165).');
export type WebsiteCheckResult = z.infer<typeof WebsiteCheckResult>;

export const PictureClassResult = z.strictObject({
  url: z.string().describe('The picture, as the catalogue holds it or a proposal brings it.'),
  class: z.enum(PICTURE_CLASSES).nullable().describe(
    'What the picture is, as Commons states it: a photograph, a map, a drawing or engraving, or a diagram; null where'
    + ' Commons gave nothing to class it by, or could not be asked.',
  ),
  basis: z.string().nullable().describe('What decided it: the category or the MIME type, as Commons states it.'),
  checkedAt: z.string().describe('When Commons was asked; an answer is kept for a day.'),
}).describe('One picture a review card shows, classed (#2192).');
export type PictureClassResult = z.infer<typeof PictureClassResult>;

export const PictureClasses = z.strictObject({
  classes: z.array(PictureClassResult).describe(
    "Every picture the card about this place shows: the place's own, each source's, its open proposals', its points' and its works'.",
  ),
}).describe('The pictures a review card shows, each classed by what Commons states (#2192).');
export type PictureClasses = z.infer<typeof PictureClasses>;

export const WebsiteChecks = z.strictObject({
  checks: z.array(WebsiteCheckResult).describe(
    "Every official website the card about this place shows: the place's own and those its open proposals bring.",
  ),
}).describe('The official websites a review card shows, each checked for whether it still answers (#2165).');
export type WebsiteChecks = z.infer<typeof WebsiteChecks>;
