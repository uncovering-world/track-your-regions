/**
 * Experiences API client
 *
 * What a reader's screens ask of the catalogue: an object, a region's objects
 * and their places, the works and finds an object holds, the counts of the
 * region tree, and the New chips a reader has been shown. A curator's writes
 * are `curation.ts`; the review queue's calls are `reviewQueue.ts`.
 */

import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { commonsFilePage } from '@tyr/shared/pictures';
import { drawnWhereTheyStood } from '../utils/pastSites';
import type {
  Experience as ListedExperience, ExperienceDetail, ExperienceKinds, ExperienceLocationsResponse, ExperiencePicture,
  ExperienceSearch, ExperiencesByRegionResponse as ListedRegionResponse, ExperienceTreasuresResponse, GroundShape, ImageCredit,
  ListedImageCredit, NewBadgesSeen, NoLongerExperience as ListedNoLonger, NotYetExperience as ListedNotYet,
  PastRegionListResponse as ListedPastRegionResponse, PlaceCard as ListedPlaceCard, PlaceGround, RegionExperienceCounts,
  RegionExperienceLocation as ListedRegionLocation, RegionExperienceLocationsResponse as ListedRegionLocationsResponse,
  RegionGroundsResponse, RegionTailResponse as ListedRegionTailResponse, SiteFindsResponse,
} from './client.generated';
import {
  getExperiencesById, getExperiencesByIdFinds, getExperiencesByIdLocations, getExperiencesByIdPicture,
  getExperiencesByIdTreasures,
  getExperiencesByRegionByRegionId, getExperiencesByRegionByRegionIdGrounds, getExperiencesByRegionByRegionIdLocations,
  getExperiencesByRegionByRegionIdTail, getExperiencesByRegionByRegionIdWorks, getExperiencesKinds,
  getExperiencesByRegionByRegionIdTailCounts, getExperiencesCards,
  getExperiencesRegionCounts, getExperiencesSearch, postExperiencesNewBadgesSeen,
  postUsersMePastListsRegionCounts, postUsersMePastListsRegionsByRegionId,
} from './client.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  CommemoratedSubject, DrawnGround, ExperienceDetail, ExperienceKind, ExperienceKinds, ExperienceLocationsResponse, ExperiencePicture,
  ExperienceLocationDetail, ExperienceRegionRef, ExperienceSearch, ExperienceSearchResult,
  ExperiencesByRegionResponseCrowdedOutItem, ExperienceTreasure,
  ExperienceTreasuresResponse, GroundShape, ImageCredit, LinkedPlace, MadeDate, NewBadgesSeen, NoLongerMark,
  PersonPortrait, PlaceGround, PlaceMaker,
  PlaceTime,
  ClosureMark, ConditionMark, PartClosure, PartSeason, SeasonMark,
  RegionExperienceCount,
  RegionExperienceCounts, RegionGroundsResponse,
  NoLongerWork, RegionWork, SiteFind, SiteFindsResponse, WorkLeft, WorkVenue,
} from './client.generated';

/**
 * An answer of a region's list or pins as the web holds it: every credit with
 * its file page (#657). Those reads leave a credit's `detailsUrl` out where it
 * is the Commons page of the picture beside it, and `withFilePage` puts it
 * back from that picture by the rule the server left it out by
 * (`commonsFilePage`), so a credit drawn from them links its file page as
 * every other credit does.
 */
type Held<T> = T extends ListedImageCredit ? ImageCredit : T extends object ? { [K in keyof T]: Held<T[K]> } : T;

export type Experience = Held<ListedExperience>;
export type NoLongerExperience = Held<ListedNoLonger>;
export type NotYetExperience = Held<ListedNotYet>;
export type ExperiencesByRegionResponse = Held<ListedRegionResponse>;
export type PastRegionListResponse = Held<ListedPastRegionResponse>;
export type RegionTailResponse = Held<ListedRegionTailResponse>;
export type RegionExperienceLocation = Held<ListedRegionLocation>;
export type RegionExperienceLocationsResponse = Held<ListedRegionLocationsResponse>;

/** A row or a pin with its credit's file page put back from its picture, where the read left it out. */
function withFilePage<R extends { image_url?: string | null; image_credit?: ListedImageCredit | null }>(row: R): R {
  const credit = row.image_credit;
  if (!credit || credit.detailsUrl !== undefined) return row;
  return { ...row, image_credit: { ...credit, detailsUrl: commonsFilePage(row.image_url) } };
}

/** The portraits of a list's people, each credit with its file page as a row's is; no field where the list has none. */
function heldPortraits({ portraits }: Pick<ListedRegionResponse, 'portraits'>): Pick<ListedRegionResponse, 'portraits'> {
  if (!portraits) return {};
  return { portraits: Object.fromEntries(Object.entries(portraits).map(([qid, portrait]) => [qid, withFilePage(portrait)])) };
}

/**
 * One pin of an object, as both of its reads carry it: the place it is the pin
 * of (`id`), the object's own or one of its places' (ADR-0232 decision 3), and
 * what a pin is drawn, keyed and hovered by (#657); named here for the code
 * that reads a pin of either read. The object's own read
 * (`ExperienceLocationDetail`) sends every key; a pin of the region's batch
 * (`RegionExperienceLocation`) becomes one with its row (`listedPinsBy`).
 */
export type ExperienceLocation = RegionExperienceLocation
  & Required<Pick<RegionExperienceLocation, 'name' | 'external_ref' | 'image_url' | 'image_credit'>>;

