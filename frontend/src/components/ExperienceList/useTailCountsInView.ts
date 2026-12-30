/** A folded tail counts this view without loading its cards. A pan asks once it settles. */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { drawnZoom } from '@tyr/shared/drawnZoom';
import { fetchRegionTailCounts } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { canonicalViewBounds, type MapView } from '../../utils/viewBounds';

export function useTailCountsInView(regionId: number | null, view: MapView | null, enabled: boolean) {
  const question = useMemo(() => view ? {
    box: canonicalViewBounds(view), zoom: Math.min(24, drawnZoom(view.zoom)),
  } : null, [view]);
  const settled = useDebouncedValue(question, 150);
  const current = JSON.stringify(question) === JSON.stringify(settled);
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
