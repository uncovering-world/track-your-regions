import { useQuery } from '@tanstack/react-query';
import { getSite } from '../api/client.generated';
import { queryKeys } from '../api/queryKeys';

/** Who runs this deployment, for the line at the end of every page and the two pages it leads to (#1177). */
export function useSiteDetails() {
  // A deployment's setting: it changes with a restart of the server, so a tab reads it once.
  return useQuery({ queryKey: queryKeys.site, queryFn: () => getSite(), staleTime: Infinity });
}
