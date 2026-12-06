/**
 * Experience Routes
 *
 * Public endpoints for browsing experiences.
 * User visited endpoints are in userRoutes.ts
 */

import { defineRoute } from '../api/route.js';
import {
  AcceptSourceResult,
  AdmissionResult,
  PinQuestionAnswered,
  PlaceIdentifiers,
  IdentifierSettled,
  VisitQuestionAnswered,
  KeptOutOfKind,
  KindAddedToPlace,
  ArrivalAnsweredWithKind,
  PlaceKindStandings,
  AdmissionPins,
  AdmissionPinHandedBack,
  ComponentItemsAnswered,
  PointNamesakesAnswer,
  MergeProposalsAnswered,
  MergeProposalTakenBack,
  CurationLog,
  PointItemTakenBack,
  DeclineHeldResult,
  DeclineSourceResult,
  ExperienceEditResult,
  CommemorationCandidates,
  ExperienceStateResult,
  PlaceCorrected,
  PartRecordStateResult,
  LocationStateResult,
  ManualExperienceCreated,
  MembershipSeparated,
  SeparationUndone,
  MergeUndone,
  NearbyPictures,
  WebsiteChecks, PictureClasses,
  ViewsChosen,
  PublishResult,
  RefuseArrivalResult,
  RefuseContentsResult,
  RegionMembershipResult,
  UnrefuseContentsResult,
  WorkEditResult,
  FindSiteLinks, FindSiteLinkAnswerResult, FindSiteCandidates,
} from '../api/responses/curation.js';
import {
  answerFindSiteLinkRequest, getFindSiteCandidates, getFindSiteLinks,
} from '../controllers/experience/findSiteLinksController.js';
import { PublishWaitingResult } from '../api/responses/admin.js';
import { undoPlaceMerge } from '../controllers/experience/placeMergeController.js';
import { separatePlaceMembership, undoPlaceSeparation } from '../controllers/experience/membershipSeparationController.js';
import { chooseViews } from '../controllers/experience/viewChoiceController.js';
import { answerComponentItems } from '../controllers/experience/componentItemController.js';
import { answerMergeProposals } from '../controllers/experience/mergeProposalController.js';
import { takeBackMergeProposalAnswer } from '../controllers/experience/mergeProposalTakeBackController.js';
import { askNamesakes } from '../controllers/experience/pointNamesakesController.js';
import { searchReviewRegions } from '../controllers/experience/reviewRegionSearchController.js';
import { getReviewQueueMap, getReviewQueueMapNames } from '../controllers/experience/reviewQueueMapController.js';
import { takeBackPointItem } from '../controllers/experience/pointItemTakeBackController.js';
import { getNearbyPictures } from '../controllers/experience/nearbyPicturesController.js';
import { setPartRecordState } from '../controllers/experience/partRecordStateController.js';
import { getWebsiteChecks } from '../controllers/experience/websiteChecksController.js';
import { searchCommemorationSubjects } from '../controllers/experience/commemorationSearch.js';
import { getPictureClasses } from '../controllers/experience/pictureClassesController.js';
import { getRegionTail, getRegionTailCounts } from '../controllers/experience/experienceTailController.js';
import {
  ReviewAnswerResult, ReviewQueue, ReviewQueueMap, ReviewQueueMapNames, ReviewRegionSearchResults, RunSetAside,
} from '../api/responses/reviewQueue.js';
import { CrowdingAnswered, CrowdingGroup, CrowdingPlaceView, ShadowedArrivals } from '../api/responses/crowding.js';
import {
  ExperienceDetail,
  ExperienceKinds,
  WikipediaEditions,
  ExperienceLocationsResponse,
  ExperiencePicture,
  ExperienceSearch,
  ExperiencesByRegionResponse,
  ExperienceTreasuresResponse,
  NewBadgesSeen,
  RegionExperienceCounts,
  RegionTailResponse,
  RegionTailCountsResponse,
  RegionExperienceLocationsResponse,
  RegionGroundsResponse,
  SiteFindsResponse,
} from '../api/responses/experiences.js';
import { WorldPointsResponse } from '../api/responses/worldPoints.js';
import {
  getExperience,
  getExperiencesByRegion,
  getExperienceRegionCounts,
  getRegionExperienceLocations,
  getRegionGrounds,
  listKinds,
  searchExperiences,
  getExperienceLocations,
  getExperiencePicture,
  getExperienceTreasures,
  getSiteFinds,
  getWorldPoints,
  rejectExperience,
  unrejectExperience,
  assignExperienceToRegion,
  unassignExperienceFromRegion,
  removeExperienceFromRegion,
  createManualExperience,
  editExperience,
  getCurationLog,
  getReviewQueue,
  setRunAside,
  bringRunBack,
  setExperienceAdmission,
  answerPinQuestion,
  getPlaceIdentifiers,
  settlePlaceIdentifier,
  answerVisitQuestion,
  keepOutOfKind,
  addPlaceToKind,
  listPlaceKinds,
  listAdmissionPins,
  handBackPin,
  setExperienceState,
  setLocationState,
  correctPlace,
  editWork,
  acceptSourceValue,
  declineSourceValue,
  declineHeldValue,
  publishExperience,
  publishWaiting,
  refuseArrival,
  answerArrivalWithKind,
  refuseContents,
  unrefuseContents,
  answerReviewRows,
  answerCrowding,
  getCrowdingGroup,
  getCrowdingPlace,
  listShadowedArrivals,
  markNewBadgesSeen,
} from '../controllers/experience/index.js';
import { getWikipediaEditions } from '../controllers/experience/wikipediaEditionsController.js';
import { publicReadLimiter, searchLimiter, authenticatedLimiter, pictureHoverLimiter, groundsInViewLimiter } from '../middleware/rateLimiter.js';
import {
  experienceSearchQuerySchema,
  experiencesByRegionQuerySchema,
  regionTailQuerySchema,
  experienceRegionCountsQuerySchema,
  experienceLocationsQuerySchema,
  experiencePictureQuerySchema,
  worldPointsQuerySchema,
  regionLocationsQuerySchema,
  idParamSchema,
  sourceIdParamSchema,
  kindOfPlaceParamSchema,
  separationIdParamSchema,
  mergeIdParamSchema,
  chooseViewsBodySchema,
  answerComponentItemsBodySchema,
  answerMergeProposalsBodySchema,
  mergeProposalParamsSchema,
  reviewQueueQuerySchema,
  reviewQueueMapQuerySchema,
  reviewQueueMapNamesQuerySchema,
  reviewRegionSearchQuerySchema,
  syncLogIdParamSchema,
  experienceAdmissionBodySchema,
  pinQuestionAnswerBodySchema,
  identifierVerdictBodySchema,
  visitQuestionAnswerBodySchema,
  keepOutOfKindBodySchema,
  addToKindBodySchema,
  admissionPinsQuerySchema,
  handBackPinBodySchema,
  refuseArrivalBodySchema,
  arrivalKindBodySchema,
  refuseContentsBodySchema,
  reviewAnswerBodySchema,
  crowdingAnswersBodySchema,
  crowdingGroupQuerySchema,
  crowdingPlaceParamSchema,
  crowdingPlaceQuerySchema,
  shadowedArrivalsQuerySchema,
  newBadgesSeenBodySchema,
  lifecycleStateBodySchema,
  placeStateBodySchema,
  correctPlaceBodySchema,
  editWorkBodySchema,
  workEditParamsSchema,
  locationIdParamSchema,
  takeBackPointItemBodySchema,
  componentRecordParamsSchema,
  acceptSourceBodySchema,
  declineSourceBodySchema,
  declineHeldBodySchema,
  publishExperienceBodySchema,
  regionIdParamSchema,
  idAndRegionIdParamSchema,
  removeFromRegionQuerySchema,
  unassignQuerySchema,
  rejectExperienceBodySchema,
  unrejectExperienceBodySchema,
  assignExperienceBodySchema,
  editExperienceBodySchema,
  commemorationSearchQuerySchema,
  createManualExperienceBodySchema,
  wikipediaEditionsQuerySchema,
  findSiteLinkParamsSchema,
  findSiteLinkAnswerBodySchema,
  findSiteCandidatesQuerySchema,
} from '../types/index.js';
import { regionGroundsQuerySchema } from '../types/regionGroundsSchema.js';

