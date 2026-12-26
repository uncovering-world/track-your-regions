/**
 * The open card, where the region's list ends before it.
 *
 * A list holds at most `WHOLE_REGION_LIMIT` places, and Europe has more, so an
 * address may name a place of the region the list does not reach: a village
 * church somebody shared a link to. Its row is read from its own kind's list,
 * which the server reads by itself (`kindId`) and which fits under the limit
 * (#3410), and the caller puts it into the list for as long as its card is open.
 *
 * Asked only where the list is cut and everything else has been: a card a
 * whole list lacks is not one of the region's.
 */

import { useQueries, useQuery, type QueryObserverResult } from '@tanstack/react-query';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { fetchExperiencesByRegion, fetchPastRegionList, type Experience } from '../api/experiences';
import { ApiError } from '../api/fetchUtils';
import { queryKeys } from '../api/queryKeys';
import { survivorQuery } from './useFoldedCard';

type KindList = Pick<Awaited<ReturnType<typeof fetchExperiencesByRegion>>, 'experiences'>;

/** Stable, so `useQueries` hands back the same array while no answer changes. */
const listsOf = (results: Array<QueryObserverResult<KindList>>) => results.map(result => result.data);

const NONE = { card: null, settled: true } as const;

/** `card` is the place's row, null where it is none of the region's; `settled` is false while that is not known. */
export function useCardPastTheCut({ regionId, year, id, asked }: {
  regionId: number | null;
  /** The year the list is read as of; null for today's. */
  year: number | null;
  /** The open card. */
  id: number | null;
  /** Whether the list is cut and nothing else read here holds the card. */
  asked: boolean;
}): { card: Experience | null; settled: boolean } {
  const needed = asked && regionId !== null && id !== null;
  const own = useQuery({ ...survivorQuery(id), enabled: needed });
  // A place folded into another answers with the survivor, which `useFoldedCard` moves the address to.
  const kindIds = needed && own.data?.id === id ? own.data.kinds.map(kind => kind.kind_id) : [];
  const lists = useQueries({
    queries: kindIds.map(kindId => {
      const options = { includeChildren: false, limit: WHOLE_REGION_LIMIT, kindId };
      return {
        queryKey: queryKeys.experiences.byRegionInKind(regionId, kindId, year),
        queryFn: (): Promise<KindList> => (year === null
          ? fetchExperiencesByRegion(regionId!, options) : fetchPastRegionList(regionId!, options, year)),
        staleTime: 300_000,
      };
    }),
    combine: listsOf,
  });
  if (!needed) return NONE;
  for (const list of lists) {
    const card = list?.experiences.find(row => row.id === id);
    if (card) return { card, settled: true };
  }
  // Only an answer counts, as for the list: a read that failed says nothing of the place.
  const answered = own.data !== undefined || (own.error instanceof ApiError && own.error.status === 404);
  return { card: null, settled: answered && lists.every(list => list !== undefined) };
}
