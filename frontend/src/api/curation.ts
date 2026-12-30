/**
 * Curation API client
 *
 * A curator's writes on one object (curator-only): its place in a region, its
 * fields, its lifecycle and admission, its points and works, the source's
 * values a curator takes or declines, and publishing or refusing what a gated
 * run brought.
 */

import type {
  CastMuseum,
  IdentifierSettled,
  IdentifierVerdictBody,
  PlaceIdentifiers,
  PartItems,
  PartItemPreview,
  PartItemSet,
  AcceptSourceResult,
  AdmissionResult,
  ComponentItemsAnswered,
  ComponentItemSuggestions,
  ContentKind,
  CurationLog,
  DeclineHeldResult,
  DeclineSourceResult,
  ExperienceEditResult,
  ExperienceStateResult,
  PlaceCorrected,
  PartRecordStateResult,
  ManualExperienceCreated,
  MembershipSeparated,
  SeparationUndone,
  MergeProposalsAnswered,
  MergeProposalSuggestions,
  MergeProposalTakenBack,
  LiesWithinRefused,
  EditTakenBack,
  MergeUndone,
  NearbyPictures,
  AdmissionPinHandedBack,
  AdmissionPins,
  PinQuestionAnswered,
  PointHintSuggestions,
  PointItemTakenBack,
  CatalogueRefusalTakenBack,
  PublishResult,
  ViewsChosen,
  ViewSuggestions,
  VisitQuestionAnswered,
  VisitSuggestion,
  KindSuggestion,
  PlannedKindAnswered,
  RefuseArrivalResult,
  RefuseContentsResult,
  RegionMembershipResult,
  UnrefuseContentsResult,
  WorkEditResult,
  WebsiteChecks,
  PointNamesakesAnswer,
  KeptOutOfKind,
  KindAddedToPlace,
  ArrivalAnsweredWithKind,
  PlaceKindStandings,
  PictureClasses,
  CommemorationCandidate,
  PersonPortraitResult,
  ExperienceStandingResult,
  HeldPeriodAnswered,
  HandPlacementAnswered,
  SeriesQuestionAnswered,
  SeriesAnswerTakenBack,
  BorderAnswered,
} from './curatorClient.generated';
import {
  deleteExperiencesByIdAssignByRegionId,
  deleteExperiencesByIdRemoveFromRegionByRegionId,
  getExperiencesByIdCastMuseum,
  getExperiencesByIdCurationLog,
  patchExperiencesByIdEdit,
  patchExperiencesByIdWorksByTreasureIdEdit,
  patchExperiencesByIdPlace,
  postExperiences,
  postExperiencesByIdAcceptSource,
  postExperiencesByIdCurationLogByLogIdTakeBack,
  postExperiencesMergesByMergeIdUndo,
  postExperiencesByIdKindsByKindIdSeparate,
  postExperiencesSeparationsBySeparationIdUndo,
  postExperiencesByIdChooseViews,
  type ChooseViewsBody,
  postExperiencesByIdViewSuggestions,
  postExperiencesByIdComponentItems,
  type AnswerComponentItemsBody,
  postExperiencesByIdComponentItemSuggestions,
  postExperiencesByIdPointHintSuggestions,
  postExperiencesByIdMergeProposals,
  type AnswerMergeProposalsBody,
  postExperiencesByIdMergeProposalSuggestions,
  postExperiencesByIdVisitSuggestion,
  postExperiencesByIdVisitQuestion,
  type VisitQuestionAnswerBody,
  postExperiencesByIdStanding,
  type PlaceStandingBody,
  postExperiencesByIdHeldPeriods,
  type HeldPeriodAnswerBody,
  postExperiencesByIdHandPlacements,
  type HandPlacementAnswerBody,
  getExperiencesByIdSeriesQuestionCandidates as getSeriesCandidates,
  postExperiencesByIdSeriesQuestion,
  type SeriesAnswerBody,
  postExperiencesByIdSeriesQuestionTakeBack,
  postExperiencesByIdBorderAsk,
  type BorderAnswerBody,
  postExperiencesByIdKindSuggestion,
  postExperiencesByIdPlannedKindAnswer,
  type PlannedKindAnswerBody,
  getExperiencesByIdKinds,
  postExperiencesByIdKeepOut,
  type KeepOutOfKindBody,
  postExperiencesByIdKinds,
  type AddToKindBody,
  postExperiencesByIdArrivalKind,
  type ArrivalKindBody,
  postExperiencesByIdAdmission,
  postExperiencesByIdAdmissionPin,
  type PinQuestionAnswerBody,
  getExperiencesByIdIdentifiers,
  postExperiencesByIdIdentifiers,
  getExperiencesByIdPartItems,
  getExperiencesByIdPartItemsByRecordIdPreview,
  postExperiencesByIdPartItemsByRecordId,
  postExperiencesByIdPartItemsByRecordIdRelease,
  getExperiencesReviewPins,
  postExperiencesByIdAdmissionPinHandBack,
  type HandBackPinBody,
  postExperiencesByIdAssign,
  postExperiencesByIdDeclineHeld,
  postExperiencesByIdDeclineSource,
  postExperiencesByIdPublish,
  postExperiencesByIdRefuseArrival,
  postExperiencesByIdRefuseContents,
  postExperiencesByIdReject,
  postExperiencesByIdState,
  postExperiencesByIdUnrefuseContents,
  postExperiencesByIdUnreject,
  postExperiencesByIdComponentItemsByRecordIdTakeBack,
  postExperiencesByIdComponentItemsByRecordIdRefusalTakeBack,
  getExperiencesByIdNearbyPictures,
  postExperiencesByIdPartRecordsByRecordIdState,
  getExperiencesByIdWebsiteChecks,
  getExperiencesCommemoratesSearch,
  postExperiencesByIdPointNamesakesByRecordId,
  getExperiencesByIdPictureClasses,
  putExperiencesByIdPeopleByItemPortrait,
  type PersonPortraitBody,
  postExperiencesByIdMergeProposalsByProposalIdTakeBack,
  postExperiencesByIdLiesWithinByOuterIdRefuse,
  type CreateManualExperienceBody,
  type DeclineHeldBody,
  type EditExperienceBody,
  type CorrectPlaceBody,
  type EditWorkBody,
  type ExperienceAdmissionBody,
  type LifecycleStateBody,
  type PlaceStateBody,
  type RefuseArrivalBody,
  type RefuseContentsBody,
  type RejectExperienceBody,
  type AssignExperienceBody,
  type DeleteExperiencesByIdRemoveFromRegionByRegionIdParams,
} from './curatorClient.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `curatorClient.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  AcceptSourceResult,
  AdmissionResult,
  AnswerComponentItemsBody,
  AnswerMergeProposalsBody,
  AppliedPart,
  ComponentItemsAnswered,
  ComponentItemSuggestions,
  ContentKind,
  CurationLog,
  CurationLogEntry,
  PointHintSuggestions,
  DeclineHeldResult,
  DeclineSourceResult,
  DeclinedPart,
  ExperienceEditResult,
  ExperienceStateResult,
  PlaceCorrected,
  PartRecordStateResult,
  ManualExperienceCreated,
  MembershipSeparated,
  SeparationUndone,
  MergeProposalsAnswered,
  MergeProposalSuggestions,
  EditTakenBack,
  MergeUndone,
  NearbyPicture,
  NearbyPictures,
  PointNamesakesAnswer,
  WebsiteCheckResult,
  WebsiteChecks,
  PictureClassResult,
  PictureClasses,
  AdmissionPin,
  AdmissionPinHandedBack,
  AdmissionPins,
  HandBackPinBody,
  PartNotFound,
  PinQuestionAnswerBody,
  PinQuestionAnswered,
  PlaceIdentifier,
  PlaceIdentifiers,
  IdentifierSettled,
  IdentifierVerdictBody,
  PartItems,
  PartItemPreview,
  PartItemSet,
  PointItemTakenBack,
  CatalogueRefusalTakenBack,
  MergeProposalTakenBack,
  LiesWithinRefused,
  ViewsChosen,
  ViewSuggestions,
  VisitQuestionAnswerBody,
  VisitQuestionAnswered,
  VisitSuggestion,
  KindSuggestion,
  PlannedKindAnswerBody,
  PlannedKindAnswered,
  PublishResult,
  RefuseArrivalResult,
  RefuseContentsBody,
  RefuseContentsResult,
  RegionMembershipResult,
  UnrefuseContentsResult,
  WorkEditResult,
  KeepOutOfKindBody,
  KeptOutOfKind,
  PlaceKindStanding,
  PlaceKindStandings,
  AddableKind,
  AddToKindBody,
  KindAddedToPlace,
  ArrivalKindBody,
  ArrivalAnsweredWithKind,
  CommemorationCandidate,
  PersonPortraitBody,
  PersonPortraitResult,
  EditExperienceBodyCommemoratesItem,
  EditExperienceBodyMakersItem,
  ExperienceStandingResult,
  HeldPeriod,
  HeldPeriodAnswerBody,
  HeldPeriodAnswered,
  PlaceStandingBody,
  HandPlacement,
  HandPlacementAnswerBody,
  HandPlacementAnswered,
  HandPlacementChangeAct,
  HandPlacementOffersItem,
  SeriesCandidates,
  SeriesQuestion,
  SeriesQuestionMembersItem,
  SeriesAnswerBody,
  SeriesQuestionAnswered,
  SeriesAnswerTakenBack,
  CastMuseum,
  BorderAsk,
  BorderAnswerBody,
  BorderAnswered,
} from './curatorClient.generated';