// =============================================================================
// Reads (ADR-0071)
// =============================================================================

export const experienceReadRoutes = [
  // Search experiences (full-text search)
  defineRoute({
    method: 'get', path: '/search', access: 'public', cache: 'shared-revalidate', limiter: searchLimiter,
    summary: 'Search visible experiences by name, with the regions each one opens in',
    query: experienceSearchQuerySchema,
    response: ExperienceSearch,
    handler: searchExperiences,
  }),
  // List the kinds a traveller browses by (#819)
  defineRoute({
    method: 'get', path: '/kinds', access: 'public', cache: 'shared-revalidate', limiter: publicReadLimiter,
    summary: 'List the kinds of place a traveller can browse by, each with how many it offers',
    response: ExperienceKinds,
    handler: listKinds,
  }),
  // Which edition each English article opens in for a reader's languages
  // (#2209). Above `/:id` like the other literal paths.
  defineRoute({
    method: 'get', path: '/wikipedia-editions', access: 'public', cache: 'shared-revalidate', limiter: publicReadLimiter,
    summary: 'Say which Wikipedia edition each English article opens in for a reader\'s languages, first choice first',
    query: wikipediaEditionsQuerySchema,
    response: WikipediaEditions,
    handler: getWikipediaEditions,
  }),
  // The catalogue's places across the whole world, before a region is chosen
  // (#910). Above `/:id`, since a one-segment literal path of the same method
  // must not be read as an id — the order `routerOf` refuses to get wrong.
  //
  // Public, and that is the whole scope of the endpoint rather than an
  // omission: like `/search` and `/:id/finds`, it names only what any reader may
  // open and answers the same to everyone. The curator relaxation of ADR-0025
  // stops at the three by-id reads, so there is no caller-shaped answer here to
  // widen — which is also why this read may be cached and shared.
  defineRoute({
    method: 'get', path: '/points', access: 'public', cache: 'shared-revalidate', limiter: publicReadLimiter,
    summary: 'Get visible places worldwide as map points, optionally by kind and within a box',
    query: worldPointsQuerySchema,
    response: WorldPointsResponse,
    handler: getWorldPoints,
  }),
  // Experience counts per region per kind (the Discover page's tree). `optional`
  // for the world view's own visibility, which an admin bypasses.
  defineRoute({
    method: 'get', path: '/region-counts', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'Count experiences per kind for each region at one level of a world view',
    query: experienceRegionCountsQuerySchema,
    scope: ({ query }) => ({ worldViewId: query.worldViewId }),
    response: RegionExperienceCounts,
    handler: getExperienceRegionCounts,
  }),
  // Experiences by region (`optional`: a curator sees rejected items marked)
  defineRoute({
    method: 'get', path: '/by-region/:regionId', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List a region\'s experiences, subregions included by default; curators in scope see rejected ones',
    params: regionIdParamSchema,
    query: experiencesByRegionQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: ExperiencesByRegionResponse,
    handler: getExperiencesByRegion,
  }),
  // A region's tail: what a crowded city crowds out of its list (ADR-0172),
  // read on its own and ranked. `optional` as the list is.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/tail', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List the places a crowded city crowds out of a region\'s list, the best known first',
    params: regionIdParamSchema,
    query: regionTailQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionTailResponse,
    handler: getRegionTail,
  }),
  // A small view-scoped read for folded tails: no place cards.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/tail-counts', access: 'optional', cache: 'revalidate', limiter: groundsInViewLimiter,
    summary: 'Count shadowed places by kind and type within a map view, without loading their cards',
    params: regionIdParamSchema,
    query: regionGroundsQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionTailCountsResponse,
    handler: getRegionTailCounts,
  }),
  // All locations for all experiences in a region (batch, eliminates N+1)
  defineRoute({
    method: 'get', path: '/by-region/:regionId/locations', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List the pins of every experience in a region and of its places, subregions included by default',
    params: regionIdParamSchema,
    query: regionLocationsQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionExperienceLocationsResponse,
    handler: getRegionExperienceLocations,
  }),
  // The outlines and lines of a region's places in view, from the zoom each is
  // drawn at (ADR-0241): the map asks it as it moves, so a region's read does
  // not carry every outline it holds.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/grounds', access: 'optional', cache: 'revalidate', limiter: groundsInViewLimiter,
    summary: 'List the outlines and lines of a region\'s experiences drawn at a zoom within a box, subregions included by default',
    params: regionIdParamSchema,
    query: regionGroundsQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionGroundsResponse,
    handler: getRegionGrounds,
  }),
  // One experience (`optional`: 404s on a refused row (ADR-0024) and on an
  // unread `pending` row outside a curator/admin's scope (ADR-0025); the id of
  // a place a merge folded into another answers with the surviving place, under
  // its own id (ADR-0046 decision 5, ADR-0086); its
  // regions[] are filtered in the handler on two axes — the world view's own
  // visibility, which only an admin bypasses, and whether the region holds a
  // point of this object that this caller may see (#521), which a curator whose
  // scope reaches the object bypasses too, a manual assignment being exempt)
  defineRoute({
    method: 'get', path: '/:id', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'Get one experience and its regions; a merged place\'s id answers with the place it went into, under that place\'s id; a curator in scope also gets an unread arrival',
    params: idParamSchema,
    response: ExperienceDetail,
    handler: getExperience,
  }),
  // Where a reader finds an experience: its pin and its places' (ADR-0232
  // decision 3). The region it is asked about, when it names one, is held to
  // that region's world view.
  defineRoute({
    method: 'get', path: '/:id/locations', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List the pins of an experience and of its places, marking which lie in a given region',
    params: idParamSchema,
    query: experienceLocationsQuerySchema,
    scope: ({ query }) => (query.regionId === undefined ? undefined : { regionId: query.regionId }),
    response: ExperienceLocationsResponse,
    handler: getExperienceLocations,
  }),
  // One place's picture and its credit, for the world map's hover card once
  // the pointer rests on a pin (#927). Public: it serves only what a reader is
  // offered, and answers everyone the same.
  defineRoute({
    method: 'get', path: '/:id/picture', access: 'public', cache: 'shared-revalidate', limiter: pictureHoverLimiter,
    summary: 'Read one place\'s picture and its credit',
    params: idParamSchema,
    query: experiencePictureQuerySchema,
    response: ExperiencePicture,
    handler: getExperiencePicture,
  }),
  // Treasures (artworks, artifacts) of an experience (`optional`: a curator or
  // admin reaching a gated museum from the queue sees its unread treasures too —
  // see getExperienceTreasures/maySeeUnreadExperience, ADR-0025)
  defineRoute({
    method: 'get', path: '/:id/treasures', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List the works a venue holds; a curator in scope also sees unread ones',
    params: idParamSchema,
    response: ExperienceTreasuresResponse,
    handler: getExperienceTreasures,
  }),
  // The finds dug up at a site and the museums that show them (#894). Public:
  // like /search, it names only what a reader may open and answers the same to
  // everyone, so it is not a caller-shaped read.
  defineRoute({
    method: 'get', path: '/:id/finds', access: 'public', cache: 'shared-revalidate', limiter: publicReadLimiter,
    summary: 'List the finds dug up at an archaeological site and the museums that show them',
    params: idParamSchema,
    response: SiteFindsResponse,
    handler: getSiteFinds,
  }),
];

