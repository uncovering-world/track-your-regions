/**
 * Hook for managing user's visited experiences and their pins. Every visit
 * write a server refuses says why on the screen (`visitRefusals.ts`, #2856):
 * none is optimistic, so nothing is left to roll back.
 */

import { useMemo, useCallback } from 'react';
import { useIsMutating, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import { invalidateVisitedStatus } from '../utils/queryInvalidation';
import {
  fetchViewedTreasureIds, fetchVisitedExperienceIds, markExperienceVisited, markPlacesVisited, markTreasureViewed,
  unmarkExperienceVisited, unmarkPlacesVisited, unmarkTreasureViewed,
} from '../api/visited';
import { queryKeys } from '../api/queryKeys';
import { noteRemovedVisits, noteTicked, pinRowKey, workRowKey, writeOrigin } from '../components/shared/visitRemovals';
import { refusedVisit } from '../components/shared/visitRefusals';
import type { VisitedStatus, WholeProgress } from '@tyr/shared/visits';

/**
 * Hook for managing experience-level visited status (backward compatible)
 */
export function useVisitedExperiences(kindId?: number) {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  // Fetch visited experience IDs
  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.visited.experiences(user?.id, kindId),
    queryFn: () => fetchVisitedExperienceIds(kindId),
    enabled: isAuthenticated,
    staleTime: 60000, // 1 minute
  });

  // Convert to Set for O(1) lookup. `visitedIds` holds the places visited, a
  // whole once one place below it is (ADR-0206): one read, which Map mode and
  // Discover both draw from.
  const visitedIdsSet = useMemo(() => {
    return new Set(data?.visitedIds || []);
  }, [data?.visitedIds]);
  const visitedStatusOf = useCallback(
    (experienceId: number): VisitedStatus => (visitedIdsSet.has(experienceId) ? 'visited' : 'not_visited'),
    [visitedIdsSet],
  );
  // A whole ticked as a whole, its parts not named: what its card's button shows.
  const wholeTickedIdsSet = useMemo(() => new Set(data?.wholeTickedIds || []), [data?.wholeTickedIds]);
  const isWholeTicked = useCallback(
    (experienceId: number) => wholeTickedIdsSet.has(experienceId), [wholeTickedIdsSet],
  );
  // How far through each whole the traveller is, over its offered leaves
  // (ADR-0206): one entry per whole they have been to, the same object from
  // render to render while the read stands, so a memoised row keeps its memo.
  const progressById = useMemo(
    () => new Map((data?.wholeProgress ?? []).map(entry => [entry.experienceId, entry])),
    [data?.wholeProgress],
  );
  const progressOf = useCallback(
    (experienceId: number): WholeProgress | undefined => progressById.get(experienceId), [progressById],
  );
  // A place visited only because a place within it was ticked (#2125): the
  // name its card's caption says it was counted from.
  const countedFromById = useMemo(
    () => new Map((data?.countedFrom ?? []).map(entry => [entry.experienceId, entry.fromName])),
    [data?.countedFrom],
  );
  const countedFromOf = useCallback(
    (experienceId: number): string | undefined => countedFromById.get(experienceId), [countedFromById],
  );

  // Mark as visited mutation
  const markVisitedMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: markExperienceVisited,
    onMutate: () => writeOrigin(user?.id, user?.createdAt),
    onError: refusedVisit('place'),
    onSuccess: (answer, experienceId, origin) => {
      noteTicked(experienceId, answer.ticked, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  // Unmark as visited mutation. Who unticked is taken as the untick starts
  // (`writeOrigin`): the answer's callbacks see the latest render, which may
  // be another traveller's by the time it arrives.
  const unmarkVisitedMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: unmarkExperienceVisited,
    onMutate: () => writeOrigin(user?.id),
    onError: refusedVisit('place'),
    onSuccess: (answer, _variables, origin) => {
      noteRemovedVisits(answer.removed, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  return {
    visitedIds: visitedIdsSet,
    visitedStatusOf,
    isWholeTicked,
    progressOf,
    countedFromOf,
    visitedCount: data?.total || 0,
    isLoading,
    /** The visits have been read, so nothing ticked means nothing visited. */
    isRead: data !== undefined,
    refetch,
    markVisited: markVisitedMutation.mutate,
    unmarkVisited: unmarkVisitedMutation.mutate,
    isMarking: markVisitedMutation.isPending,
    isUnmarking: unmarkVisitedMutation.isPending,
  };
}

/**
 * The visits on an object's pins (ADR-0232 decision 3): each pin is a place's,
 * the object's own or one of its places', and its checkbox is a tick on that
 * place, read from the same visit read as every other tick. A whole visited
 * only through one of its places is visited and its own pin unticked
 * (`pinTickedIds`): the City of Graz after one house. `lineAt` is the row the
 * date offered after a tick stands under, where it is not the pin's own
 * (#2120): Discover's list row of the object.
 */
export function usePinVisits(lineAt?: number) {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: queryKeys.visited.experiences(user?.id, undefined),
    queryFn: () => fetchVisitedExperienceIds(),
    enabled: isAuthenticated,
    staleTime: 60000,
  });
  const ticked = useMemo(() => new Set(data?.pinTickedIds || []), [data?.pinTickedIds]);
  const isPinTicked = useCallback((placeId: number) => ticked.has(placeId), [ticked]);

  const tickMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: markExperienceVisited,
    onMutate: () => writeOrigin(user?.id, user?.createdAt),
    onError: refusedVisit('place'),
    onSuccess: (answer, placeId, origin) => {
      noteTicked(lineAt ?? pinRowKey(placeId), answer.ticked, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  const untickMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: unmarkExperienceVisited,
    onMutate: () => writeOrigin(user?.id),
    onError: refusedVisit('place'),
    onSuccess: (answer, _variables, origin) => {
      noteRemovedVisits(answer.removed, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  // Every place an object shows, or those in a region, as one write.
  const markAllMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: ({ experienceId, regionId }: { experienceId: number; regionId?: number }) =>
      markPlacesVisited(experienceId, regionId),
    onMutate: () => writeOrigin(user?.id, user?.createdAt),
    onError: refusedVisit('place'),
    onSuccess: (answer, { experienceId }, origin) => {
      noteTicked(experienceId, answer.ticked, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  const unmarkAllMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: ({ experienceId, regionId }: { experienceId: number; regionId?: number }) =>
      unmarkPlacesVisited(experienceId, regionId),
    onMutate: () => writeOrigin(user?.id),
    onError: refusedVisit('place'),
    onSuccess: (answer, _variables, origin) => {
      noteRemovedVisits(answer.removed, queryClient, origin);
      invalidateVisitedStatus(queryClient);
    },
  });

  return {
    isPinTicked,
    tickPin: tickMutation.mutate,
    untickPin: untickMutation.mutate,
    markAllPlaces: markAllMutation.mutate,
    unmarkAllPlaces: unmarkAllMutation.mutate,
    isMarking: tickMutation.isPending || markAllMutation.isPending,
    isUnmarking: untickMutation.isPending || unmarkAllMutation.isPending,
  };
}

/**
 * Hook for managing viewed treasures (artwork "seen" tracking)
 */
export function useViewedTreasures(experienceId?: number) {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.visited.treasures(user?.id, experienceId),
    queryFn: () => fetchViewedTreasureIds(experienceId),
    enabled: isAuthenticated,
    staleTime: 60000,
  });

  const viewedIds = useMemo(() => {
    return new Set(data?.viewedTreasureIds || []);
  }, [data?.viewedTreasureIds]);

  // A work seen is a visit as a place's is (#2653): its tick offers a date
  // under the work's row, the venue's visit with it where the tick gave one,
  // and its untick, which leaves the venue visited, offers its Undo.
  const markViewedMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: ({ treasureId, experienceId }: { treasureId: number; experienceId?: number }) =>
      markTreasureViewed(treasureId, experienceId),
    onMutate: () => writeOrigin(user?.id, user?.createdAt),
    onError: refusedVisit('work'),
    onSuccess: (answer, { treasureId }, origin) => {
      noteTicked(workRowKey(treasureId), answer.ticked, queryClient, origin);
      queryClient.invalidateQueries({ queryKey: queryKeys.visited.treasuresAll });
      invalidateVisitedStatus(queryClient);
    },
  });

  const unmarkViewedMutation = useMutation({
    mutationKey: queryKeys.visited.write,
    mutationFn: unmarkTreasureViewed,
    onMutate: () => writeOrigin(user?.id),
    onError: refusedVisit('work'),
    onSuccess: (answer, _treasureId, origin) => {
      noteRemovedVisits(answer.removed, queryClient, origin);
      queryClient.invalidateQueries({ queryKey: queryKeys.visited.treasuresAll });
      invalidateVisitedStatus(queryClient);
    },
  });

  return {
    viewedIds,
    viewedCount: viewedIds.size,
    isLoading,
    markViewed: markViewedMutation.mutate,
    unmarkViewed: unmarkViewedMutation.mutate,
    isMarking: markViewedMutation.isPending,
    isUnmarking: unmarkViewedMutation.isPending,
  };
}

/**
 * Whether any write of this traveller's visits is on its way: a tick or untick
 * of a place or a pin, a mark or unmark of many, a seen work's venue. Every
 * control that writes a visit waits on it, so a second click never races the
 * first (#2120).
 */
export function useVisitWritePending(): boolean {
  return useIsMutating({ mutationKey: queryKeys.visited.write }) > 0;
}