/**
 * Reject an experience from a region: why, from the region act's reasons
 * (#863), and the curator's words, which the rejection keeps as its reason.
 */
export async function rejectExperience(
  experienceId: number,
  body: RejectExperienceBody,
): Promise<RegionMembershipResult> {
  return postExperiencesByIdReject(experienceId, body);
}

/**
 * Record whether an object's sources still list it.
 *
 * Sending `membership: 'present'` on a row a run flagged is the "false alarm"
 * answer: the source hiccupped and nothing moved. Whether the place still
 * stands is a dated fact of it (`changeDatedFact`).
 */
export async function setExperienceState(
  experienceId: number,
  // `expected` is the row as the card showed it, flag included. Compared under
  // the write lock: a run that re-lists the object clears the flag without
  // touching either axis, so the axes alone cannot tell a live question from a
  // withdrawn one.
  decision: PlaceStateBody,
): Promise<ExperienceStateResult> {
  return postExperiencesByIdState(experienceId, decision);
}

/**
 * Record a place its source stopped listing as gone (#2649), the missing
 * card's *Lost*. Its standing periods are written as the curator's, so a later
 * run that reads other dates asks first; when and how it ended is a correction
 * of its standing (`changeDatedFact`).
 */
export async function setExperienceStanding(experienceId: number, body: PlaceStandingBody): Promise<ExperienceStandingResult> {
  return postExperiencesByIdStanding(experienceId, body);
}