// =============================================================================
// Curation (ADR-0071): a curator's writes and reads on the catalogue, each
// answered for the caller alone.
// =============================================================================

export const experienceCurationRoutes = [
  // Create a new manual experience (Curator Picks)
  defineRoute({
    method: 'post', path: '/', access: 'curator', cache: 'no-store',
    summary: 'Add a place by hand with one point in a region, published at once',
    status: 201,
    body: createManualExperienceBodySchema,
    response: ManualExperienceCreated,
    handler: createManualExperience,
  }),

  // Reject an experience from a region
  defineRoute({
    method: 'post', path: '/:id/reject', access: 'curator', cache: 'no-store',
    summary: 'Reject an experience from one region, hiding it there, with an optional reason',
    params: idParamSchema,
    body: rejectExperienceBodySchema,
    response: RegionMembershipResult,
    handler: rejectExperience,
  }),

  // Unreject an experience from a region
  defineRoute({
    method: 'post', path: '/:id/unreject', access: 'curator', cache: 'no-store',
    summary: 'Lift an experience\'s rejection from one region',
    params: idParamSchema,
    body: unrejectExperienceBodySchema,
    response: RegionMembershipResult,
    handler: unrejectExperience,
  }),

  // Manually assign an experience to a region
  defineRoute({
    method: 'post', path: '/:id/assign', access: 'curator', cache: 'no-store',
    summary: 'Assign an experience to a region by hand, lifting any rejection there',
    params: idParamSchema,
    body: assignExperienceBodySchema,
    response: RegionMembershipResult,
    handler: assignExperienceToRegion,
  }),

  // Edit an experience's fields (curator)
  defineRoute({
    method: 'patch', path: '/:id/edit', access: 'curator', cache: 'no-store',
    summary: 'Edit an experience\'s name, text, type, tags, picture, links, whom it commemorates or what it depicts, and what it is on the map, kept against later syncs',
    params: idParamSchema,
    body: editExperienceBodySchema,
    response: ExperienceEditResult,
    handler: editExperience,
  }),

  // The people and events a name finds on Wikidata, for the edit's list of whom
  // a place commemorates (#2144). Two outbound requests per search, asked as the
  // curator types, so held to the search ceiling; curator-only, since it asks
  // Wikidata under the product's User-Agent. No `/:id/…` route of its method
  // has `search` as its second segment, so no id can take it.
  defineRoute({
    method: 'get', path: '/commemorates/search', access: 'curator', cache: 'no-store', limiter: searchLimiter,
    summary: 'Find people and events on Wikidata by name, for whom a place commemorates',
    query: commemorationSearchQuerySchema,
    response: CommemorationCandidates,
    handler: searchCommemorationSubjects,
  }),

  // Whether the official websites a review card shows still answer (#2165): an
  // outbound request per website on the card, so rate-limited as an edit is,
  // and in the place's curation scope. The request names the place only; the
  // addresses are the catalogue's own.
  defineRoute({
    method: 'get', path: '/:id/website-checks', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: "Check whether the official websites on a place's review card still answer",
    params: idParamSchema,
    response: WebsiteChecks,
    handler: getWebsiteChecks,
  }),

  // What the pictures a review card shows are (#2192): a photograph, a map, a
  // drawing or a diagram, as Commons states it. One outbound request to Commons
  // per card, so rate-limited as an edit is, and in the place's curation scope.
  // The request names the place only; the pictures are the catalogue's own.
  defineRoute({
    method: 'get', path: '/:id/picture-classes', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: "Say what the pictures on a place's review card are: photographs, maps, drawings or diagrams",
    params: idParamSchema,
    response: PictureClasses,
    handler: getPictureClasses,
  }),

  // Get curation log for an experience
  defineRoute({
    method: 'get', path: '/:id/curation-log', access: 'curator', cache: 'no-store',
    summary: 'Get who curated an experience and how, limited to the regions the caller covers',
    params: idParamSchema,
    response: CurationLog,
    handler: getCurationLog,
  }),

  // Records that the reader has now seen these chips. A POST because it writes:
  // the read that produced the chips stays idempotent, and an impression set by
  // a prefetch or a crawler is not one. No `/:id/…` route of its method and
  // segment count has a parameter where this has `seen`, so no id can take it,
  // and `routerOf` refuses the order that would.
  //
  // Rate-limited as an ordinary authenticated user action — `authenticatedLimiter`
  // is what docs/tech/rate-limiting.md's table gives those, and this is the one
  // endpoint here a client calls on its own initiative rather than in response to a
  // click.
  //
  // Curation routes below carry the same limiter, and the reason differs rather
  // than the presence. This one is limited because an unauthenticated-shaped
  // user action needs a ceiling; most of those are limited despite being
  // `curator` because a branch of theirs does post-commit region placement that
  // costs the same whoever sends it (§ 5), and the set-aside pair is limited as
  // an ordinary curator action, as `docs/tech/rate-limiting.md` says of it. A curation route
  // added here is exempt by default and joins them only if it reaches that kind of
  // work.
  defineRoute({
    method: 'post', path: '/new-badges/seen', access: 'signed-in', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Record that the signed-in reader has seen the New chips on these experiences',
    body: newBadgesSeenBodySchema,
    response: NewBadgesSeen,
    handler: markNewBadgesSeen,
  }),

  // Decisions a sync run cannot make for itself: whether an object the source
  // stopped listing is delisted, destroyed, or was never gone, and whether a
  // value the source proposed should displace a curator's edit.
  // Every admission pin in the caller's scope, or one place's (#1369): read by
  // the review page's list and the place's curation dialog.
  defineRoute({
    method: 'get', path: '/review/pins', access: 'curator', cache: 'no-store',
    summary: 'List the admission pins in the caller\'s scope, or one place\'s',
    query: admissionPinsQuerySchema,
    response: AdmissionPins,
    handler: listAdmissionPins,
  }),
  // The regions a curator may narrow the feed to, found by name across every
  // public world view (#1920): what the Region chip's search field asks.
  defineRoute({
    method: 'get', path: '/review/regions/search', access: 'curator', cache: 'revalidate', limiter: authenticatedLimiter,
    summary: 'Find regions of every public world view by name, to narrow the review feed to one',
    query: reviewRegionSearchQuerySchema,
    response: ReviewRegionSearchResults,
    handler: searchReviewRegions,
  }),
  defineRoute({
    method: 'get', path: '/review/queue', access: 'curator', cache: 'no-store',
    summary: 'List the decisions sync runs left for a curator, within the caller\'s scope',
    query: reviewQueueQuerySchema,
    response: ReviewQueue,
    handler: getReviewQueue,
  }),
  // The same open questions under the same chips, every one with its place's
  // point and no page (#2477): what the review page draws in its map mode.
  defineRoute({
    method: 'get', path: '/review/queue/map', access: 'curator', cache: 'no-store',
    summary: 'List every open review question under the queue\'s filters, grouped by place, with the place\'s point',
    query: reviewQueueMapQuerySchema,
    response: ReviewQueueMap,
    handler: getReviewQueueMap,
  }),
  // The names of the places a short list on that map shows (#2501), which the
  // map's read leaves out: only those the caller has an open question about.
  defineRoute({
    method: 'get', path: '/review/queue/map/names', access: 'curator', cache: 'no-store',
    summary: 'Name the places a short list on the review queue\'s map shows, within the caller\'s scope',
    query: reviewQueueMapNamesQuerySchema,
    response: ReviewQueueMapNames,
    handler: getReviewQueueMapNames,
  }),
  // A curator's own "not now" on a run's whole batch (ADR-0051 decision 4), and
  // the way back — `reviewQueueSetAside.ts` has the reasoning, including why
  // neither needs an object-scope check. Three segments, so `set-aside` cannot
  // be read as an id the way `/:id/state` below could otherwise mistake it for.
  defineRoute({
    method: 'put', path: '/review/set-aside/:syncLogId', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Set a sync run\'s batch of review questions aside for the calling curator',
    params: syncLogIdParamSchema,
    response: RunSetAside,
    handler: setRunAside,
  }),
  defineRoute({
    method: 'delete', path: '/review/set-aside/:syncLogId', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Bring a set-aside sync run\'s review questions back into the calling curator\'s view',
    params: syncLogIdParamSchema,
    response: RunSetAside,
    handler: bringRunBack,
  }),
  // A selection of rows, one answer (#852): the batch form of every single-row
  // answer above and below, answering each object through the writer its own
  // card calls, one transaction and one audit row per object. Rate-limited on
  // § 5's criterion with `publish-waiting`'s force — up to a hundred publishes,
  // and a verdict on a withdrawn point re-places the object after its commit,
  // once per point. Two segments under `review/`, so `/:id/…` cannot take it.
  defineRoute({
    method: 'post', path: '/review/answer', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Give one answer (accept, reject or lost) to a selection of review rows',
    body: reviewAnswerBodySchema,
    response: ReviewAnswerResult,
    handler: answerReviewRows,
  }),
  // A crowded city, judged in one window (#2282, #2358, ADR-0180): a region's
  // places of a kind and type as its page shows them, one place in its own
  // circle, the arrivals the display would shadow, which the queue asks nothing
  // about, and the answers applied together. Under `review/crowding/`, so
  // `/:id/…` cannot take them. The group counts the rule for each of its tail's
  // places, up to a thousand, the circle for each of up to 500 places, and the
  // answers publish or refuse a page of places at most, each re-placed and
  // recounted as it commits: all three are limited on § 5's criterion, as the
  // batch answer is.
  defineRoute({
    method: 'get', path: '/review/crowding/group', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Every place of a kind and type in a region, as its page shows them, best known first, with the rule\'s count and the curator\'s pin',
    query: crowdingGroupQuerySchema,
    response: CrowdingGroup,
    handler: getCrowdingGroup,
  }),
  defineRoute({
    method: 'get', path: '/review/crowding/place/:membershipId', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'A place of a crowded city in its own circle: the places of its type within the radius, and those it is compared with',
    params: crowdingPlaceParamSchema,
    query: crowdingPlaceQuerySchema,
    response: CrowdingPlaceView,
    handler: getCrowdingPlace,
  }),
  defineRoute({
    method: 'get', path: '/review/crowding/arrivals', access: 'curator', cache: 'no-store',
    summary: 'The new arrivals a crowded city would shadow, by region, kind and type, within the caller\'s scope',
    query: shadowedArrivalsQuerySchema,
    response: ShadowedArrivals,
    handler: listShadowedArrivals,
  }),
  defineRoute({
    method: 'post', path: '/review/crowding/answers', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Keep places of a crowded city in the list or in the shadow, refuse them, or hand them back to the rule, together',
    body: crowdingAnswersBodySchema,
    response: CrowdingAnswered,
    handler: answerCrowding,
  }),
  defineRoute({
    method: 'post', path: '/:id/state', access: 'curator', cache: 'no-store',
    summary: 'Record whether an experience is still listed, or take a verdict back',
    params: idParamSchema,
    body: placeStateBodySchema,
    response: ExperienceStateResult,
    handler: setExperienceState,
  }),
  // The same question about one point inside the object (ADR-0026, #541). Three
  // segments, so it cannot collide with `/:id/state` above.
  //
  // Rate-limited where its object-level twin is not, and on the criterion rather than
  // on resemblance (`docs/tech/rate-limiting.md` § 5): an answer that changes what a
  // reader sees re-places the point, in either direction. A withdrawn point holds no
  // `auto` region rows — the run that marked it re-placed the experience, and placement
  // takes offered points only — so revealing one has to place it, and hiding one has to
  // stop it counting toward a region. Either way the call is `placeAfterRelease` after
  // committing, exactly as a publication releasing a withdrawal does, and it costs the
  // same regardless of who sends it.
  defineRoute({
    method: 'post', path: '/locations/:locationId/state', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Record whether one point the source stopped offering is former, lost or a false alarm',
    params: locationIdParamSchema,
    body: lifecycleStateBodySchema,
    response: LocationStateResult,
    handler: setLocationState,
  }),
  // The same verdict on a part's line the list withdrew, asked of the part's
  // record in its whole (ADR-0216, `partRecordStateController.ts`): limited as
  // the point's is, since a part shown or hidden places its whole again.
  defineRoute({
    method: 'post', path: '/:id/part-records/:recordId/state', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: "Record whether a part whose line the list stopped giving is former, lost or a false alarm",
    params: componentRecordParamsSchema,
    body: lifecycleStateBodySchema,
    response: PartRecordStateResult,
    handler: setPartRecordState,
  }),
  // A place's correction: its name, its coordinate, a part's picture and line,
  // each the curator's (`placeCorrectionController.ts`). Rate-limited: it writes
  // a claim and places the experience into regions again after a move — the
  // same shape of work as the verdict above.
  defineRoute({
    method: 'patch', path: '/:id/place', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Correct one place\'s name or coordinates, or a part\'s picture or description, placing it again in regions',
    params: idParamSchema,
    body: correctPlaceBodySchema,
    response: PlaceCorrected,
    handler: correctPlace,
  }),
  // The Commons files geotagged near a place, for a curator picking a part's
  // picture (#1341): an outbound request per ask, so rate-limited as the
  // correction the pick becomes, and in that correction's scope.
  defineRoute({
    method: 'get', path: '/:id/nearby-pictures', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'List the Wikimedia Commons pictures geotagged near one place, nearest first',
    params: idParamSchema,
    response: NearbyPictures,
    handler: getNearbyPictures,
  }),
  // The way back from a confirmed component item (#1317): the item and its
  // claim off the component's record, with what the confirmation wrote, the
  // candidate open again. Under the site the card answered it on, in the
  // confirmation's scope, and rate-limited as the answer is.
  defineRoute({
    method: 'post', path: '/:id/component-items/:recordId/take-back', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Take back the Wikidata item a curator confirmed for a component',
    params: componentRecordParamsSchema,
    body: takeBackPointItemBodySchema,
    response: PointItemTakenBack,
    handler: takeBackPointItem,
  }),

  // A curator's correction to one work of one museum: what it is called, who made
  // it, when. The museum is in the path because a work hangs in more than one and
  // carries no scope of its own — see `workEditController`.
  //
  // No limiter, verified rather than assumed against § 5's criterion: the cost that
  // puts a curator route in the limited table is post-commit placement, and
  // nothing follows this handler's `client.release()` — a work
  // has no coordinate, so nothing it writes can move a pin. That puts it beside
  // `/:id/decline-source` rather than beside its own
  // sibling `/:id/place`, which is limited precisely because a corrected
  // coordinate always re-places the object.
  defineRoute({
    method: 'patch', path: '/:id/works/:treasureId/edit', access: 'curator', cache: 'no-store',
    summary: 'Correct a work\'s name, makers, year or picture, for every venue that holds it',
    params: workEditParamsSchema,
    body: editWorkBodySchema,
    response: WorkEditResult,
    handler: editWork,
  }),
  // Where a find comes from, asked in the place's curation dialog (#2242): the finds a run
  // proposed from their own coordinate and the links a curator confirmed. No
  // limiter on either, by the criterion the works edit above is held to: the
  // answer writes one row and nothing follows the commit — a link moves no pin.
  defineRoute({
    method: 'get', path: '/:id/find-links', access: 'curator', cache: 'no-store',
    summary: 'List the finds proposed as coming from a site, and those linked to it',
    params: idParamSchema,
    response: FindSiteLinks,
    handler: getFindSiteLinks,
  }),
  // The finds a curator may link by hand, by part of a name: a search, so it
  // carries the limiter the card's other curator reads do.
  defineRoute({
    method: 'get', path: '/:id/find-links/candidates', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Search the finds a curator may link to a site by hand',
    params: idParamSchema,
    query: findSiteCandidatesQuerySchema,
    response: FindSiteCandidates,
    handler: getFindSiteCandidates,
  }),
  defineRoute({
    method: 'put', path: '/:id/find-links/:treasureId', access: 'curator', cache: 'no-store',
    summary: 'Confirm or refuse that a find comes from a site, or link one by hand',
    params: findSiteLinkParamsSchema,
    body: findSiteLinkAnswerBodySchema,
    response: FindSiteLinkAnswerResult,
    handler: answerFindSiteLinkRequest,
  }),
  // Rate-limited for the same reason `/:id/publish` below is, and it is the same
  // branch rather than a similar one: overriding a refusal on a gated arrival
  // publishes its contents through the shared `publishContents`, so it can release
  // a deferred withdrawal, and `setExperienceAdmission` then calls
  // `placeAfterAdmissionRelease` → `placeAfterRelease` after its client is
  // released — `assignRegionsForExperiences` once per world view with geometry.
  // Post-commit work that is expensive regardless of who sends it, which is the
  // criterion in `docs/tech/rate-limiting.md` § 5.
  defineRoute({
    method: 'post', path: '/:id/admission', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Confirm or override the rule that refused an experience from its kind',
    params: idParamSchema,
    body: experienceAdmissionBodySchema,
    response: AdmissionResult,
    handler: setExperienceAdmission,
  }),
  // The other answer about a place's admission (#1367): a pin kept, or the
  // rule's verdict written in its place. Limited as the refusal's answer is.
  defineRoute({
    method: 'post', path: '/:id/admission-pin', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Keep a curator\'s admission pin over what a run now says, or let the rule decide',
    params: idParamSchema,
    body: pinQuestionAnswerBodySchema,
    response: PinQuestionAnswered,
    handler: answerPinQuestion,
  }),
  // A place's identifiers and a curator's word on one (#1896, ADR-0143
  // decision 5): read and written in the scope of the place as a whole.
  defineRoute({
    method: 'get', path: '/:id/identifiers', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'A place\'s external identifiers, each with the other places that hold it and the curator\'s word on it',
    params: idParamSchema,
    response: PlaceIdentifiers,
    handler: getPlaceIdentifiers,
  }),
  defineRoute({
    method: 'post', path: '/:id/identifiers', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Say that an identifier names this place, only refers to it, is not its own, or is the sources\' to decide again',
    params: idParamSchema,
    body: identifierVerdictBodySchema,
    response: IdentifierSettled,
    handler: settlePlaceIdentifier,
  }),
  // The answer to a run's question about a place with nothing to see (#1770):
  // a membership row, the question and a log row in one transaction, limited
  // as the pin's answers are.
  defineRoute({
    method: 'post', path: '/:id/visit-question', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Keep a place a run asked about as one with nothing to see, or refuse it from its kind',
    params: idParamSchema,
    body: visitQuestionAnswerBodySchema,
    response: VisitQuestionAnswered,
    handler: answerVisitQuestion,
  }),
  // A curator's word on one kind of a place from the place's own card (#2022):
  // where each kind stands, and taking a published place out of one, with no
  // question asked. The refusal writes a membership row and a log row in one
  // transaction, limited as the visit question's refusal is.
  defineRoute({
    method: 'get', path: '/:id/kinds', access: 'curator', cache: 'no-store',
    summary: 'List every kind a place belongs to and where it stands, for the curator\'s card',
    params: idParamSchema,
    response: PlaceKindStandings,
    handler: listPlaceKinds,
  }),
  defineRoute({
    method: 'post', path: '/:id/keep-out', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take a published place out of one of its kinds; put it back with the admission override',
    params: idParamSchema,
    body: keepOutOfKindBodySchema,
    response: KeptOutOfKind,
    handler: keepOutOfKind,
  }),
  // And putting a place into a kind no run offers it in (#2035): a membership
  // row and a log row in one transaction, limited as the refusal is.
  defineRoute({
    method: 'post', path: '/:id/kinds', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Put a place into a kind no run offers it in; take it out again with keep-out',
    params: idParamSchema,
    body: addToKindBodySchema,
    response: KindAddedToPlace,
    handler: addPlaceToKind,
  }),
  // Hand back a pin with no question asked (#1369): one membership row and one
  // log row in one transaction, limited as the pin's other answers are.
  defineRoute({
    method: 'post', path: '/:id/admission-pin/hand-back', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Hand back a curator\'s admission pin, leaving the row to the next run of its source',
    params: idParamSchema,
    body: handBackPinBodySchema,
    response: AdmissionPinHandedBack,
    handler: handBackPin,
  }),
  // Joined the limited set when accepting a coordinate stopped being a pure claim
  // release: it puts the object's pin back on the source's coordinate, and a pin
  // that moves is a region fact, so this too reaches `placeAfterRelease` after its
  // client is released — the same post-commit sweep as the three routes above.
  defineRoute({
    method: 'post', path: '/:id/accept-source', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Accept the source\'s proposed values for fields a curator had edited, releasing the edits',
    params: idParamSchema,
    body: acceptSourceBodySchema,
    response: AcceptSourceResult,
    handler: acceptSourceValue,
  }),
  // The other answer to the same card, and exempt on the criterion rather than by
  // resemblance to its opposite: that one stopped being exempt when accepting a
  // coordinate started moving a pin. This one writes one small row inside one
  // transaction and schedules no post-commit work at all — it does not even touch
  // the experience, because the value it refuses had already won every run.
  defineRoute({
    method: 'post', path: '/:id/decline-source', access: 'curator', cache: 'no-store',
    summary: 'Refuse the source\'s proposed values for curator-edited fields, keeping the edits',
    params: idParamSchema,
    body: declineSourceBodySchema,
    response: DeclineSourceResult,
    handler: declineSourceValue,
  }),
  // The same answer one gate over (#722): "not this" to a value the source's gate
  // held, rather than to one a curator had claimed. Limited on the criterion the
  // line above states, since ADR-0083: refusing the object's held coordinate turns
  // down the unread point that is the same move, and a refused point is re-placed
  // through `placeAfterRelease` after the commit, as `/:id/publish` re-places.
  defineRoute({
    method: 'post', path: '/:id/decline-held', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Refuse named fields or parts of a change a gated run held back, writing none of it',
    params: idParamSchema,
    body: declineHeldBodySchema,
    response: DeclineHeldResult,
    handler: declineHeldValue,
  }),

  // Which source's name, subtitle, picture, point or article a place shows where two
  // data sources describe it differently (#1246), in the scope of every source
  // the place's views come from.
  defineRoute({
    method: 'post', path: '/:id/choose-views', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Choose which source\'s view of each disputed field a place shows, or keep what it shows',
    params: idParamSchema,
    body: chooseViewsBodySchema,
    response: ViewsChosen,
    handler: chooseViews,
  }),
  // Which Wikidata items a serial site's components are, where no item records
  // their reference and the finder proposed candidates (#1272): confirmed ones
  // are recorded on the components' records as the curator's choice,
  // turned-down ones never come back.
  defineRoute({
    method: 'post', path: '/:id/component-items', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Confirm or turn down the candidate Wikidata items proposed for a site's components",
    params: idParamSchema,
    body: answerComponentItemsBodySchema,
    response: ComponentItemsAnswered,
    handler: answerComponentItems,
  }),
  // Two near places with similar names (#1249, ADR-0046 decisions 2 to 4):
  // one place runs the merge into this one, two places keeps the pair apart
  // for good, part of records which is the part and merges nothing.
  defineRoute({
    method: 'post', path: '/:id/merge-proposals', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Answer whether near places with similar names are one place, two places or one part of the other',
    params: idParamSchema,
    body: answerMergeProposalsBodySchema,
    response: MergeProposalsAnswered,
    handler: answerMergeProposals,
  }),
  // The way back from a pair's *part of* or *two places* (#1991), the pass's
  // answer from Wikidata or a curator's: the pair is open again, and never
  // answered from Wikidata again. In the answer's scope, and rate-limited as it is.
  defineRoute({
    method: 'post', path: '/:id/merge-proposals/:proposalId/take-back', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Take back a near pair\'s part-of or two-places answer, opening the pair again',
    params: mergeProposalParamsSchema,
    response: MergeProposalTakenBack,
    handler: takeBackMergeProposalAnswer,
  }),
  // A rough component's namesakes asked of the full OpenStreetMap from the card
  // (#2243): a live question to the public Overpass instances, limited as the
  // card's other live reads are.
  defineRoute({
    method: 'post', path: '/:id/point-namesakes/:recordId', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Ask OpenStreetMap for the objects named like a roughly placed component, once per component',
    params: componentRecordParamsSchema,
    response: PointNamesakesAnswer,
    handler: askNamesakes,
  }),

  // The no that the two gated kinds without one lacked (#852, ADR-0053): keeping
  // out an object nobody has passed, and turning down the unread points and works
  // under one readers already see. The two part on the criterion the line above
  // states. Refusing an arrival writes one membership row inside one transaction,
  // touches nothing a reader sees — the row was hidden already — and schedules
  // nothing after the commit, so it is exempt. Refusing contents is limited, for
  // the branch `/:id/publish` is limited for: a refused point counts toward no
  // region any more, so the object is re-placed into every world view with
  // geometry after the commit.
  defineRoute({
    method: 'post', path: '/:id/refuse-arrival', access: 'curator', cache: 'no-store',
    summary: 'Keep out an unread arrival from a gated source, so readers never see it',
    params: idParamSchema,
    body: refuseArrivalBodySchema,
    response: RefuseArrivalResult,
    handler: refuseArrival,
  }),
  // The arrival's third answer (#2213): the kind it belongs in instead. Two
  // membership rows and two log rows in one transaction, and, where the place
  // also stays, the arrival's publish after it — limited as the add is.
  defineRoute({
    method: 'post', path: '/:id/arrival-kind', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Answer an arrival with the kind it belongs in instead, keeping it in its own kind or not',
    params: idParamSchema,
    body: arrivalKindBodySchema,
    response: ArrivalAnsweredWithKind,
    handler: answerArrivalWithKind,
  }),
  defineRoute({
    method: 'post', path: '/:id/refuse-contents', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Turn down the unread points and works of a visible experience, named ones or all',
    params: idParamSchema,
    body: refuseContentsBodySchema,
    response: RefuseContentsResult,
    handler: refuseContents,
  }),

  // The way back from the second of those (#859), which ADR-0053 left as its own
  // follow-up. The same body names the same rows — the ids of the points and works,
  // or neither for all of them — so it is validated by the same schema rather than
  // a copy that could drift from it. Limited for the reason its opposite is: a point
  // asked about again counts toward its regions once more, so the object is
  // re-placed after the commit.
  defineRoute({
    method: 'post', path: '/:id/unrefuse-contents', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Return turned-down points and works of an experience to review, named ones or all',
    params: idParamSchema,
    body: refuseContentsBodySchema,
    response: UnrefuseContentsResult,
    handler: unrefuseContents,
  }),

  // Release everything one source is holding (ADR-0025 decision 5, and
  // `docs/tech/experiences.md` § "Turning a source's gate on, and letting it go").
  // The batch form of `/:id/publish` below, and rate-limited for the same reason with
  // more force: it runs that transaction once per waiting object and can reach the
  // post-commit placement on any of them.
  //
  // Mounted under `sources/` rather than `:id/` so it cannot be read as an
  // action on one experience. Its position among the `:id` routes is free, and
  // that is worth stating because the obvious guess is wrong. Two `:id` routes are
  // three segments like this one — `/:id/assign/:regionId` and
  // `/:id/remove-from-region/:regionId` — but both are `DELETE`, and Express matches
  // per method, so no `POST` sibling can capture `sources` as an id. Even a future
  // `POST /:id/assign/:regionId` would not: its middle segment is a literal, and
  // `publish-waiting` is not `assign`. What would collide is a `POST /:id/:action/:x`
  // with a parameter in the middle, and there is none.
  // Undo a merge of two places (ADR-0086), from the place that stayed. Under
  // `merges/` for the reason `sources/` is above: no `:id` route reads it.
  defineRoute({
    method: 'post', path: '/merges/:mergeId/undo', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Undo a merge of two places: what it moved goes back, and the folded place is a place again',
    params: mergeIdParamSchema,
    response: MergeUndone,
    handler: undoPlaceMerge,
  }),
  // Separate one kind's membership of a place into a place of its own (ADR-0144):
  // the way back from a merge or a join on arrival that an item misled.
  defineRoute({
    method: 'post', path: '/:id/kinds/:kindId/separate', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Separate one kind\'s membership of a place into a place of its own, with the points and works it places',
    params: kindOfPlaceParamSchema,
    response: MembershipSeparated,
    handler: separatePlaceMembership,
  }),
  // Undo a separation by merging the two again (ADR-0144 decision 4). Under
  // `separations/` for the reason `merges/` is: no `:id` route reads it.
  defineRoute({
    method: 'post', path: '/separations/:separationId/undo', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Undo a separation: the place it made is merged back into the original',
    params: separationIdParamSchema,
    response: SeparationUndone,
    handler: undoPlaceSeparation,
  }),
  defineRoute({
    method: 'post', path: '/sources/:sourceId/publish-waiting', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Publish everything one source has waiting, per experience, within the caller\'s scope',
    params: sourceIdParamSchema,
    response: PublishWaitingResult,
    handler: publishWaiting,
  }),

  // The other half of what a gated source leaves open (ADR-0025): whether a
  // reader may see an unread row at all, its unread points and works, and the
  // content proposal a run made against a row that was already visible. Not the only
  // writer that moves a row off `pending`, and never was: `/:id/admission` has done it
  // since ADR-0025 § 4.5 — overriding a refusal on an unread arrival marks it read —
  // and `publish-waiting` above now does it per object for a whole source. Still the
  // only one that clears `pending_change_sync_log_id` in answer to a person, because
  // the batch deliberately leaves held proposals for the card that can show them and
  // an admission override does not touch the pointer.
  //
  // Rate-limited, like `/:id/admission` above and unlike the curator routes that
  // end at their commit, and the reason is this repo's own criterion rather than an
  // analyser's: `docs/tech/rate-limiting.md` § 5 exempts curator routes because the
  // *attack* surface needs a compromised account, and says the exemption stops
  // applying when a request is expensive to the system regardless of who sends it.
  // This one can be: where a publish releases a deferred withdrawal it re-places
  // the object into every world view with geometry after committing, deleting and
  // reinserting region rows. The rule is the branch, not the endpoint — which is
  // why the override shares it.
  //
  // `authenticatedLimiter` (60/min) rather than `expensiveAdminLimiter` (5/min)
  // because the expensive branch fires only for a moved point while the ordinary
  // publish is one transaction, and a curator works a queue in batches — the first
  // gated round is about 18 arrivals. Five a minute would answer 429 in the middle
  // of the work this whole stage exists to make possible; sixty bounds a runaway
  // client without a person ever noticing it.
  defineRoute({
    method: 'post', path: '/:id/publish', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Publish one experience, its unread points and works, or its held changes, whole or in part',
    params: idParamSchema,
    body: publishExperienceBodySchema,
    response: PublishResult,
    handler: publishExperience,
  }),

  // Unassign an experience from a region (manual only)
  defineRoute({
    method: 'delete', path: '/:id/assign/:regionId', access: 'curator', cache: 'no-store',
    summary: 'Undo a hand-made assignment of an experience to a region',
    params: idAndRegionIdParamSchema,
    query: unassignQuerySchema,
    response: RegionMembershipResult,
    handler: unassignExperienceFromRegion,
  }),

  // Remove an experience from a region entirely (any assignment type, keeps rejection as guard)
  defineRoute({
    method: 'delete', path: '/:id/remove-from-region/:regionId', access: 'curator', cache: 'no-store',
    summary: 'Remove an experience from a region however it was placed, keeping any rejection',
    params: idAndRegionIdParamSchema,
    query: removeFromRegionQuerySchema,
    response: RegionMembershipResult,
    handler: removeExperienceFromRegion,
  }),
];
