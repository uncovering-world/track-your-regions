import { useMemo } from 'react';
import { infiniteQueryOptions, useInfiniteQuery } from '@tanstack/react-query';
import { fetchRegionWorks } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { useExperienceContext } from './useExperienceContext';

export interface WorksAsked { venueId: number | null; search: string }

const EVERY_WORK: WorksAsked = { venueId: null, search: '' };
const STALE_MS = 300_000;

const pages = (regionId: number | null, asked: WorksAsked) => infiniteQueryOptions({
  queryKey: queryKeys.experiences.works(regionId, asked),
  queryFn: ({ pageParam }) => fetchRegionWorks(regionId!, { ...asked, offset: pageParam }),
  initialPageParam: 0,
  getNextPageParam: (last, read) => {
    const got = read.reduce((sum, page) => sum + page.works.length, 0);
    return last.works.length > 0 && got < last.total ? got : undefined;
  },
  staleTime: STALE_MS,
});

/** A region's works, page by page, the famous ones first: `works` holds the pages read so far. */
export function useRegionWorks(regionId: number | null, asked: WorksAsked) {
  // Another search narrows the wall in place rather than emptying it first; another region's works never stand in.
  const { data, ...read } = useInfiniteQuery({
    ...pages(regionId, asked), enabled: regionId !== null,
    placeholderData: (held, of) => (of?.queryKey[2] === regionId ? held : undefined),
  });
  const works = useMemo(() => data?.pages.flatMap(page => page.works) ?? [], [data]);
  return { ...read, works, total: data?.pages[0].total ?? 0, famous: data?.pages[0].famous ?? 0, venues: data?.pages[0].venues ?? [] };
}

const NONE: ReadonlySet<number> = new Set();

/** The places that show the region's works while those are listed, which the map then draws alone; null while places are. */
export function useWorkVenueIds(): ReadonlySet<number> | null {
  const { regionId, listsWorks } = useExperienceContext();
  const { data } = useInfiniteQuery({ ...pages(regionId, EVERY_WORK), enabled: listsWorks && regionId !== null });
  return useMemo(() => {
    if (!listsWorks) return null;
    return data ? new Set(data.pages[0].venues.map(venue => venue.id)) : NONE;
  }, [listsWorks, data]);
}
