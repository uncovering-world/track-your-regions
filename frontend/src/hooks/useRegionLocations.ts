/**
 * Shared hook for batch-fetching all experience locations in a region.
 *
 * Replaces N+1 individual fetchExperienceLocations calls with a single
 * batch request. Map mode's markers and list read a region alone, and
 * Discover's view and detail panel read it with its descendants — see
 * `includeChildren` below.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchRegionExperienceLocations,
  type PlaceGround,
  type RegionExperienceLocation,
} from '../api/experiences';
import { queryKeys } from '../api/queryKeys';

/**
 * `locationsResolved` is what consumers must gate an in-region count on.
 *
 * The counts are derived by filtering this map, so an absent answer and a
 * genuine zero are the same shape at the point of use — and the chip that reads
 * them takes its denominator from `experience.location_count` instead, which
 * arrives with the experience. A failed or pending batch therefore renders a
 * confident `0/N` rather than nothing. That was reported as a data bug when the
 * batch was 404ing; the 404 is fixed, but any other failure — 500, offline, an
 * aborted navigation — produces the same misleading chip unless the caller can
 * tell "no locations here" from "no answer yet".
 */
export function useRegionLocations(
  regionId: number | null,
  /**
   * Must match the list the caller draws. Map mode reads a region without its
   * descendants and so defaults to `false`; Discover reads a region *and* its
   * descendants, and a batch fetched without them leaves every object assigned to
   * a descendant — which is what a curator's hand assignment writes — with no
   * places at all, drawn as a single stand-in pin.
   */
  includeChildren = false,
) {
  const { data, isError } = useQuery({
    // `includeChildren` is part of the key: each answer is a different set,
    // and sharing a cache entry would leave a row without its markers until the
    // batch happened to be refetched. It holds the points of each kind's
    // section too (ADR-0217 decision 7), which the map draws while the section
    // is open.
    queryKey: queryKeys.experiences.regionLocations(regionId, includeChildren),
    queryFn: () => fetchRegionExperienceLocations(regionId!, { includeChildren }),
    enabled: regionId != null,
    staleTime: 300_000, // 5 min — locations don't change often
  });

  // Convert string keys from JSON to number keys
  const locationsByExperience = useMemo<Record<number, RegionExperienceLocation[]>>(() => {
    if (!data?.locationsByExperience) return {};
    const result: Record<number, RegionExperienceLocation[]> = {};
    for (const [key, locs] of Object.entries(data.locationsByExperience)) {
      result[Number(key)] = locs;
    }
    return result;
  }, [data?.locationsByExperience]);

  // The same, for the ground an area or a line is drawn as from its zoom (#2652):
  // where it stands and from which zoom, its outline or line read for the view
  // (`useGroundsInView`, ADR-0241).
  const groundsByExperience = useMemo<Record<number, PlaceGround>>(() => {
    const result: Record<number, PlaceGround> = {};
    for (const [key, ground] of Object.entries(data?.groundsByExperience ?? {})) result[Number(key)] = ground;
    return result;
  }, [data?.groundsByExperience]);

  return {
    locationsByExperience,
    groundsByExperience,
    /**
     * There is a batch in hand — counts derived from it mean something.
     *
     * Presence of data is the whole test. `isLoading` is `isPending &&
     * isFetching`, and `isPending` means no data, so it adds nothing here. And
     * `isError` would take away more than it gives: a query that already holds
     * data and then fails a *background* refetch reports `status: 'error'` with
     * the data preserved, which is reachable with this staleTime and the global
     * `retry: 1`. Revoking on that would disable visit tracking across the
     * sidebar while every location is still on screen, for a batch that is
     * complete and correct — it is only stale.
     */
    locationsResolved: data != null,
    /** The read is over, with a batch or without one. */
    locationsSettled: data != null || isError,
  };
}
