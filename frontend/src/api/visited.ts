/**
 * Visits API client
 *
 * A reader's own record: the regions, objects and places they have been to, the
 * works they have seen, and how far through an object they are. Every call is
 * the signed-in reader's, under `/api/users/me/`.
 */

import type {
  ExperienceVisitMarked, ExperienceVisitUnmarked, PlacesMarked, PlacesUnmarked, TreasureViewMarked, TreasureViewUnmarked,
  ViewedTreasureIds, VisitedExperienceIds, VisitedRegion, VisitedRegions,
} from './client.generated';
import {
  deleteUsersMeViewedTreasuresByTreasureId, deleteUsersMeVisitedExperiencesByExperienceId,
  deleteUsersMeVisitedExperiencesByExperienceIdPlaces, deleteUsersMeVisitedRegionsByRegionId,
  getUsersMeViewedTreasuresIds, getUsersMeVisitedExperiencesIds, getUsersMeVisitedRegions,
  getUsersMeVisitedRegionsByWorldViewByWorldViewId, postUsersMeViewedTreasuresByTreasureId,
  postUsersMeVisitedExperiencesByExperienceId, postUsersMeVisitedExperiencesByExperienceIdPlaces,
  postUsersMeVisitedRegionsByRegionId,
} from './client.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  ExperienceVisitMarked, ExperienceVisitUnmarked, PlacesMarked, PlacesUnmarked, TreasureViewMarked, TreasureViewUnmarked,
  ViewedTreasureIds, VisitedExperienceIds, VisitedRegion, VisitedRegions,
} from './client.generated';

// =============================================================================
// Regions
// =============================================================================

/** Every region the reader has marked visited, newest first. */
export async function fetchVisitedRegions(): Promise<VisitedRegions> {
  return getUsersMeVisitedRegions();
}

/** The reader's visited regions in one world view. */
export async function fetchVisitedRegionsByWorldView(worldViewId: number): Promise<VisitedRegions> {
  return getUsersMeVisitedRegionsByWorldViewByWorldViewId(worldViewId);
}

/** Mark a region as visited. */
export async function markRegionVisited(regionId: number, notes?: string): Promise<VisitedRegion> {
  return postUsersMeVisitedRegionsByRegionId(regionId, { notes });
}

/** Unmark a region as visited. The answer is a 204 with no body. */
export async function unmarkRegionVisited(regionId: number): Promise<void> {
  await deleteUsersMeVisitedRegionsByRegionId(regionId);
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
