import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceKinds, fetchExperienceRegionCounts, fetchPastRegionCounts } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import { usePastYear } from '../components/shared/pastYear';
import { useAppAddress } from './useAppAddress';

/** The kind the map shows, by its name, and how many of it each region of one level holds. */
export interface KindCounts {
  kindName: string;
  of: ReadonlyMap<number, number>;
}

/**
 * How many places of the kind the map shows each region of one level holds: 61 World Heritage
 * Sites in Italy. Null while every kind is shown: a place of two kinds is counted in each, so the
 * kinds' counts add up to no number of places. As of the year the lists are read.
 */
export function useKindCounts(worldViewId: number | undefined, parentId: number | null): KindCounts | null {
  const kindId = useAppAddress().address?.kindId ?? null;
  const year = usePastYear();
  const asks = kindId !== null && worldViewId !== undefined;
  const { data: kinds } = useQuery({ queryKey: queryKeys.experiences.kinds, queryFn: fetchExperienceKinds, staleTime: 300_000, enabled: asks });
  const { data: counts } = useQuery({
    queryKey: queryKeys.discover.regionCounts(worldViewId, parentId, year),
    queryFn: () => (year === null
      ? fetchExperienceRegionCounts(worldViewId!, parentId ?? undefined)
      : fetchPastRegionCounts(worldViewId!, parentId ?? undefined, year)),
    staleTime: 120_000,
    enabled: asks,
  });
  const kindName = kinds?.find(kind => kind.id === kindId)?.name;
  return useMemo(() => (kindId === null || !kindName || !counts ? null : {
    kindName, of: new Map(counts.map(region => [region.region_id, region.kind_counts[kindId] ?? 0])),
  }), [counts, kindName, kindId]);
}
