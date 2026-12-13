/**
 * Visits API client
 *
 * A reader's own record: the regions, objects and places they have been to, the
 * works they have seen, and how far through an object they are. Every call is
 * the signed-in reader's, under `/api/users/me/`.
 */

import type {
  ExperienceVisitMarked, ExperienceVisitUnmarked, MovedRegionVisitAnswered, MovedRegionVisits, PlaceSides, PlacesMarked, PlacesUnmarked, RegionVisitMarked, RegionVisitStates,
  RegionVisitUnmarked, TreasureViewMarked, TreasureViewUnmarked, ViewedTreasureIds, VisitedExperienceIds,
} from './client.generated';
import {
  deleteUsersMeViewedTreasuresByTreasureId, deleteUsersMeVisitedExperiencesByExperienceId,
  deleteUsersMeVisitedExperiencesByExperienceIdPlaces, deleteUsersMeVisitedRegionsByRegionId,
  getUsersMeViewedTreasuresIds, getUsersMeVisitedExperiencesIds, getUsersMeVisitedRegionsByWorldViewByWorldViewId,
  getUsersMeVisitedRegionsByWorldViewByWorldViewIdSides, getUsersMeVisitedRegionsMoved, postUsersMeViewedTreasuresByTreasureId,
  postUsersMeVisitedRegionsByRegionIdMovedAnswer, postUsersMeVisitedExperiencesByExperienceId,
  postUsersMeVisitedExperiencesByExperienceIdPlaces, postUsersMeVisitedExperiencesByExperienceIdSide,
  postUsersMeVisitedRegionsByRegionId,
} from './client.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  ExperienceVisitMarked, ExperienceVisitUnmarked, MovedRegionVisit, MovedRegionVisitAnswered, MovedRegionVisits, PlaceSidesItem, PlacesMarked, PlacesUnmarked, RegionVisitMarked, RegionVisitState,
  RegionVisitStates, RegionVisitUnmarked, TreasureViewMarked, TreasureViewUnmarked, ViewedTreasureIds, VisitedExperienceIds,
} from './client.generated';

// =============================================================================
// Regions
// =============================================================================

/**
 * How each region of one world view reads visited for the reader, counted or
 * somewhere in, with the reader's own tick where one is on it (ADR-0219
 * decision 9).
 */
export async function fetchVisitedRegionsByWorldView(worldViewId: number): Promise<RegionVisitStates> {
  return getUsersMeVisitedRegionsByWorldViewByWorldViewId(worldViewId);
}

/** Mark a region as visited: refused, in words, for a region not on the map yet. */
export async function markRegionVisited(regionId: number, notes?: string): Promise<RegionVisitMarked> {
  return postUsersMeVisitedRegionsByRegionId(regionId, { notes });
}

/** Unmark a region as visited: the answer carries the visit removed, with its trips, for its Undo. */
export async function unmarkRegionVisited(regionId: number): Promise<RegionVisitUnmarked> {
  return deleteUsersMeVisitedRegionsByRegionId(regionId);
}

/**
 * The reader's ticks an edit of a world view moved and asks about: "Tuscany
 * was divided in three. Which were you in?" (ADR-0219 decision 6).
 */
export async function fetchMovedRegionVisits(): Promise<MovedRegionVisits> {
  return getUsersMeVisitedRegionsMoved();
}

/**
 * Answer a moved tick, now on `regionId`: the offered regions the reader was
 * in each get a visit with its note and trips; none leaves it where it is.
 */
export async function answerMovedRegionVisit(regionId: number, regionIds: number[]): Promise<MovedRegionVisitAnswered> {
  return postUsersMeVisitedRegionsByRegionIdMovedAnswer(regionId, { regionIds });
}

/**
 * The reader's places whose ground lies on two or more regions of one world
 * view, each with those regions, its sides, and whether one is said:
 * "Øresund Bridge: Hovedstaden or Skåne?" (ADR-0219 decision 5).
 */
export async function fetchPlaceSides(worldViewId: number): Promise<PlaceSides> {
  return getUsersMeVisitedRegionsByWorldViewByWorldViewIdSides(worldViewId);
}

/**
 * Say which side of the place `experienceId` the reader was on: a tick on the
 * region `regionId`, answered as a region's tick is. Refused, in words, for a
 * region the place does not lie in.
 */
export async function answerPlaceSide(experienceId: number, regionId: number): Promise<RegionVisitMarked> {
  return postUsersMeVisitedExperiencesByExperienceIdSide(experienceId, { regionId });
}

// =============================================================================
// Objects
// =============================================================================

/** The objects the reader has marked visited, optionally of one kind. */
export async function fetchVisitedExperienceIds(kindId?: number): Promise<VisitedExperienceIds> {
  return getUsersMeVisitedExperiencesIds(kindId ? { kindId } : undefined);
}

/** Mark an object as visited, or renew its visit. */
export async function markExperienceVisited(experienceId: number): Promise<ExperienceVisitMarked> {
  return postUsersMeVisitedExperiencesByExperienceId(experienceId, {});
}

/** Unmark an object as visited. */
export async function unmarkExperienceVisited(experienceId: number): Promise<ExperienceVisitUnmarked> {
  return deleteUsersMeVisitedExperiencesByExperienceId(experienceId);
}

// =============================================================================
// Every place of an object
// =============================================================================

/**
 * Mark every place an object shows as visited, its own and its parts', or only
 * those in a region: each is a visit on the place (ADR-0232 decision 3).
 */
export async function markPlacesVisited(experienceId: number, regionId?: number): Promise<PlacesMarked> {
  return postUsersMeVisitedExperiencesByExperienceIdPlaces(experienceId, regionId ? { regionId } : undefined);
}

/** Unmark every place an object shows, or only those in a region. */
export async function unmarkPlacesVisited(experienceId: number, regionId?: number): Promise<PlacesUnmarked> {
  return deleteUsersMeVisitedExperiencesByExperienceIdPlaces(experienceId, regionId ? { regionId } : undefined);
}

// =============================================================================
// Works
// =============================================================================

/** The works the reader has marked seen, optionally of one museum. */
export async function fetchViewedTreasureIds(experienceId?: number): Promise<ViewedTreasureIds> {
  return getUsersMeViewedTreasuresIds(experienceId ? { experienceId } : undefined);
}

/** Mark a work as seen, and the museum it was seen at as visited where one is named. */
export async function markTreasureViewed(treasureId: number, experienceId?: number): Promise<TreasureViewMarked> {
  return postUsersMeViewedTreasuresByTreasureId(treasureId, { experienceId });
}

/** Unmark a work as seen. */
export async function unmarkTreasureViewed(treasureId: number): Promise<TreasureViewUnmarked> {
  return deleteUsersMeViewedTreasuresByTreasureId(treasureId);
}
