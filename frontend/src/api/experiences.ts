/**
 * Experiences API client
 *
 * What a reader's screens ask of the catalogue: an object, a region's objects
 * and their places, the works and finds an object holds, the counts of the
 * region tree, and the New chips a reader has been shown. A curator's writes
 * are `curation.ts`; the review queue's calls are `reviewQueue.ts`.
 */

import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { drawnWhereTheyStood } from '../utils/pastSites';
import type {
  ExperienceDetail, ExperienceKinds, ExperienceLocationsResponse, ExperiencePicture, ExperienceSearch, ExperiencesByRegionResponse,
  ExperienceTreasuresResponse, GroundShape, NewBadgesSeen, PastRegionListResponse, PlaceGround, RegionExperienceCounts, RegionExperienceLocation,
  RegionExperienceLocationsResponse, RegionGroundsResponse, RegionTailResponse, SiteFindsResponse,
} from './client.generated';
import {
  getExperiencesById, getExperiencesByIdFinds, getExperiencesByIdLocations, getExperiencesByIdPicture,
  getExperiencesByIdTreasures,
  getExperiencesByRegionByRegionId, getExperiencesByRegionByRegionIdGrounds, getExperiencesByRegionByRegionIdLocations,
  getExperiencesByRegionByRegionIdTail, getExperiencesKinds,
  getExperiencesByRegionByRegionIdTailCounts,
  getExperiencesRegionCounts, getExperiencesSearch, postExperiencesNewBadgesSeen,
  postUsersMePastListsRegionCounts, postUsersMePastListsRegionsByRegionId,
} from './client.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  CommemoratedSubject, DrawnGround, Experience, ExperienceDetail, ExperienceKind, ExperienceKinds, ExperienceLocationsResponse, ExperiencePicture,
  ExperienceLocationDetail, ExperienceRegionRef, ExperienceSearch, ExperienceSearchResult,
  ExperiencesByRegionResponse, ExperiencesByRegionResponseCrowdedOutItem, ExperienceTreasure,
  ExperienceTreasuresResponse, GroundShape, ImageCredit, LinkedPlace, MadeDate, NewBadgesSeen, NoLongerExperience, NoLongerMark,
  NotYetExperience, PastRegionListResponse, PlaceGround, PlaceMaker,
  PlaceTime,
  ClosureMark, SeasonMark,
  RegionExperienceCount,
  RegionExperienceCounts, RegionExperienceLocation, RegionExperienceLocationsResponse, RegionGroundsResponse, RegionTailResponse,
  NoLongerWork, SiteFind, SiteFindsResponse, WorkLeft, WorkVenue,
} from './client.generated';

/**
 * One pin of an object, as both of its reads carry it: the place it is the pin
 * of (`id`), the object's own or one of its places' (ADR-0232 decision 3). The
 * fields a region's pins (`RegionExperienceLocation`) and an object's own read
 * (`ExperienceLocationDetail`) share. No route answers with it, so the
 * document does not name it, and it is derived from a generated type rather
 * than declared field by field (ADR-0074, narrowing ADR-0073 decision 4).
 */
export type ExperienceLocation = Omit<RegionExperienceLocation, 'region_path'>;

/**
 * A place's ground as a map holds it: where it stands and from which zoom it
 * is drawn, from the region's points read, and its outline or line once the
 * view has read it (ADR-0241). Without `geometry` the place is its pin at
 * every zoom, so it is never drawn as neither while its outline is on the way.
 */
export type HeldGround = PlaceGround & { geometry?: GroundShape };

/** Each place's ground with the outline or line `shapes` holds for it, where it holds one. */
export function withShapes(
  grounds: Readonly<Record<number, PlaceGround>>,
  shapes: Readonly<Record<number, GroundShape>>,
): Record<number, HeldGround> {
  const held: Record<number, HeldGround> = {};
  for (const [id, ground] of Object.entries(grounds)) {
    const geometry = shapes[Number(id)];
    held[Number(id)] = geometry ? { ...ground, geometry } : ground;
  }
  return held;
}

// =============================================================================
// API Functions
// =============================================================================

/**
 * Get single experience by ID
 */
export async function fetchExperience(id: number): Promise<ExperienceDetail> {
  // The experience itself is public, but the `regions[]` it returns is filtered
  // by world-view visibility — `getExperience` admits every assignment only for
  // an admin. Sent anonymously, that branch is unreachable from the app, so an
  // experience assigned only to hidden world views comes back with an empty
  // region list rather than an incomplete one, and the documented admin bypass
  // is nominal.
  return getExperiencesById(id);
}