/**
 * Answer a list of a place's dates a run held back (#2649): take the source's,
 * with another day or word where the curator gives one, or keep what readers see.
 */
export async function answerHeldPeriod(experienceId: number, body: HeldPeriodAnswerBody): Promise<HeldPeriodAnswered> {
  return postExperiencesByIdHeldPeriods(experienceId, body);
}

/**
 * The same verdict on a part whose line the World Heritage list stopped
 * giving (ADR-0216), written on the part's record in its whole: `experienceId`
 * is the place whose card asked, `recordId` the record the card's line names.
 *
 * The answer can move visibility either way: `former` and `gone` each hide a
 * part that was shown, and taking one back shows it again only where the other
 * is not holding it. Which is why the reply says `offeredToReaders` outright.
 */
export async function setPartRecordState(
  experienceId: number,
  recordId: number,
  decision: LifecycleStateBody,
): Promise<PartRecordStateResult> {
  return postExperiencesByIdPartRecordsByRecordIdState(experienceId, recordId, decision);
}

/**
 * A curator's correction to one place: what it is called, where it is, and on
 * a part its picture and description.
 *
 * The coordinate goes as a pair or not at all — the endpoint refuses half a move,
 * since a latitude against the old longitude names somewhere nobody chose — and
 * an empty body is refused too, so the caller sends what changed and nothing else.
 * Each value written claims its column on the place (`curated_fields`), which is
 * what keeps the correction standing at the next run.
 */
export async function correctPlace(
  placeId: number,
  correction: CorrectPlaceBody,
): Promise<PlaceCorrected> {
  return patchExperiencesByIdPlace(placeId, correction);
}

/**
 * The Wikimedia Commons pictures geotagged near one place, nearest first (#1341):
 * an offer a curator picks a part's picture from, never a write.
 */
export async function getNearbyPictures(placeId: number): Promise<NearbyPictures> {
  return getExperiencesByIdNearbyPictures(placeId);
}

/**
 * Whether the official websites a place's review card shows still answer (#2165):
 * the place's own and those its open proposals bring, as the catalogue holds
 * them. The request names the place only.
 */
export async function getWebsiteChecks(experienceId: number): Promise<WebsiteChecks> {
  return getExperiencesByIdWebsiteChecks(experienceId);
}

/**
 * What the pictures a place's review card shows are (#2192): a photograph, a map,
 * a drawing or engraving, or a diagram, as Commons states it, for the place's own
 * picture, each source's, its open proposals', its points' and its works'. The
 * request names the place only.
 */
export async function getPictureClasses(experienceId: number): Promise<PictureClasses> {
  return getExperiencesByIdPictureClasses(experienceId);
}

/**
 * A curator's correction to one work: its title, who made it, when, and which
 * photograph it is shown by.
 *
 * The museum is in the path because a work hangs in more than one and carries
 * no scope of its own — the link to the museum the curator came from is what
 * proves the work is theirs to correct, and its absence is a 404 rather than a
 * 403. The reach is the other side of that: a work is passed once, globally
 * (ADR-0025 decision 2), so the row a correction changes is the row every museum
 * holding the work carries — which is why `venue_count` is on the rows this is
 * offered from and said before Save rather than reported after. *Carries*, not
 * *shows*: the count is of museums the work hangs in and is deliberately not a
 * claim about who can see it today (`venueCountSql`).
 *
 * `artists` is sent whole, in the order the curator put it in, and an **empty**
 * list is a value: "the source names somebody and nobody knows who made this"
 * is an answer, and the endpoint keeps it apart from leaving the field alone.
 * Sending the list unchanged is also a request — it claims the column, which is
 * how a curator vouches for an order that was already right. `attributedArtists`
 * goes with it, the names of the list held by attribution (ADR-0320): absent,
 * every one is certain.
 *
 * `imageUrl` is a Commons file or an `/images/` path we host, and `''` takes
 * the picture off. The credit is not sent: it belongs to the file, and the
 * server fetches it from Commons for whatever address this writes, so the two
 * land in one statement and no row ever holds one photograph under another
 * photographer's name (ADR-0043).
 */
