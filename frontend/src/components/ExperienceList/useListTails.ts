/**
 * The region list's groups with their tails (ADR-0172, #2201): the groups a
 * crowded kind needs added (`withTailGroups`) and each group's tail row
 * (`tailSections`), from the tail `useRegionTail` holds.
 *
 * The kinds' names are read only where a crowded kind has no place in the
 * region's list to name it — the kinds read the world layer already holds.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceKinds } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import type { RegionTail } from '../../hooks/useRegionTail';
import type { KindTypeEntry } from '../../utils/kindTypeIndex';
import type { Narrowing } from '../../utils/typeChoices';
import type { KindGroup } from './kindRows';
import { tailSections, withTailGroups, type TailKind, type TailSection } from './tailRows';

const NO_KINDS: readonly TailKind[] = [];

export function useListTails(opts: {
  /** The list's groups before a type narrows them. */
  groups: KindGroup[];
  tail: RegionTail;
  kindTypeIndex: ReadonlyMap<string, KindTypeEntry>;
  kindNarrowings: ReadonlyMap<string, Narrowing>;
  selectedExperienceId: number | null;
  countsInView?: boolean;
  countState?: 'ready' | 'pending' | 'failed';
}): {
  groups: KindGroup[];
  sections: ReadonlyMap<string, TailSection>;
} {
  const { groups, tail, kindTypeIndex, kindNarrowings, selectedExperienceId, countsInView = false, countState = 'ready' } = opts;
  const kindIdsInRegion = useMemo(
    () => new Set([...kindTypeIndex.values()].map(entry => entry.kindId)),
    [kindTypeIndex],
  );
  const unnamed = tail.counts.some(entry => !kindIdsInRegion.has(entry.kindId)
    || (countsInView && !groups.some(group => kindTypeIndex.get(group.kindName)?.kindId === entry.kindId)));
  const { data: kindsData } = useQuery({
    queryKey: queryKeys.experiences.kinds,
    queryFn: fetchExperienceKinds,
    enabled: unnamed,
  });
  const kinds = useMemo<readonly TailKind[]>(
    () => kindsData?.map(kind => ({ id: kind.id, name: kind.name, priority: kind.display_priority })) ?? NO_KINDS,
    [kindsData],
  );

  const withTails = useMemo(
    () => withTailGroups(groups, tail.counts, countsInView ? new Set() : new Set(kindTypeIndex.keys()), kinds, tail.card, tail.places),
    [groups, tail.counts, tail.card, tail.places, kindTypeIndex, kinds, countsInView],
  );

  const sections = useMemo(() => {
    const kindIdOf = new Map<string, number>(kinds.map(kind => [kind.name, kind.id]));
    for (const [name, entry] of kindTypeIndex) kindIdOf.set(name, entry.kindId);
    if (tail.card) kindIdOf.set(tail.card.kind_name, tail.card.kind_id);
    return tailSections({
      groupNames: withTails.map(group => group.kindName),
      kindIdOf,
      counts: tail.counts,
      kindNarrowings,
      open: tail.open,
      places: tail.places,
      failed: tail.failed,
      keepId: selectedExperienceId,
      countState,
    });
  }, [withTails, kinds, kindTypeIndex, kindNarrowings, tail.counts, tail.open, tail.places, tail.failed, tail.card, selectedExperienceId, countState]);

  return { groups: withTails, sections };
}
