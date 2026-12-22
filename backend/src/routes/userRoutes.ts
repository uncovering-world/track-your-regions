/**
 * User Routes — the signed-in reader's own account and records, mounted at
 * /api/users (ADR-0071).
 *
 * Every route is the caller's own data: `signed-in`, `no-store`, and limited as
 * an ordinary authenticated user action (`authenticatedLimiter`), the two
 * downloads of everything the caller recorded more strictly
 * (`dataExportLimiter`, `docs/tech/rate-limiting.md`). The limiter is on each
 * declared route, so a path under /api/users that no route declares is a plain
 * 404 that runs no handler and passes no limiter.
 */

import { CSV, defineRoute } from '../api/route.js';
import { MyAccount, MyPreferences } from '../api/responses/auth.js';
import { MyExport } from '../api/responses/myExport.js';
import { PastRegionListResponse, RegionExperienceCounts } from '../api/responses/experiences.js';
import {
  ExperienceVisitMarked,
  ExperienceVisitUnmarked,
  MovedRegionVisitAnswered,
  MovedRegionVisits,
  PlacesMarked,
  PlacesUnmarked,
  PlaceSides,
  RegionVisitMarked,
  RegionVisitStates,
  RegionVisitUnmarked,
  TreasureViewMarked,
  TreasureViewUnmarked,
  TripRemoved,
  TripSaved,
  TripsDated,
  ViewedTreasureIds,
  VisitedExperienceIds,
  VisitsRestored,
  VisitTrips,
} from '../api/responses/visited.js';
import { authenticatedLimiter, dataExportLimiter } from '../middleware/rateLimiter.js';
import {
  regionIdParamSchema,
  movedRegionVisitAnswerBodySchema,
  placeSideBodySchema,
  worldViewIdParamSchema,
  experienceIdParamSchema,
  treasureIdParamSchema,
  markTreasureViewedBodySchema,
  visitedRegionBodySchema,
  markVisitedBodySchema,
  visitedIdsQuerySchema,
  viewedTreasureIdsQuerySchema,
  markAllPlacesQuerySchema,
  myPreferencesBodySchema,
} from '../types/index.js';
import { getMyAccount } from '../controllers/user/myAccount.js';
import { getMyExport, getMyExportCsv } from '../controllers/user/myExport.js';
import { getMyPreferences, setMyPreferences } from '../controllers/user/myPreferences.js';
import {
  answerMovedRegionVisit,
  answerPlaceSide,
  getMovedRegionVisits,
  getPlaceSides,
  getRegionVisitStates,
  markRegionVisited,
  unmarkRegionVisited,
} from '../controllers/user/visitedRegions.js';
import {
  markVisited,
  unmarkVisited,
  getVisitedIds,
  markPlacesVisited,
  unmarkPlacesVisited,
  getViewedTreasureIds,
  markTreasureViewed,
  unmarkTreasureViewed,
} from '../controllers/experience/index.js';
import {
  addRegionTrip, addTrip, addTrips, addWorkTrip, changeTrip, changeTrips, getRegionTrips, getTrips, getWorkTrips,
  removeTrip, restoreTrip, restoreVisits,
} from '../controllers/experience/tripController.js';
import {
  addTripsBodySchema, changeTripsBodySchema, restoreTripBodySchema, restoreVisitsBodySchema, tripDateBodySchema,
  tripIdParamSchema, workTripBodySchema,
} from '../types/trips.js';
import { pastRegionCountsBodySchema, pastRegionListBodySchema } from '../types/pastLists.js';
import { getPastRegionCounts, getPastRegionList } from '../controllers/experience/pastListController.js';

/** The fields every route here shares: the caller's own data. */
const OWN = { access: 'signed-in', cache: 'no-store', limiter: authenticatedLimiter } as const;