export async function editWork(
  experienceId: number,
  treasureId: number,
  correction: EditWorkBody,
): Promise<WorkEditResult> {
  return patchExperiencesByIdWorksByTreasureIdEdit(experienceId, treasureId, correction);
}

/**
 * Say which portrait a famous person has: a picture on Wikimedia Commons, by
 * its address or its page's, none, or Wikidata's again (ADR-0316).
 *
 * The place is the one the curator is at, whose people name the person `item`
 * and whose history keeps the act. The portrait changes at every place of the
 * person. The server reads whose picture it is, as it does for a work's.
 */
export async function setPersonPortrait(
  experienceId: number,
  item: string,
  body: PersonPortraitBody,
): Promise<PersonPortraitResult> {
  return putExperiencesByIdPeopleByItemPortrait(experienceId, item, body);
}

/**
 * Answer a refusal: `confirm` keeps it, `override` puts the row back.
 *
 * No `expected` block, unlike `setExperienceState`. Both answers pin
 * `admission` in the row's curated fields, so a second curator answering the
 * same card collides with the pin and gets a 409 whichever way the first one
 * answered.
 *
 * An override on an arrival publishes it (ADR-0025 § 4.5), and a publication
 * takes everything that arrived with the object — its points and its works,
 * not only its own fields — so the response carries the same shape `publish`
 * does for that half: never a held field (an override does not answer a
 * proposal; that is `/publish`'s question), but every count a content
 * publish can report.
 */
export async function setExperienceAdmission(
  experienceId: number,
  decision: ExperienceAdmissionBody,
): Promise<AdmissionResult> {
  return postExperiencesByIdAdmission(experienceId, decision);
}

/**
 * Take back a curator's keep-out of a place from a kind (#3084), offered on its
 * history row `keptOutLogId`, which must still be the membership's newest
 * answer: the place is put back into the kind as the card's put-back puts it.
 */
export async function takeBackKeepOut(
  experienceId: number, membershipId: number, keptOutLogId: number,
): Promise<AdmissionResult> {
  return postExperiencesByIdAdmission(experienceId, { decision: 'take_back', membershipId, takesBack: keptOutLogId });
}

/**
 * Answer a run that asked again about a curator's admission pin (#1367): keep
 * the answer, or let the rule decide. `asked` is what the card showed the run
 * saying; a question that changed since is refused, not answered.
 */
export async function answerPinQuestion(
  experienceId: number,
  body: PinQuestionAnswerBody,
): Promise<PinQuestionAnswered> {
  return postExperiencesByIdAdmissionPin(experienceId, body);
}

/**
 * Answer a run's question about an offered place with nothing to see (#1770):
 * refuse it from the kind, as the card suggests, or keep it.
 */
export async function answerVisitQuestion(
  experienceId: number,
  body: VisitQuestionAnswerBody,
): Promise<VisitQuestionAnswered> {
  return postExperiencesByIdVisitQuestion(experienceId, body);
}

/** Every kind a place belongs to and where it stands, for the curator's card (#2022). */
export async function fetchPlaceKinds(experienceId: number): Promise<PlaceKindStandings> {
  return getExperiencesByIdKinds(experienceId);
}

/**
 * Take a published place out of one of its kinds (#2022), with no question
 * asked; `setExperienceAdmission` with `override` puts it back.
 */
export async function keepOutOfKind(experienceId: number, body: KeepOutOfKindBody): Promise<KeptOutOfKind> {
  return postExperiencesByIdKeepOut(experienceId, body);
}

/**
 * Put a place into a kind no run offers it in (#2035); `keepOutOfKind` takes
 * it out again.
 */
export async function addToKind(experienceId: number, body: AddToKindBody): Promise<KindAddedToPlace> {
  return postExperiencesByIdKinds(experienceId, body);
}

/**
 * Answer an arrival with the kind it belongs in instead (#2213): the place is
 * added there, and kept out of the kind that brought it or, where it stays,
 * published there too.
 */
export async function answerArrivalWithKind(experienceId: number, body: ArrivalKindBody): Promise<ArrivalAnsweredWithKind> {
  return postExperiencesByIdArrivalKind(experienceId, body);
}

/** The admission pins in the caller's scope, or one place's (#1369). */
export async function fetchAdmissionPins(experienceId?: number): Promise<AdmissionPins> {
  return getExperiencesReviewPins(experienceId === undefined ? undefined : { experienceId });
}

/** Hand an admission pin back: the next run of its source decides (#1369). */
export async function handBackAdmissionPin(experienceId: number, body: HandBackPinBody): Promise<AdmissionPinHandedBack> {
  return postExperiencesByIdAdmissionPinHandBack(experienceId, body);
}

/**
 * Apply the value a sync proposed for a field the curator had claimed.
 */
