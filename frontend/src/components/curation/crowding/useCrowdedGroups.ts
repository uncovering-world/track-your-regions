/**
 * Every crowded city (ADR-0180, #2282, #3084), as the review page reads them:
 * the count of groups on its *Crowded cities* tab, and the list that tab draws,
 * from one request. A group is a region, kind and type in which the rule
 * shadows a place: a published one in the region's tail, or an arrival it
 * would shadow once published.
 *
 * The queue's questions leave both out (`arrivalOpenSql`): a shadowed arrival
 * would not be shown once published, and a published place in the shadow is
 * asked about by nothing, so without the tab neither is reached. Not narrowed by
 * the queue's filters, which choose among the queue's questions.
 *
 * With a region (#2349), the groups within it, as the server reads "within":
 * which the tab's Region chip asks for, under the key an Apply refreshes with
 * the rest.
 */

import { useQuery } from '@tanstack/react-query';
import { fetchCrowdedGroups } from '../../../api/crowding';
import { queryKeys } from '../../../api/queryKeys';

export function useCrowdedGroups(region?: number | 'none') {
  return useQuery({
    queryKey: region === undefined ? queryKeys.curation.crowdedGroups : queryKeys.curation.crowdedGroupsWithin(region),
    queryFn: () => fetchCrowdedGroups(region),
    staleTime: 60_000,
  });
}
