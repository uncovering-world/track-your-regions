import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceKinds, fetchExperienceRegionCounts, fetchPastRegionCounts } from '../api/experiences';
import { queryKeys } from '../api/queryKeys';
import type { Region } from '../types';
import { usePastYear } from '../components/shared/pastYear';
import { useAppAddress } from './useAppAddress';

/** The kind the map shows, by its name, and how many of it each region of one level holds. */
export interface KindCounts {
  kindName: string;
  of: ReadonlyMap<number, number>;
}

/** How many places of each kind every region of one level holds, as of the year the lists are read. */
function useLevelCounts(worldViewId: number | undefined, parentId: number | null, asks: boolean) {
  const year = usePastYear();
  return useQuery({
    queryKey: queryKeys.discover.regionCounts(worldViewId, parentId, year),
    queryFn: () => (year === null
      ? fetchExperienceRegionCounts(worldViewId!, parentId ?? undefined)
      : fetchPastRegionCounts(worldViewId!, parentId ?? undefined, year)),
    staleTime: 120_000,
    enabled: asks && worldViewId !== undefined,
  }).data;
}

/**
 * How many places of each kind the region holds, by the kind's id: for a list that ends before its last
 * place, which cannot count them itself. Undefined until it is asked for and read.
 */
export function useKindsOfRegion(region: Region | null, asks: boolean): Readonly<Record<string, number>> | undefined {
  const counts = useLevelCounts(region?.worldViewId, region?.parentRegionId ?? null, asks && region !== null);
  return counts?.find(row => row.region_id === region?.id)?.kind_counts;
}

/**
 * How many places of the kind the map shows each region of one level holds: 61 World Heritage
 * Sites in Italy. Null while every kind is shown: a place of two kinds is counted in each, so the
 * kinds' counts add up to no number of places. As of the year the lists are read.
 */
export function useKindCounts(worldViewId: number | undefined, parentId: number | null): KindCounts | null {
  const kindId = useAppAddress().address?.kindId ?? null;
  const asks = kindId !== null && worldViewId !== undefined;
  const { data: kinds } = useQuery({ queryKey: queryKeys.experiences.kinds, queryFn: fetchExperienceKinds, staleTime: 300_000, enabled: asks });
  const counts = useLevelCounts(worldViewId, parentId, asks);
  const kindName = kinds?.find(kind => kind.id === kindId)?.name;
  return useMemo(() => (kindId === null || !kindName || !counts ? null : {
    kindName, of: new Map(counts.map(region => [region.region_id, region.kind_counts[kindId] ?? 0])),
  }), [counts, kindName, kindId]);
}