export async function acceptSourceValue(
  experienceId: number,
  fields: string[],
  expectedSyncLogId: number,
): Promise<AcceptSourceResult> {
  return postExperiencesByIdAcceptSource(experienceId, { fields, expectedSyncLogId });
}

/**
 * Stand by the curator's own value, and record that the question was answered.
 *
 * No value goes up: what was refused is read from the proposal under the write lock,
 * because the queue suppresses the card by comparing the stored refusal against what
 * the source is proposing now — a refusal of something nobody proposed would silence
 * nothing while looking like an answer.
 */
export async function declineSourceValue(
  experienceId: number,
  fields: string[],
  expectedSyncLogId: number,
): Promise<DeclineSourceResult> {
  return postExperiencesByIdDeclineSource(experienceId, { fields, expectedSyncLogId });
}

/**
 * Refuse what a gated run proposed for named rows of a held card (#722).
 *
 * The other answer to a held row, and not the same act as refusing a conflict:
 * `decline-source` closes a disagreement with a curator's *claim*, and its
 * lookup requires one, so it would 409 on every field a kind's gate held
 * with nobody having claimed anything.
 *
 * No value goes up, for the reason `declineSourceValue` sends none: the queue
 * suppresses a row by comparing the stored answer against what the source is
 * proposing now, so a refusal of a value nobody proposed would silence nothing
 * while looking like an answer. What goes up is which rows, named as the queue
 * named them.
 */
export async function declineHeld(
  experienceId: number,
  selection: Omit<DeclineHeldBody, 'expectedSyncLogId'>,
  expectedSyncLogId: number,
): Promise<DeclineHeldResult> {
  return postExperiencesByIdDeclineHeld(experienceId, { ...selection, expectedSyncLogId });
}

/**
 * The four shapes the web sends, as four shapes rather than six optional fields.
 * The endpoint takes a fifth, `fieldsOnly`, which no screen sends since every row
 * of the card answers on its own (#524).
 *
 * A union because the server's own schema is one: `publishExperienceBodySchema`
 * refuses `expectedSyncLogId` on any contents publish, refuses a held selection
 * beside a contents publish — it already publishes the fields half — and refuses
 * a held selection *without* `expectedSyncLogId`, which is why the fourth member declares
 * it required: a per-row answer is about the proposal one run made. Typed as a bag of optionals, a
 * caller could write the combination that 400s and find out at runtime; typed as
 * this, the compiler refuses it at the call site — which is where the card is
 * being written and the intent is still legible.
 *
 * Exported so the screens share it instead of each narrowing a local copy: a
 * component-local union agrees with the server until the day the server gains a
 * shape, and then agrees with nothing.
 *
 * Narrower than the document's `PublishExperienceBody`, which cannot say which
 * fields go together; the generated call below holds this union assignable to
 * it, so the two cannot drift apart.
 */
export type PublishRequest =
  /** The object: its held fields, its own state, and every unread row under it. */
  | { recordIds?: undefined; treasureIds?: undefined; contentsOnly?: undefined;
      heldFields?: undefined; heldParts?: undefined;
      expectedSyncLogId?: number }
  /** Every pending content row, the object's own state left alone. */
  | { contentsOnly: true; recordIds?: undefined; treasureIds?: undefined;
      heldFields?: undefined; heldParts?: undefined;
      expectedSyncLogId?: undefined }
  /** Exactly these rows, and nothing else. */
  | { recordIds?: number[]; treasureIds?: number[]; contentsOnly?: undefined;
      heldFields?: undefined; heldParts?: undefined;
      expectedSyncLogId?: undefined }
  /**
   * Exactly these rows of the held proposal, and the rest left open (#722).
   *
   * The fields publish narrowed the way the id arrays narrow the contents one:
   * naming held rows publishes those and none of the unread contents.
   */
  | { heldFields?: string[]; heldParts?: HeldSelectionPart[]; recordIds?: undefined;
      treasureIds?: undefined; contentsOnly?: undefined;
      expectedSyncLogId: number };

/**
 * One part of a held proposal, as a request names it (#722).
 *
 * The record names a part and never identifies it (ADR-0026 decision 4), so a
 * request does the same and a card echoes back what the queue gave it: the kind,
 * the reference and the name. Both halves are nullable there and here, and the
 * server matches on the pair, because a reference is duplicated across the
 * components of a serial site and a name is not unique either.
 */
export interface HeldSelectionPart {
  kind: ContentKind;
  ref: string | null;
  name: string | null;
  fields: string[];
}

/**
 * Say that a reader may see this — the only endpoint that applies a gate-held
 * field (ADR-0025).
 *
 * Not `accept-source`, which looks the same from a distance and is not an
 * option: its lookup requires `curatedConflict: true`, and a field held purely
 * by a kind's gate carries `false`, so it would refuse every one of them.
 *
 * Naming no contents publishes the object — its held fields, its own state, and
 * every unread point and work under it. Naming any makes it those rows and
 * nothing else, because a visible museum that gained three checked paintings has
 * not thereby been read. `contentsOnly: true` is the shape for that case without
 * naming ids: every pending content row, and the object's own state left alone
 * — an absent body means the opposite (the object too), which is exactly the
 * inference a contents-only card must not make, since the object may already be
 * verified by a person who never looked at what just arrived under it.
 */
