import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { useExperienceContext } from '../../hooks/useExperienceContext';

/**
 * Takes the page's map to a place whose marker a curator's change moved (#3883),
 * or to one part of it. The change has asked for the list and the markers again,
 * and the map waits for both: gone to sooner, it would show the old place.
 */
export function useGoToMovedPlace(): (placeId: number, partId?: number) => void {
  const queryClient = useQueryClient();
  const { regionId, triggerFlyTo } = useExperienceContext();
  return useCallback((placeId, partId) => {
    const read = [queryKeys.experiences.all, regionId ? queryKeys.experiences.regionLocations(regionId) : queryKeys.experiences.regionLocationsAll]
      // The read already on its way is joined, never asked twice.
      .map(queryKey => queryClient.refetchQueries({ queryKey, type: 'active' }, { cancelRefetch: false }));
    void Promise.all(read).then(() => triggerFlyTo(placeId, partId));
  }, [queryClient, regionId, triggerFlyTo]);
}