/**
 * Get experiences by region
 * Sends the session's token when there is one (the route's access is `optional`).
 * This enables curators to see rejected items marked with is_rejected.
 */
export async function fetchExperiencesByRegion(
  regionId: number,
  options?: {
    includeChildren?: boolean;
    limit?: number;
    offset?: number;
  }
): Promise<ExperiencesByRegionResponse> {
  // Each is sent only when it moves off the route's default.
  return getExperiencesByRegionByRegionId(regionId, {
    includeChildren: options?.includeChildren === false ? 'false' : undefined,
    limit: options?.limit || undefined,
    offset: options?.offset || undefined,
  });
}

/**
 * A region's list as of a past `year` (#2653, ADR-0217 decision 6): the
 * signed-in traveller's own read, its year in the body of a POST under
 * `/api/users/me` and never in an address. Today's list, its counts and its
 * sections, with one more section: what a list kept outside the catalogue had
 * not listed yet.
 */
export async function fetchPastRegionList(
  regionId: number, options: { includeChildren: boolean; limit: number }, year: number,
): Promise<PastRegionListResponse> {
  const list = await postUsersMePastListsRegionsByRegionId(regionId, { year, ...options });
  // A place that moved since is drawn where it stood then (#2893), in the list and in its sections.
  return {
    ...list,
    experiences: drawnWhereTheyStood(list.experiences),
    noLonger: drawnWhereTheyStood(list.noLonger),
    notYet: drawnWhereTheyStood(list.notYet),
  };
}

/**
 * The places a crowded city leaves out of a region's list (ADR-0172, #2201):
 * one kind's, or every kind's where `kindId` is null, the best known first
 * within each kind and type. Read over the list's own set, so it answers the
 * list's `crowdedOut` counts: the region alone for Map mode's list, with its
 * descendants for Discover's (#2224). With the session's token for the same
 * reason as the list.
 */
export async function fetchRegionTail(
  regionId: number, kindId: number | null, includeChildren = false,
): Promise<RegionTailResponse> {
  return getExperiencesByRegionByRegionIdTail(regionId, {
    includeChildren: includeChildren ? 'true' : 'false',
    kindId: kindId ?? undefined,
    limit: WHOLE_REGION_LIMIT,
  });
}

/** The current view's tail counts and matching ids, without reading any cards. */
export async function fetchRegionTailCounts(regionId: number, { box, zoom }: GroundsQuery) {
  return getExperiencesByRegionByRegionIdTailCounts(regionId, {
    includeChildren: 'false', zoom,
    bbox: `${box.west},${box.south},${box.east},${box.north}`,
  });
}

/**
 * Search experiences by name, across the whole catalogue.
 *
 * Two callers, one read: the visitor's search in the navigation pane, which
 * turns an answer into an address, and the curator's "search and assign"
 * dialog, which assigns one to the region it already has open.
 */
export async function searchExperiences(
  query: string,
  limit = 20
): Promise<ExperienceSearch> {
  return getExperiencesSearch({ q: query, limit });
}

/**
 * List the kinds a traveller browses by (#819)
 */
export async function fetchExperienceKinds(): Promise<ExperienceKinds> {
  return getExperiencesKinds();
}

/**
 * One object's picture and its credit, and the part's own where the card is on
 * one of its places (`placeId`), for a card that shows nothing else of it (#927).
 */
export async function fetchExperiencePicture(experienceId: number, placeId: number | null): Promise<ExperiencePicture> {
  return getExperiencesByIdPicture(experienceId, placeId === null ? undefined : { placeId });
}

/**
 * Where a reader finds an object: its pin and its places' pins (ADR-0232
 * decision 3), each row a place.
 * @param regionId - Optional: include the in_region flag for each place
 */
export async function fetchExperienceLocations(
  experienceId: number,
  regionId?: number
): Promise<ExperienceLocationsResponse> {
  // Guarded on `regionId` like the batch below, but conditionally: a `regionId`
  // asks for each place's `in_region` and engages the guard, and a call without
  // one is waved through.
  return getExperiencesByIdLocations(experienceId, regionId ? { regionId } : undefined);
}