export async function publishExperience(
  experienceId: number,
  body: PublishRequest & { membershipId?: number } = {},
): Promise<PublishResult> {
  return postExperiencesByIdPublish(experienceId, body);
}

/**
 * A curator's no to an arrival (#852, ADR-0053), with the reason picked (#863):
 * the object is kept out the way a rule-refused row is, and *Put back* in the
 * kept-out list is the way back.
 */
export async function refuseArrival(
  experienceId: number,
  body: RefuseArrivalBody,
): Promise<RefuseArrivalResult> {
  return postExperiencesByIdRefuseArrival(experienceId, body);
}

/**
 * A curator's no to the unread points and works under a visible object — the named
 * ones, or all of them (#852, ADR-0053). They stay hidden and stop being asked about.
 */
export async function refuseContents(
  experienceId: number,
  body: RefuseContentsBody = {},
): Promise<RefuseContentsResult> {
  return postExperiencesByIdRefuseContents(experienceId, body);
}

/**
 * The way back from that no (#859): ask about the named turned-down points and
 * works again, or about all of them.
 *
 * Restores the question and nothing a reader sees — the part was hidden before
 * the refusal and is hidden still. A point counts toward its regions again,
 * which is why this answers the placement fields the refusal answers.
 */
export async function unrefuseContents(
  experienceId: number,
  body: RefuseContentsBody = {},
): Promise<UnrefuseContentsResult> {
  return postExperiencesByIdUnrefuseContents(experienceId, body);
}

/**
 * Unreject an experience from a region
 */
export async function unrejectExperience(
  experienceId: number,
  regionId: number,
): Promise<RegionMembershipResult> {
  return postExperiencesByIdUnreject(experienceId, { regionId });
}

/**
 * Manually assign an experience to a region, saying why (#863)
 */
export async function assignExperienceToRegion(
  experienceId: number,
  body: AssignExperienceBody,
): Promise<RegionMembershipResult> {
  return postExperiencesByIdAssign(experienceId, body);
}

/**
 * Answer a hand placement an admin's region edit moved (#2652): keep it in the
 * region it moved to, put it in one of the regions offered, or leave it out of
 * that world view.
 */
export async function answerHandPlacement(experienceId: number, body: HandPlacementAnswerBody): Promise<HandPlacementAnswered> {
  return postExperiencesByIdHandPlacements(experienceId, body);
}

/**
 * Answer the series check's question of a place (#2126): a group of places,
 * with the places ticked as its parts, or one place.
 */
export async function answerSeriesQuestion(experienceId: number, body: SeriesAnswerBody): Promise<SeriesQuestionAnswered> {
  return postExperiencesByIdSeriesQuestion(experienceId, body);
}

/**
 * Take back a curator's answer to the series question of a place, offered on its
 * history row `answerLogId`, which must still be the answer: it is asked again.
 */
export async function takeBackSeriesAnswer(experienceId: number, answerLogId: number): Promise<SeriesAnswerTakenBack> {
  return postExperiencesByIdSeriesQuestionTakeBack(experienceId, { answerLogId });
}

/** The museum the cast `castId` stands at, and the region of the world view it would go to (ADR-0355). */
export async function fetchCastMuseum(castId: number, worldViewId: number): Promise<CastMuseum> {
  return getExperiencesByIdCastMuseum(castId, { worldViewId });
}

/**
 * Create a new manual experience under a chosen source
 */
export async function createManualExperience(data: CreateManualExperienceBody): Promise<ManualExperienceCreated> {
  return postExperiences(data);
}

/**
 * Edit an experience's fields (curator)
 */
/**
 * The people and events a name finds on Wikidata, for a curator's list of whom
 * a place commemorates (#2144): best match first, each with its description.
 */
export async function searchCommemorationSubjects(query: string): Promise<CommemorationCandidate[]> {
  return (await getExperiencesCommemoratesSearch({ q: query })).candidates;
}

export async function editExperience(
  experienceId: number,
  data: EditExperienceBody,
): Promise<ExperienceEditResult> {
  return patchExperiencesByIdEdit(experienceId, data);
}

/**
 * Which source's name, subtitle, picture, point or article a place shows, where two
 * data sources describe it differently (#1246): per field, a membership, or
 * null to keep what the place shows.
 */
export async function chooseSourceViews(experienceId: number, choices: ChooseViewsBody['choices']): Promise<ViewsChosen> {
  return postExperiencesByIdChooseViews(experienceId, { choices });
}

/**
 * Take back the Wikidata item a curator confirmed for a component (#1317):
 * the item and its claim come off the component's record, with what the
 * confirmation wrote, and the candidate is back in the queue, open and marked
 * (#1336). `experienceId` is the place the card answered it under.
 */
export async function takeBackPointItem(experienceId: number, recordId: number, item: string): Promise<PointItemTakenBack> {
  return postExperiencesByIdComponentItemsByRecordIdTakeBack(experienceId, recordId, { item });
}

