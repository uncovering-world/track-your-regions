/** A folded tail counts this view without loading its cards. A pan asks once it settles. */
import { useQuery } from '@tanstack/react-query';
import { fetchRegionTailCounts } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import type { MapView } from '../../utils/viewBounds';
import { useViewQuestion } from './useViewQuestion';

export function useTailCountsInView(regionId: number | null, view: MapView | null, enabled: boolean) {
  const { question: settled, isSettled: current } = useViewQuestion(view);
  const query = useQuery({
    queryKey: queryKeys.experiences.tailCounts(regionId, settled),
    queryFn: () => fetchRegionTailCounts(regionId!, settled!),
    enabled: enabled && regionId !== null && settled !== null && current,
    staleTime: 300_000,
  });
  return {
    data: enabled && current ? query.data : undefined,
    pending: enabled && (!current || (query.data === undefined && !query.isError)),
    failed: enabled && current && query.isError && query.data === undefined,
  };
}