/**
 * The pins of the region's batch for the object `row` of the region's list,
 * with what the row says put back (#657): the batch leaves out of an object's
 * own pin its name where it is the row's, and its reference and its picture
 * with the credit where it has none, which every other pin sends as null.
 */
function listedPins(row: Pick<Experience, 'name'> | undefined, pins: readonly RegionExperienceLocation[]): ExperienceLocation[] {
  return pins.map(pin => ({
    ...pin,
    name: pin.name === undefined ? row?.name ?? null : pin.name,
    external_ref: pin.external_ref ?? null,
    image_url: pin.image_url ?? null,
    image_credit: pin.image_credit ?? null,
  }));
}

/**
 * The region's batch by object, each object's pins joined to its row
 * (`listedPins`), the row `rowOf` finds for it: the list's, a section's, or
 * the open card's. An own pin of an object no row is found for is named
 * nothing: no surface draws a pin without its row.
 */
export function listedPinsBy(
  pinsByExperience: Readonly<Record<number, readonly RegionExperienceLocation[]>>,
  rowOf: (experienceId: number) => Pick<Experience, 'name'> | undefined,
): Record<number, ExperienceLocation[]> {
  const listed: Record<number, ExperienceLocation[]> = {};
  for (const [id, pins] of Object.entries(pinsByExperience)) listed[Number(id)] = listedPins(rowOf(Number(id)), pins);
  return listed;
}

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
    /** One kind's places, their count and its section; every kind's where absent. */
    kindId?: number;
    /** The places with a pin in this view, `west > east` across the antimeridian, and their count; the region's where absent. */
    box?: GroundsQuery['box'];
    /** How many places with a picture, the best known first, come with it and their line; every one where absent (`usePlaceCard` reads the rest). */
    cards?: number;
  }
): Promise<ExperiencesByRegionResponse> {
  // Each is sent only when it moves off the route's default.
  const list = await getExperiencesByRegionByRegionId(regionId, {
    includeChildren: options?.includeChildren === false ? 'false' : undefined,
    limit: options?.limit || undefined,
    offset: options?.offset || undefined,
    kindId: options?.kindId,
    bbox: options?.box && bboxOf(options.box),
    cards: options?.cards,
  });
  return {
    ...list, experiences: list.experiences.map(withFilePage), noLonger: list.noLonger.map(withFilePage), ...heldPortraits(list),
  } as ExperiencesByRegionResponse;
}

/** What a row of the list is drawn with, read apart from it (#3718). */
export type PlaceCard = Held<ListedPlaceCard>;

/** The cards of up to `PLACE_CARDS_MAX` places; one nobody is offered any more has none. */
export async function fetchPlaceCards(ids: readonly number[]): Promise<PlaceCard[]> {
  const { cards } = await getExperiencesCards({ ids: ids.join(',') });
  return cards.map(withFilePage) as PlaceCard[];
}

/**
 * A region's list as of a past `year` (#2653, ADR-0217 decision 6): the
 * signed-in traveller's own read, its year in the body of a POST under
 * `/api/users/me` and never in an address. Today's list, its counts and its
 * sections, with one more section: what a list kept outside the catalogue had
 * not listed yet.
 */
export async function fetchPastRegionList(
  regionId: number, options: { includeChildren: boolean; limit: number; kindId?: number }, year: number,
): Promise<PastRegionListResponse> {
  const list = await postUsersMePastListsRegionsByRegionId(regionId, { year, ...options });
  // A place that moved since is drawn where it stood then (#2893), in the list and in its sections.
  return {
    ...list,
    experiences: drawnWhereTheyStood(list.experiences.map(withFilePage)),
    noLonger: drawnWhereTheyStood(list.noLonger.map(withFilePage)),
    notYet: drawnWhereTheyStood(list.notYet.map(withFilePage)),
    ...heldPortraits(list),
  } as PastRegionListResponse;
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
  const tail = await getExperiencesByRegionByRegionIdTail(regionId, {
    includeChildren: includeChildren ? 'true' : 'false',
    kindId: kindId ?? undefined,
    limit: WHOLE_REGION_LIMIT,
  });
  return { ...tail, experiences: tail.experiences.map(withFilePage) } as RegionTailResponse;
}

/** A page of the works a region's places show, subregions included, the famous first and the best known of each. */
export async function fetchRegionWorks(
  regionId: number, { venueId, search, offset }: { venueId: number | null; search: string; offset: number },
) {
  return getExperiencesByRegionByRegionIdWorks(regionId, { venueId: venueId ?? undefined, search: search || undefined, offset });
}

/** The current view's tail counts and matching ids, without reading any cards. */
export async function fetchRegionTailCounts(regionId: number, { box, zoom }: GroundsQuery) {
  return getExperiencesByRegionByRegionIdTailCounts(regionId, {
    includeChildren: 'false', zoom,
    bbox: bboxOf(box),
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
  const batch = await getExperiencesByRegionByRegionIdLocations(regionId, {
    includeChildren: options?.includeChildren === false ? 'false' : undefined,
  });
  const locationsByExperience: Record<string, ListedRegionLocation[]> = {};
  for (const [id, pins] of Object.entries(batch.locationsByExperience)) locationsByExperience[id] = pins.map(withFilePage);
  return { ...batch, locationsByExperience } as RegionExperienceLocationsResponse;
}

/** A box as the API spells it. */
const bboxOf = ({ west, south, east, north }: GroundsQuery['box']) => `${west},${south},${east},${north}`;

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
    bbox: bboxOf(box),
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
