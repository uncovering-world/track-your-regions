/** What a link to a region needs next, asked for while the region itself is still being read. */

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { fetchSubregions } from '../api/regions';
import { usePastYear } from '../components/shared/pastYear';
import { regionListQuery } from './useRegionList';

/**
 * Asks for the regions inside the region an address names, and for its places, under the keys the list and the
 * map read them by, so each is asked for once. Waiting for the region first is one more trip to the server
 * before anything is on the screen. They are tried again as any read is, since a list that joins one under way
 * has its tries and no others. Null while there is no such region, or nobody knows yet who is asking.
 */
export function useReadAhead(regionId: number | null): void {
  const queryClient = useQueryClient();
  const year = usePastYear();
  useEffect(() => {
    if (regionId === null) return;
    void queryClient.prefetchQuery({ queryKey: queryKeys.regions.subregions(regionId), queryFn: () => fetchSubregions(regionId) });
    void queryClient.prefetchQuery(regionListQuery(regionId, year));
  }, [queryClient, regionId, year]);
}