/**
 * Take back the catalogue's refusal of a component's candidate on Jev's
 * reading (#3139, ADR-0271): the candidate is back in the queue, open and
 * marked, so only a curator answers it again. `experienceId` is the place the
 * card answers it under.
 */
export async function takeBackCatalogueRefusal(
  experienceId: number, recordId: number, item: string,
): Promise<CatalogueRefusalTakenBack> {
  return postExperiencesByIdComponentItemsByRecordIdRefusalTakeBack(experienceId, recordId, { item });
}

/**
 * The old values of one edit put back from its row of the place's log (#958),
 * the pin as it was before it. Refused where a field has changed since; where a
 * later act did it, the refusal's `laterAct` names it.
 */
export async function takeBackEdit(experienceId: number, logId: number): Promise<EditTakenBack> {
  return postExperiencesByIdCurationLogByLogIdTakeBack(experienceId, logId);
}

/**
 * A near pair's *part of* or *two places* taken back (#1991), the pass's
 * answer (Wikidata's *part of*, or the World Heritage list's *two places*,
 * ADR-0272) or a curator's: the pair is open on the review queue again, and
 * the pass never answers it again.
 */
export async function takeBackMergeProposal(experienceId: number, proposalId: number): Promise<MergeProposalTakenBack> {
  return postExperiencesByIdMergeProposalsByProposalIdTakeBack(experienceId, proposalId);
}

/**
 * A curator's no to the place `innerId` lying within `outerId` (#2125): the
 * pair is two places on that question, and the place no longer lies within
 * the other until the answer is taken back from the history.
 */
export async function refuseLiesWithin(innerId: number, outerId: number): Promise<LiesWithinRefused> {
  return postExperiencesByIdLiesWithinByOuterIdRefuse(innerId, outerId);
}

/**
 * The candidate Wikidata items of a serial site's components (#1272): per
 * candidate, confirmed — the item recorded on its component's record as the curator's
 * choice, with what the item gives it — or turned down, never offered again.
 */
export async function answerComponentItems(
  experienceId: number, answers: AnswerComponentItemsBody['answers'],
): Promise<ComponentItemsAnswered> {
  return postExperiencesByIdComponentItems(experienceId, { answers });
}

/**
 * Two near places with similar names (#1249): per pair, one place — the other
 * folded into this one, undone from the history like any merge — two places,
 * kept apart for good, or one part of the other, recorded with which.
 */
export async function answerMergeProposals(
  experienceId: number, answers: AnswerMergeProposalsBody['answers'],
): Promise<MergeProposalsAnswered> {
  return postExperiencesByIdMergeProposals(experienceId, { answers });
}

/**
 * Jev's suggestion for the sources card (#1260): which view of each disputed
 * field it would show, with its confidence. A suggestion only; a POST since
 * the server may ask Jev, which is paid for per call.
 */
export async function suggestSourceViews(experienceId: number): Promise<ViewSuggestions> {
  return postExperiencesByIdViewSuggestions(experienceId);
}

/**
 * Jev's judgement of a site's candidate component items (#1272): per
 * candidate, whether the item is the component or another place, with its
 * confidence. A suggestion only; a POST since the server may ask Jev, which is
 * paid for per call.
 */
export async function suggestComponentItems(experienceId: number): Promise<ComponentItemSuggestions> {
  return postExperiencesByIdComponentItemSuggestions(experienceId);
}

/**
 * Jev's judgement of the hints of where a site's roughly placed components
 * stand (#1913): per hint, whether it is where the component stands or another
 * place, with its confidence. A suggestion only; a POST since the server may
 * ask Jev, which is paid for per call.
 */
export async function suggestPointHints(experienceId: number): Promise<PointHintSuggestions> {
  return postExperiencesByIdPointHintSuggestions(experienceId);
}

/**
 * Ask the full OpenStreetMap for the objects named like a site's roughly
 * placed component (#2243), once per component: what the local layer does
 * not keep, the Cemetery of Congregation's `landuse=cemetery` among them.
 */
export async function askPointNamesakes(experienceId: number, recordId: number): Promise<PointNamesakesAnswer> {
  return postExperiencesByIdPointNamesakesByRecordId(experienceId, recordId);
}

/**
 * Jev's judgement of a place's pairs of near places with similar names
 * (#1249): per pair, one place, two places or one part of the other, with
 * its confidence. A suggestion only; a POST since the server may ask Jev,
 * which is paid for per call.
 */
export async function suggestMergeProposals(experienceId: number): Promise<MergeProposalSuggestions> {
  return postExperiencesByIdMergeProposalSuggestions(experienceId);
}

/**
 * Jev's reading of what a visitor finds at an arriving place (#1768):
 * something to see, a part of a larger place, an object, nothing left, not one
 * place, or another kind's place, with its confidence. A suggestion only; a
 * POST since the server may ask Jev, which is paid for per call.
 */