export const userRoutes = [
  // The caller's account (includes curatorScopes for curators and admins)
  defineRoute({
    ...OWN, method: 'get', path: '/me',
    summary: 'Get the signed-in account, with its curator scopes for a curator or an admin',
    response: MyAccount,
    handler: getMyAccount,
  }),

  // The caller's own choices: the maps app places open in (#1604)
  defineRoute({
    ...OWN, method: 'get', path: '/me/preferences',
    summary: 'Get what the signed-in visitor has chosen for themselves',
    response: MyPreferences,
    handler: getMyPreferences,
  }),
  defineRoute({
    ...OWN, method: 'put', path: '/me/preferences',
    summary: 'Save what the signed-in visitor chooses for themselves',
    body: myPreferencesBodySchema,
    response: MyPreferences,
    handler: setMyPreferences,
  }),

  // Everything the caller owns, to keep (#591)
  defineRoute({
    ...OWN, limiter: dataExportLimiter, method: 'get', path: '/me/export',
    summary: 'Download everything the caller recorded, by name: their account, settings, visits, trips, notes and the regions these paint',
    response: MyExport,
    handler: getMyExport,
  }),
  defineRoute({
    ...OWN, limiter: dataExportLimiter, method: 'get', path: '/me/export/csv',
    summary: 'Download the caller\'s visits as a table for a spreadsheet, one row a tick',
    response: CSV,
    handler: getMyExportCsv,
  }),

  // =============================================================================
  // Visited Regions
  // =============================================================================

  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-regions/by-world-view/:worldViewId',
    summary: 'List how each region of one world view reads visited for the caller, counted or somewhere in, with their own tick on it',
    params: worldViewIdParamSchema,
    // The state reads ticks made in other views into this one: a hidden view's regions are named to an admin only.
    scope: ({ params }) => ({ worldViewId: params.worldViewId }),
    response: RegionVisitStates,
    handler: getRegionVisitStates,
  }),
  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-regions/by-world-view/:worldViewId/sides',
    summary: 'List the caller\'s places whose ground lies on two or more regions of one world view, with those regions and whether a side is said',
    params: worldViewIdParamSchema,
    // Read from the same ground as the visited state, ticks in other views included: a hidden view is named to an admin only.
    scope: ({ params }) => ({ worldViewId: params.worldViewId }),
    response: PlaceSides,
    handler: getPlaceSides,
  }),
  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-regions/moved',
    summary: 'List the caller\'s region ticks that an edit of a world view moved and asks about, with the regions offered',
    response: MovedRegionVisits,
    handler: getMovedRegionVisits,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-regions/:regionId/moved-answer',
    summary: 'Answer a moved region tick: give the offered regions chosen a visit with its note and trips, or leave it where it is',
    params: regionIdParamSchema,
    body: movedRegionVisitAnswerBodySchema,
    response: MovedRegionVisitAnswered,
    handler: answerMovedRegionVisit,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-regions/:regionId',
    summary: 'Mark a region visited, or refresh the mark and replace its notes when given; a region not on the map yet is refused',
    params: regionIdParamSchema,
    body: visitedRegionBodySchema,
    // A first tick answers the region's name and anchor: a hidden view's region is ticked and named to an admin only.
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionVisitMarked,
    handler: markRegionVisited,
  }),
  defineRoute({
    ...OWN, method: 'delete', path: '/me/visited-regions/:regionId',
    summary: 'Remove the visited mark from a region, with its trips, answering what was removed for its Undo',
    params: regionIdParamSchema,
    response: RegionVisitUnmarked,
    handler: unmarkRegionVisited,
  }),

  // =============================================================================
  // Visited Experiences
  // =============================================================================

  // Just the ids of visited experiences, for quick lookup
  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-experiences/ids',
    summary: 'List the ids of experiences the caller has visited, optionally of one kind',
    query: visitedIdsQuerySchema,
    response: VisitedExperienceIds,
    handler: getVisitedIds,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-experiences/:experienceId',
    summary: 'Mark an experience visited, with optional notes and rating',
    params: experienceIdParamSchema,
    body: markVisitedBodySchema,
    response: ExperienceVisitMarked,
    handler: markVisited,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-experiences/:experienceId/side',
    summary: 'Say which side of a visited place in two or more regions the caller was on: a tick on that region, refused for a region the place does not lie in',
    params: experienceIdParamSchema,
    body: placeSideBodySchema,
    // Whether a region is a side reads its view's placement: a hidden view's region answers 404, as the read does.
    scope: ({ body }) => ({ regionId: body.regionId }),
    response: RegionVisitMarked,
    handler: answerPlaceSide,
  }),
  defineRoute({
    ...OWN, method: 'delete', path: '/me/visited-experiences/:experienceId',
    summary: 'Remove the visited mark from an experience, keeping its places\' visits',
    params: experienceIdParamSchema,
    response: ExperienceVisitUnmarked,
    handler: unmarkVisited,
  }),
  // Every place an experience shows, or only those in one region: its own
  // pin and its leaves' (ADR-0232 decision 3)
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-experiences/:experienceId/places',
    summary: 'Mark every place an experience shows visited, or only those in one region',
    params: experienceIdParamSchema,
    query: markAllPlacesQuerySchema,
    response: PlacesMarked,
    handler: markPlacesVisited,
  }),
  defineRoute({
    ...OWN, method: 'delete', path: '/me/visited-experiences/:experienceId/places',
    summary: 'Unmark every place an experience shows, or only those in one region',
    params: experienceIdParamSchema,
    query: markAllPlacesQuerySchema,
    response: PlacesUnmarked,
    handler: unmarkPlacesVisited,
  }),

  // =============================================================================
  // A visit's trips, each with an approximate date (#2120, ADR-0202): the
  // traveller's own data, never in a reader-facing read
  // =============================================================================

  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-experiences/:experienceId/trips',
    summary: 'List the caller\'s trips to a place, newest first',
    params: experienceIdParamSchema,
    response: VisitTrips,
    handler: getTrips,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-experiences/:experienceId/trips',
    summary: 'Add a trip to a place, with its approximate date, ticking the place where it was not',
    params: experienceIdParamSchema,
    body: tripDateBodySchema,
    response: TripSaved,
    handler: addTrip,
  }),
  defineRoute({
    ...OWN, method: 'get', path: '/me/viewed-treasures/:treasureId/trips',
    summary: 'List the caller\'s trips to see a work, newest first',
    params: treasureIdParamSchema,
    response: VisitTrips,
    handler: getWorkTrips,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/viewed-treasures/:treasureId/trips',
    summary: 'Add a trip to a work the caller has seen, naming the venue it was seen at',
    params: treasureIdParamSchema,
    body: workTripBodySchema,
    response: TripSaved,
    handler: addWorkTrip,
  }),
  defineRoute({
    ...OWN, method: 'get', path: '/me/visited-regions/:regionId/trips',
    summary: 'List the caller\'s trips in a region they marked visited, newest first',
    params: regionIdParamSchema,
    response: VisitTrips,
    handler: getRegionTrips,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visited-regions/:regionId/trips',
    summary: 'Add a trip to a region the caller has marked visited, with its approximate date',
    params: regionIdParamSchema,
    body: tripDateBodySchema,
    response: TripSaved,
    handler: addRegionTrip,
  }),
  defineRoute({
    ...OWN, method: 'patch', path: '/me/trips/:tripId',
    summary: 'Change the date of one of the caller\'s trips',
    params: tripIdParamSchema,
    body: tripDateBodySchema,
    response: TripSaved,
    handler: changeTrip,
  }),
  defineRoute({
    ...OWN, method: 'delete', path: '/me/trips/:tripId',
    summary: 'Remove one of the caller\'s trips; the visit stays',
    params: tripIdParamSchema,
    response: TripRemoved,
    handler: removeTrip,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/trips',
    summary: 'Add one trip with one date under each of several of the caller\'s visits, places, works and regions: the date offered after a tick',
    body: addTripsBodySchema,
    response: TripsDated,
    handler: addTrips,
  }),
  defineRoute({
    ...OWN, method: 'put', path: '/me/trips',
    summary: 'Give several of the caller\'s trips new dates at once, a trip with a `from` only while it still holds that date',
    body: changeTripsBodySchema,
    response: TripsDated,
    handler: changeTrips,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/trips/restore',
    summary: 'Put back one trip a removal took, with the date it held, under the caller\'s visit: the removal\'s Undo, flagged where the date no longer fits',
    body: restoreTripBodySchema,
    response: TripSaved,
    handler: restoreTrip,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/visits/restore',
    summary: 'Put back visits an untick removed, each with its trips: the untick\'s Undo',
    body: restoreVisitsBodySchema,
    response: VisitsRestored,
    handler: restoreVisits,
  }),

  // =============================================================================
  // Viewed Treasures (artwork "seen" tracking)
  // =============================================================================

  defineRoute({
    ...OWN, method: 'get', path: '/me/viewed-treasures/ids',
    summary: 'List the ids of works the caller has viewed, optionally at one venue',
    query: viewedTreasureIdsQuerySchema,
    response: ViewedTreasureIds,
    handler: getViewedTreasureIds,
  }),
  // Mark a treasure viewed (auto-marks the venue it was seen in as visited)
  defineRoute({
    ...OWN, method: 'post', path: '/me/viewed-treasures/:treasureId',
    summary: 'Mark a work viewed; naming its venue also marks the venue visited',
    params: treasureIdParamSchema,
    body: markTreasureViewedBodySchema,
    response: TreasureViewMarked,
    handler: markTreasureViewed,
  }),
  // Unmark a treasure viewed (does NOT unvisit the venue)
  defineRoute({
    ...OWN, method: 'delete', path: '/me/viewed-treasures/:treasureId',
    summary: 'Remove the viewed mark from a work, with its trips, answering what was removed for its Undo; its venue stays visited',
    params: treasureIdParamSchema,
    response: TreasureViewUnmarked,
    handler: unmarkTreasureViewed,
  }),
  // The catalogue as of a past year (#2653, ADR-0217 decision 6): a read, sent
  // as a POST so the year, the traveller's own, travels in the body and never
  // in an address or a shared cache.
  defineRoute({
    ...OWN, method: 'post', path: '/me/past-lists/regions/:regionId',
    summary: "Read a region's list, its count and its kinds' sections as of a past year",
    params: regionIdParamSchema,
    body: pastRegionListBodySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: PastRegionListResponse,
    handler: getPastRegionList,
  }),
  defineRoute({
    ...OWN, method: 'post', path: '/me/past-lists/region-counts',
    summary: "Read one level of a world view's tree counts as of a past year",
    body: pastRegionCountsBodySchema,
    scope: ({ body }) => ({ worldViewId: body.worldViewId }),
    response: RegionExperienceCounts,
    handler: getPastRegionCounts,
  }),
];

