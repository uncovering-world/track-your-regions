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
 * One kind's own list where `kindId` names it.
 */
export function regionListQuery(regionId: number | null, year: number | null, kindId: number | null = null) {
  const options = { limit: WHOLE_REGION_LIMIT, ...(kindId === null ? {} : { kindId }) };
  return {
    queryKey: queryKeys.experiences.byRegion(regionId, year, kindId),
    queryFn: () => (year === null
      ? fetchExperiencesByRegion(regionId!, { ...options, cards: CARDS_WITH_LIST })
      : fetchPastRegionList(regionId!, options, year)),
    enabled: !!regionId,
    staleTime: 300000, // 5 minutes
  };
}

/**
 * The region's list with each kind's section, today's or as of the year the traveller set (#2653),
 * whose sections add what was not yet listed.
 *
 * A list too long to be read whole holds the best known and leaves out the rest,
 * half of Europe's places of worship (#3410). The kind chosen is then read for itself and joined to
 * the others. Zoomed in, so are the places in `view` it ends before (#3658, `useRowsInView`), so
 * the map and the list hold whatever stands there; `listCut` says how much is here while they do not.
 * `allKindsCut` is of the region's own list, whatever kind is chosen. While the kind is read nothing
 * is said of the cut; where that read failed, `listCut.retry` asks for it again,
 * with every place in view read too: the reader may list the whole region. `kindAwaited` says the
 * kind's own rows are on their way, so the list may yet grow without the map moving.
 */
export function useRegionList(regionId: number | null, view: MapView | null, kindId: number | null) {
  const year = usePastYear();
  const { data, isLoading, isError, refetch } = useQuery(regionListQuery(regionId, year));
  const failed = isError && data === undefined;
  const retry = useMemo(() => (failed ? () => { void refetch(); } : null), [failed, refetch]);
  const allKindsCut = data !== undefined && data.total > data.experiences.length;
  const asksForKind = kindId !== null && allKindsCut;
  const { data: ofKind, isError: kindIsError, refetch: refetchKind } = useQuery({ ...regionListQuery(regionId, year, kindId), enabled: asksForKind });
  const kindFailed = asksForKind && kindIsError && ofKind === undefined;
  const kindAwaited = asksForKind && ofKind === undefined && !kindIsError;
  const kindRead = asksForKind ? ofKind : undefined;
  const read = kindRead ?? data;
  const regionCut = read !== undefined && read.total > read.experiences.length;
  const inView = useRowsInView({ regionId, view, asked: regionCut && year === null });

  const listed = useMemo(() => {
    const first = data?.experiences ?? [];
    const more = [...kindRead?.experiences ?? [], ...inView.rows];
    if (more.length === 0) return first;
    const held = new Set(first.map(place => place.id));
    return [...first, ...more.filter(place => !held.has(place.id) && held.add(place.id))];
  }, [data?.experiences, kindRead, inView.rows]);
  const portraits = useMemo(
    () => ({ ...data?.portraits, ...kindRead?.portraits, ...inView.portraits }), [data?.portraits, kindRead?.portraits, inView.portraits],
  );
  const listCut = useMemo(
    () => (read !== undefined && regionCut && (kindFailed || (!inView.whole && !kindAwaited)) ? {
      shown: read.experiences.length, total: read.total, zoomReads: year === null, kindChosen: kindId !== null,
      retry: kindFailed ? () => refetchKind() : null,
    } : null),
    [read, regionCut, inView.whole, year, kindId, kindAwaited, kindFailed, refetchKind],
  );
  return { data, isLoading, retry, listed, portraits, regionCut, allKindsCut, listCut, kindAwaited };
}
