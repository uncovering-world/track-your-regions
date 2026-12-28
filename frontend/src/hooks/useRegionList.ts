import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CARDS_WITH_LIST, WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { fetchExperiencesByRegion, fetchPastRegionList } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { usePastYear } from '../components/shared/pastYear';
import type { MapView } from '../utils/viewBounds';
import { useRowsInView } from './useRowsInView';

/**
 * The region's list, today's or as of `year`: the one query the list reads and
 * a card asks ahead of a year it offers (`useSeeInYear`), so the two share it.
 */
export function regionListQuery(regionId: number | null, year: number | null) {
  return {
    queryKey: queryKeys.experiences.byRegion(regionId, year),
    queryFn: () => (year === null
      ? fetchExperiencesByRegion(regionId!, { includeChildren: false, limit: WHOLE_REGION_LIMIT, cards: CARDS_WITH_LIST })
      : fetchPastRegionList(regionId!, { includeChildren: false, limit: WHOLE_REGION_LIMIT }, year)),
    enabled: !!regionId,
    staleTime: 300000, // 5 minutes
  };
}

/**
 * The region's list with each kind's section, today's or as of the year the traveller set (#2653),
 * whose sections add what was not yet listed.
 *
 * A list too long to be read whole holds the best known of each kind. Zoomed in, the places in
 * `view` it ends before join it (#3658, `useRowsInView`), so the map and the list hold whatever
 * stands there; `listCut` says how much of the region is here while they do not.
 */
export function useRegionList(regionId: number | null, view: MapView | null) {
  const year = usePastYear();
  const { data, isLoading, isError, refetch } = useQuery(regionListQuery(regionId, year));
  const failed = isError && data === undefined;
  const retry = useMemo(() => (failed ? () => { void refetch(); } : null), [failed, refetch]);
  const regionCut = data !== undefined && data.total > data.experiences.length;
  const inView = useRowsInView({ regionId, view, asked: regionCut && year === null });
  const listed = useMemo(() => {
    const read = data?.experiences ?? [];
    if (inView.rows.length === 0) return read;
    const held = new Set(read.map(place => place.id));
    return [...read, ...inView.rows.filter(place => !held.has(place.id))];
  }, [data?.experiences, inView.rows]);
  const portraits = useMemo(() => ({ ...data?.portraits, ...inView.portraits }), [data?.portraits, inView.portraits]);
  const listCut = useMemo(
    () => (data !== undefined && regionCut && !inView.whole ? { shown: data.experiences.length, total: data.total, zoomReads: year === null } : null),
    [data, regionCut, inView.whole, year],
  );
  return { data, isLoading, retry, listed, portraits, regionCut, listCut };
}