/**
 * Get all locations for all experiences in a region (batch)
 * Eliminates N+1 individual location fetches
 */
export async function fetchRegionExperienceLocations(
  regionId: number,
  options?: { includeChildren?: boolean }
): Promise<RegionExperienceLocationsResponse> {
  // Follows the list and its sections (ADR-0217 decision 7): a row the list
  // is showing but this batch is not arrives with no markers and a confident
  // "0/N in region" — the denominator comes from the experience, the numerator
  // from here.
  // Authenticated for the same reason as fetchExperiencesByRegion, plus a
  // sharper one: the route names its region's world view as its `scope`, and a
  // hidden world view answers an anonymous caller with 404. Sent unauthenticated, the batch
  // failed for every experience in the region at once, and each row rendered the
  // absence as `0/N in region` — the count comes from this response while the
  // total falls back to `experience.location_count`.
  return getExperiencesByRegionByRegionIdLocations(regionId, {
    includeChildren: options?.includeChildren === false ? 'false' : undefined,
  });
}

/** What the map asks of a region's outlines and lines: a box, `west > east` across the antimeridian, and the whole zoom it draws at. */
export interface GroundsQuery {
  box: { west: number; south: number; east: number; north: number };
  zoom: number;
}

/**
 * The outlines and lines of a region's places in view (ADR-0241): those its
 * points read answers for, drawn as their ground at `zoom`, meeting `box`.
 * With the session's token, as the points read, whose scope it shares.
 */
export async function fetchRegionGrounds(
  regionId: number,
  { box, zoom }: GroundsQuery,
  options?: { includeChildren?: boolean },
): Promise<RegionGroundsResponse> {
  return getExperiencesByRegionByRegionIdGrounds(regionId, {
    includeChildren: options?.includeChildren === false ? 'false' : undefined,
    bbox: `${box.west},${box.south},${box.east},${box.north}`,
    zoom,
  });
}

/**
 * Get treasures (artworks, artifacts) for an experience
 *
 * It must carry the session's token: `/:id/treasures` widens three
 * `curation_state` predicates (`$2::boolean OR …`) for a curator or admin
 * whose scope reaches the experience (`maySeeUnreadExperience`), and an
 * unauthenticated request cannot carry that scope at all — the boolean is
 * always `false`. Sent without the header, a curator opening a museum from
 * its own "unread contents" card saw exactly the published works an
 * anonymous reader sees, with nothing on screen to say more had arrived.
 */
export async function fetchExperienceTreasures(
  experienceId: number
): Promise<ExperienceTreasuresResponse> {
  return getExperiencesByIdTreasures(experienceId);
}

/**
 * The finds dug up at a site and where they are shown (#894). Asked of a site
 * only — `hasExtent` says which rows are one — since the answer is empty for
 * everything else and the route sits under the same limiter as the reads that
 * draw the list.
 */
export async function fetchSiteFinds(experienceId: number): Promise<SiteFindsResponse> {
  return getExperiencesByIdFinds(experienceId);
}

/**
 * Get experience counts per region per kind for a world view
 * Used by Discover page tree navigation
 */
export async function fetchExperienceRegionCounts(
  worldViewId: number,
  parentRegionId?: number
): Promise<RegionExperienceCounts> {
  // `worldViewId` is mandatory on this route and the visibility guard reads it,
  // so on a hidden world view every anonymous call 404s and the Discover tree
  // renders counts it never received.
  return getExperiencesRegionCounts({ worldViewId, parentRegionId: parentRegionId || undefined });
}

/**
 * The tree counts of one level as of a past `year` (#2653, ADR-0217 decision
 * 8): a count runs over the list of the date shown. The traveller's own read,
 * as `fetchPastRegionList`'s.
 */
export async function fetchPastRegionCounts(
  worldViewId: number, parentRegionId: number | undefined, year: number,
): Promise<RegionExperienceCounts> {
  return postUsersMePastListsRegionCounts({ year, worldViewId, ...(parentRegionId ? { parentRegionId } : {}) });
}

/**
 * Record that these chips have now been shown to the reader.
 *
 * Its own call rather than a side effect of the read that produced them: the
 * read stays repeatable, and a timestamp set by a prefetch is not an
 * impression. Only the first is kept server-side.
 */
export async function markNewBadgesSeen(experienceIds: number[]): Promise<NewBadgesSeen> {
  return postExperiencesNewBadgesSeen({ experienceIds });
}
