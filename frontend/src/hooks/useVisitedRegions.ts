/**
 * Hook for managing visited regions state
 * Only fetches/updates for authenticated users
 *
 * A region's tick and untick are visit writes as a place's are (#2653): they
 * carry the visit-write key, a tick offers a date under the region's row and
 * an untick that removed trips offers its Undo (`visitRemovals.ts`), and a
 * refused one is rolled back and says why (`visitRefusals.ts`).
 *
 * The read answers every region the reader's visits paint, counted or
 * somewhere in (ADR-0219 decision 9); a region is ticked where the reader's
 * own tick is on it, and only a tick is toggled here.
 */

import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { RegionVisitHow } from '@tyr/shared/visits';
import {
  fetchVisitedRegionsByWorldView,
  markRegionVisited,
  unmarkRegionVisited,
  type RegionVisitState,
} from '../api';
import { useAuth } from './useAuth';
import { queryKeys } from '../api/queryKeys';
import { noteRemovedVisits, noteTicked, regionRowKey, writeOrigin } from '../components/shared/visitRemovals';
import { noteRefusedVisit } from '../components/shared/visitRefusals';

/**
 * A region's state as the hook holds it: the server's row, or a tick's
 * optimistic row before the refetch, whose `how` is a placeholder no reading
 * uses (`guessed`).
 */
type HeldRegionState = RegionVisitState & { guessed?: true };

export function useVisitedRegions(worldViewId: number | undefined) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const queryKey = queryKeys.visited.regions(user?.id, worldViewId);

  // Fetch visited regions for this world view (only if authenticated)
  const { data: visitedRegions = [], isLoading } = useQuery<HeldRegionState[]>({
    queryKey,
    queryFn: () => fetchVisitedRegionsByWorldView(worldViewId!),
    enabled: !!worldViewId && isAuthenticated,
    staleTime: 30000, // 30 seconds
  });

  // The regions the reader ticked themselves, for quick lookup
  const visitedRegionIds = useMemo(
    () => new Set(visitedRegions.filter(vr => vr.tick !== null).map(vr => vr.region_id)),
    [visitedRegions],
  );
  // How each region the reader's visits paint reads: counted or somewhere in.
  // The server's answer only: a tick's guessed row waits for the refetch.
  const visitStates = useMemo(
    () => new Map<number, RegionVisitHow>(
      visitedRegions.filter(vr => !vr.guessed).map(vr => [vr.region_id, vr.how]),
    ),
    [visitedRegions],
  );

  // The regions of today visited directly under each region, by name, for its row: Italy holds
  // Toscana and Umbria. The server's answer only, as above.
  const visitedInside = useMemo(() => {
    const inside = new Map<number, string[]>();
    for (const vr of visitedRegions) {
      if (vr.guessed || vr.how === 'closed' || vr.parent_region_id === null) continue;
      inside.set(vr.parent_region_id, [...(inside.get(vr.parent_region_id) ?? []), vr.name]);
    }
    for (const names of inside.values()) names.sort((a, b) => a.localeCompare(b));
    return inside;
  }, [visitedRegions]);
  const partsOf = useMemo(() => new Map(visitedRegions.map(vr => [vr.region_id, vr.parts])), [visitedRegions]);

  // Check if a region is visited
  const isVisited = (regionId: number) => visitedRegionIds.has(regionId);
  /** How the region reads visited, or null where the reader has not been. */
  const howOf = (regionId: number): RegionVisitHow | null => visitStates.get(regionId) ?? null;
  /** The visited regions directly under one, of how many: Toscana and Umbria, of 20. Null where there is none to name. */
  const insideOf = (regionId: number): { names: string[]; of: number } | null => {
    const names = visitedInside.get(regionId);
    return names ? { names, of: partsOf.get(regionId) ?? names.length } : null;
  };
  /**
   * A lighter tick that waits for the reader to name a region under it
   * (ADR-0219 decision 3): their own tick, on a region they are only
   * somewhere in. France waits; once Provence is ticked it counts, and stops.
   */
  const waits = (regionId: number) => isVisited(regionId) && howOf(regionId) === 'somewhere';

  // Toggle visited mutation
  const toggleMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    // `lineUnder`: the row the date offer opens under, the region's own unless
    // the tick was made from another row's line, as a waiting tick's is.
    mutationFn: async ({ regionId, visited }: { regionId: number; visited: boolean; lineUnder?: number }) => {
      if (!isAuthenticated) {
        throw new Error('Sign in to track visited regions');
      }
      return visited
        ? { marked: await markRegionVisited(regionId), unmarked: undefined }
        : { marked: undefined, unmarked: await unmarkRegionVisited(regionId) };
    },
    // Optimistic update
    onMutate: async ({ regionId, visited }) => {
      // Who toggled, taken as the write starts (`writeOrigin`).
      const origin = visited ? writeOrigin(user?.id, user?.createdAt) : writeOrigin(user?.id);
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey });

      // Snapshot the previous value
      const previousVisited = queryClient.getQueryData<HeldRegionState[]>(queryKey);

      // Optimistically update the tick alone. How a region reads is the
      // server's, and comes back with the refetch: a row the read already
      // holds keeps its reading, an untick of Italy that Toscana counts
      // included, and a tick on a region the read does not hold is a guessed
      // row that no reading uses, so Toscana ticked never reads "somewhere".
      queryClient.setQueryData<HeldRegionState[]>(queryKey, (old = []) => {
        const held = old.find(vr => vr.region_id === regionId);
        const others = old.filter(vr => vr.region_id !== regionId);
        const tick = visited ? { marked_at: new Date().toISOString(), notes: null } : null;
        if (held) return [...others, { ...held, tick }];
        return visited ? [...others, { region_id: regionId, how: 'somewhere', name: '', parent_region_id: null, parts: 0, tick, guessed: true }] : others;
      });

      return { previousVisited, origin };
    },
    onSuccess: (answer, { regionId, lineUnder }, context) => {
      if (answer.marked) noteTicked(regionRowKey(lineUnder ?? regionId), answer.marked.ticked, queryClient, context?.origin);
      if (answer.unmarked) noteRemovedVisits(answer.unmarked.removed, queryClient, context?.origin);
    },
    // A refused tick or untick is rolled back, and says why (#2856): a region
    // not on the map yet, in the server's words.
    onError: (error, _vars, context) => {
      if (context?.previousVisited) {
        queryClient.setQueryData(queryKey, context.previousVisited);
      }
      noteRefusedVisit(error, 'region', context?.origin);
    },
    // Always refetch after error or success, in every view: a tick reads in
    // another view through its cover, and says the side of a place there.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.visited.regionsAll });
    },
  });

  // Toggle function
  const toggleVisited = (regionId: number) => {
    const currentlyVisited = isVisited(regionId);
    toggleMutation.mutate({ regionId, visited: !currentlyVisited });
  };

  /**
   * Answer a waiting tick by ticking a region under it: Provence for France.
   * The waiting tick stays, satisfied (ADR-0219 decision 3), and the date
   * offer opens under its row, where the traveller is.
   */
  const narrowTo = (waitingId: number, regionId: number) => {
    toggleMutation.mutate({ regionId, visited: true, lineUnder: waitingId });
  };

  return {
    visitedRegions,
    visitStates,
    isLoading,
    isVisited,
    howOf,
    insideOf,
    waits,
    toggleVisited,
    narrowTo,
    isToggling: toggleMutation.isPending,
    // Whether user can toggle visited status (requires auth)
    canToggle: isAuthenticated,
  };
}
