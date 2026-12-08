/**
 * Hook for managing visited regions state
 * Only fetches/updates for authenticated users
 *
 * A region's tick and untick are visit writes as a place's are (#2653): they
 * carry the visit-write key, a tick offers a date under the region's row and
 * an untick that removed trips offers its Undo (`visitRemovals.ts`).
 *
 * The read answers every region the reader's visits paint, counted or
 * somewhere in (ADR-0219 decision 9); a region is ticked where the reader's
 * own tick is on it, and only a tick is toggled here.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchVisitedRegionsByWorldView,
  markRegionVisited,
  unmarkRegionVisited,
  type RegionVisitState,
} from '../api';
import { useAuth } from './useAuth';
import { queryKeys } from '../api/queryKeys';
import { noteRemovedVisits, noteTicked, regionRowKey, writeOrigin } from '../components/shared/visitRemovals';

export function useVisitedRegions(worldViewId: number | undefined) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const queryKey = queryKeys.visited.regions(user?.id, worldViewId);

  // Fetch visited regions for this world view (only if authenticated)
  const { data: visitedRegions = [], isLoading } = useQuery({
    queryKey,
    queryFn: () => fetchVisitedRegionsByWorldView(worldViewId!),
    enabled: !!worldViewId && isAuthenticated,
    staleTime: 30000, // 30 seconds
  });

  // The regions the reader ticked themselves, for quick lookup
  const visitedRegionIds = new Set(visitedRegions.filter(vr => vr.tick !== null).map(vr => vr.region_id));

  // Check if a region is visited
  const isVisited = (regionId: number) => visitedRegionIds.has(regionId);

  // Toggle visited mutation
  const toggleMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: async ({ regionId, visited }: { regionId: number; visited: boolean }) => {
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
      const previousVisited = queryClient.getQueryData<RegionVisitState[]>(queryKey);

      // Optimistically update
      // The tick alone: how the region reads comes back with the refetch.
      queryClient.setQueryData<RegionVisitState[]>(queryKey, (old = []) => {
        const others = old.filter(vr => vr.region_id !== regionId);
        if (!visited) return others;
        const how = old.find(vr => vr.region_id === regionId)?.how ?? 'somewhere';
        return [...others, { region_id: regionId, how, tick: { marked_at: new Date().toISOString(), notes: null } }];
      });

      return { previousVisited, origin };
    },
    onSuccess: (answer, { regionId }, context) => {
      if (answer.marked) noteTicked(regionRowKey(regionId), answer.marked.ticked, queryClient, context?.origin);
      if (answer.unmarked) noteRemovedVisits(answer.unmarked.removed, queryClient, context?.origin);
    },
    // If mutation fails, rollback
    onError: (_err, _vars, context) => {
      if (context?.previousVisited) {
        queryClient.setQueryData(queryKey, context.previousVisited);
      }
    },
    // Always refetch after error or success
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  // Toggle function
  const toggleVisited = (regionId: number) => {
    const currentlyVisited = isVisited(regionId);
    toggleMutation.mutate({ regionId, visited: !currentlyVisited });
  };

  return {
    visitedRegions,
    visitedRegionIds,
    isLoading,
    isVisited,
    toggleVisited,
    isToggling: toggleMutation.isPending,
    // Whether user can toggle visited status (requires auth)
    canToggle: isAuthenticated,
  };
}
