import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchExperienceKinds, type Experience } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { usePassesFilter } from '../../hooks/useShownPlaces';
import type { RegionTail } from '../../hooks/useRegionTail';
import { usePastYear } from '../shared/pastYear';
import type { SectionExperience } from '../shared/sectionMarks';
import { TAIL_ROW_REASON } from '../shared/tailNotice';
import { noLongerSections } from './noLongerRows';
import { tailSections } from './tailRows';
import { sectionsLead } from './utils';
import type { Fold } from './wallRows';
import { shownInKind } from '../../utils/placeKinds';

/**
 * What ends the list, folded: a crowded city's lesser-known places by kind (ADR-0172), what no
 * longer stands or was not yet listed (ADR-0217 decision 7), and what a curator refused.
 */
export function useFolds({ tail, tailCountState, gone, rejected }: {
  /** The tail as the map leaves it, where the list follows the map. */
  tail: RegionTail;
  tailCountState: 'ready' | 'pending' | 'failed';
  gone: readonly SectionExperience[];
  rejected: readonly Experience[];
}): Fold[] {
  const { placeFilter: { kindId }, kindNarrowings, kindTypeIndex, noLonger, selectedExperienceId } = useExperienceContext();
  const [rejectedOpen, setRejectedOpen] = useState(false);
  const year = usePastYear();
  const passes = usePassesFilter();
  // A crowded kind may have no place in the region's list to name it by.
  const { data: kinds } = useQuery({
    queryKey: queryKeys.experiences.kinds, queryFn: fetchExperienceKinds, enabled: tail.counts.length > 0,
  });

  const lesserKnown = useMemo(() => {
    // The kinds the list itself names stand without the request, which may fail.
    const named = new Map([...kindTypeIndex].map(([name, { kindId: id }]) => [id, { id, name }]));
    for (const kind of kinds ?? []) if (!named.has(kind.id)) named.set(kind.id, kind);
    const crowded = [...named.values()].filter(kind => (kindId === null || kind.id === kindId) && tail.counts.some(count => count.kindId === kind.id));
    const sections = tailSections({
      groupNames: crowded.map(kind => kind.name),
      kindIdOf: new Map(crowded.map(kind => [kind.name, kind.id])),
      counts: tail.counts,
      kindNarrowings,
      open: tail.open,
      places: tail.places,
      failed: tail.failed,
      keepId: selectedExperienceId,
      countState: tailCountState,
    });
    return [...sections.values()].map((section): Fold => ({
      ...section, key: `tail:${section.kindId}`, note: TAIL_ROW_REASON, onToggle: () => tail.toggle(section.kindId),
    }));
  }, [kinds, kindTypeIndex, kindId, tail, kindNarrowings, selectedExperienceId, tailCountState]);

  const past = useMemo(() => {
    const sections = noLongerSections(gone.filter(place => kindId === null || place.kind_id === kindId), noLonger.open, year);
    return [...sections].flatMap(([kindName, ofKind]) => ofKind.map((section, index): Fold => ({
      ...section,
      key: `gone:${section.key}`,
      label: kindId === null ? `${kindName}: ${section.heading.toLowerCase()} (${section.count})` : `${section.heading} (${section.count})`,
      note: section.info,
      lead: index === 0 ? sectionsLead(year, kindTypeIndex.get(kindName)?.size ?? 0, ofKind) : null,
      onToggle: () => noLonger.toggle(section.key),
    })));
  }, [gone, kindId, noLonger, year, kindTypeIndex]);

  const refused = useMemo(
    () => rejected.filter(place => kindId === null || place.kind_id === kindId || shownInKind(place, kindId) !== null), [rejected, kindId],
  );

  const folds = useMemo((): Fold[] => [
    ...lesserKnown,
    ...past,
    ...(refused.length > 0 ? [{
      key: 'rejected', label: `Rejected (${refused.length})`, open: rejectedOpen, places: refused,
      onToggle: () => setRejectedOpen(open => !open),
    }] : []),
  ], [lesserKnown, past, refused, rejectedOpen]);

  // A label counts what the fold keeps back; opened, it lists what the reader chose of that.
  return useMemo(() => folds.map((fold) => {
    const places = fold.places?.filter(passes);
    const emptied = fold.open && places?.length === 0 && (fold.places?.length ?? 0) > 0;
    return { ...fold, places, note: emptied ? 'None of these is what you chose.' : fold.note };
  }), [folds, passes]);
}
