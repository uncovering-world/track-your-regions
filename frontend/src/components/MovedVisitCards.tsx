import { useQuery, useQueryClient } from '@tanstack/react-query';

import { fetchMovedRegionVisits } from '../api/visited';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../hooks/useAuth';
import { lazyChunk } from '../utils/lazyChunk';
import { ChunkBoundary } from './shared/ChunkBoundary';

const MovedVisitCard = lazyChunk(() => import('./MovedVisitCard').then(m => ({ default: m.MovedVisitCard })));

/**
 * The reader's moved ticks in the world view `worldViewId` that stand on one
 * of `regionIds`, the region whose list is shown and the one selected, or, on
 * the view's first list (`regionIds` null), every one of the view: shown at
 * once, where the traveller lands. The traveller's own data, read from their own
 * visits only. The card's code is fetched with the first such visit: most
 * travellers never have one.
 */
export function MovedVisitCards({ worldViewId, regionIds }: {
  worldViewId: number | undefined; regionIds: readonly number[] | null;
}) {
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const { data = [] } = useQuery({
    queryKey: queryKeys.visited.movedRegions(user?.id, worldViewId),
    queryFn: fetchMovedRegionVisits,
    enabled: isAuthenticated && worldViewId !== undefined,
    staleTime: 30000,
  });
  const shown = data.filter((visit) => visit.worldViewId === worldViewId
    && (regionIds === null || regionIds.includes(visit.regionId)));
  if (shown.length === 0) return null;
  const answered = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.visited.regions(user?.id, worldViewId) });
  };
  return (
    <ChunkBoundary>
      {shown.map((visit) => <MovedVisitCard key={visit.regionId} visit={visit} onAnswered={answered} />)}
    </ChunkBoundary>
  );
}