export async function suggestVisit(experienceId: number): Promise<VisitSuggestion> {
  return postExperiencesByIdVisitSuggestion(experienceId);
}

/**
 * Jev's reading of which kind, live or planned, an arriving place belongs to
 * (#2342), with its confidence. A suggestion only; a POST since the server may
 * ask Jev, which is paid for per call.
 */
export async function suggestKind(experienceId: number): Promise<KindSuggestion> {
  return postExperiencesByIdKindSuggestion(experienceId);
}

/** A curator's answer whether an arriving place belongs to a kind the register plans (#2342). */
export async function answerPlannedKind(experienceId: number, body: PlannedKindAnswerBody): Promise<PlannedKindAnswered> {
  return postExperiencesByIdPlannedKindAnswer(experienceId, body);
}

/**
 * Undo a merge of two places (ADR-0046 decision 5, ADR-0086): the folded place
 * is a place again, with what the merge moved. Merges into one place are undone
 * last first, and the refusal says which to undo first.
 */
export async function undoPlaceMerge(mergeId: number): Promise<MergeUndone> {
  return postExperiencesMergesByMergeIdUndo(mergeId);
}

/**
 * Separate one kind of a place into a place of its own (ADR-0144): its
 * membership leaves, with the points and works it places, and travellers who
 * marked the place visited are asked which of the two they visited.
 */
export async function separateKind(experienceId: number, kindId: number): Promise<MembershipSeparated> {
  return postExperiencesByIdKindsByKindIdSeparate(experienceId, kindId);
}

/**
 * Undo a separation (ADR-0144 decision 5): the place it made is merged back
 * into the original, the curator's word on the identifier taken back, and the
 * travellers' unanswered questions withdrawn. That merge is undoable like any.
 */
export async function undoSeparation(separationId: number): Promise<SeparationUndone> {
  return postExperiencesSeparationsBySeparationIdUndo(separationId);
}

/**
 * Get curation log for an experience
 */
export async function fetchCurationLog(
  experienceId: number,
): Promise<CurationLog> {
  return getExperiencesByIdCurationLog(experienceId);
}

/**
 * Unassign a manual experience from a region
 */
export async function unassignExperienceFromRegion(
  experienceId: number,
  regionId: number,
): Promise<RegionMembershipResult> {
  return deleteExperiencesByIdAssignByRegionId(experienceId, regionId);
}

/**
 * Remove an experience from a region entirely (any assignment type).
 * Unlike unassign, this works for both auto and manual assignments.
 * The rejection row is kept as a guard against spatial recompute. Says why,
 * from the region act's reasons, with the curator's words (#863).
 */
export async function removeExperienceFromRegion(
  experienceId: number,
  regionId: number,
  why: DeleteExperiencesByIdRemoveFromRegionByRegionIdParams,
): Promise<RegionMembershipResult> {
  return deleteExperiencesByIdRemoveFromRegionByRegionId(experienceId, regionId, why);
}

/** A curator's word on one identifier (#1896): what the dialog may say of it. */
export type IdentifierVerdict = IdentifierVerdictBody['verdict'];

/** The place's identifiers, each with the other places that hold it (#1896). */
export async function fetchPlaceIdentifiers(experienceId: number): Promise<PlaceIdentifiers> {
  return getExperiencesByIdIdentifiers(experienceId);
}

/**
 * Say what an identifier is to this place (#1896): it names it, only refers
 * to it, is not its own, or is the sources' to decide again.
 */
export async function settlePlaceIdentifier(
  experienceId: number,
  body: IdentifierVerdictBody,
): Promise<IdentifierSettled> {
  return postExperiencesByIdIdentifiers(experienceId, body);
}

/** A part's records in its sites, each with the Wikidata item that gives the part its picture (#1944). */
export async function fetchPartItems(experienceId: number): Promise<PartItems> {
  return getExperiencesByIdPartItems(experienceId);
}

/** What a Wikidata item would give a part, before a curator names it as the part's item. */
export async function previewPartItem(experienceId: number, recordId: number, item: string): Promise<PartItemPreview> {
  return getExperiencesByIdPartItemsByRecordIdPreview(experienceId, recordId, { item });
}

/** Name a part's Wikidata item, or take it off with `item` null, as the curator's choice. */
export async function setPartItem(
  experienceId: number, recordId: number, body: { item: string | null; shown: string | null },
): Promise<PartItemSet> {
  return postExperiencesByIdPartItemsByRecordId(experienceId, recordId, body);
}

/** Hand a part's Wikidata item back to the run. */
export async function releasePartItem(experienceId: number, recordId: number, shown: string | null): Promise<PartItemSet> {
  return postExperiencesByIdPartItemsByRecordIdRelease(experienceId, recordId, { shown });
}

/**
 * Answer which side of a border a point place near one is on (#2999): where
 * its point is, its point moved, or the border reported as drawn off there.
 */
export async function answerBorderAsk(experienceId: number, body: BorderAnswerBody): Promise<BorderAnswered> {
  return postExperiencesByIdBorderAsk(experienceId, body);
}

export { getSeriesCandidates };
