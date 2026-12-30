/** The region's works, all of them or those a place on the map shows, waiting for their reader as the list of places does. */
import { useCallback, useMemo, useState } from 'react';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { useNavigation } from '../../hooks/useNavigation';
import { useRegionWorks } from '../../hooks/useRegionWorks';
import { viewWithFarIslands } from '../../utils/viewBounds';
import { useKeptView } from '../ExperienceList/useKeptView';
import { useViewQuestion } from '../ExperienceList/useViewQuestion';

export function useWorksInView(regionId: number | null, narrowed: { venueId: number | null; search: string }, isReading: boolean) {
  const { viewBounds, showView } = useExperienceContext();
  const { selectedRegion } = useNavigation();
  const mapView = useMemo(() => viewWithFarIslands(viewBounds, selectedRegion), [viewBounds, selectedRegion]);
  const { view, isBehind, catchUp } = useKeptView(mapView, regionId, isReading);
  // Held as the region it was asked in, as the places' choice is (`useInViewFilter`).
  const [wholeIn, setWholeIn] = useState<number | null>(null);
  const followsMap = wholeIn === null || wholeIn !== regionId;

  const { question, isSettled } = useViewQuestion(followsMap ? view : null);
  const read = useRegionWorks(regionId, { ...narrowed, view: question }, isSettled);
  // What catching up would list: the very page the list then shows, so the press waits for nothing.
  const waits = followsMap && isBehind;
  const onMap = useViewQuestion(waits ? mapView : null);
  const isAsked = waits && onMap.isSettled && onMap.question !== null;
  const now = useRegionWorks(regionId, { ...narrowed, view: onMap.question }, isAsked);

  const waiting = useMemo(() => {
    if (!isAsked) return null;
    // Nothing is known of the new view, but the list is not of it: the reader is told so and may ask again.
    if (now.isError) return { onMap: null, venueIds: undefined };
    if (!now.isSuccess || now.isPlaceholderData) return null;
    // Behind only where catching up would change the list.
    if (now.total === read.total && now.works.every((work, at) => read.works[at]?.id === work.id)) return null;
    return { onMap: now.total, venueIds: new Set(now.venues.filter(venue => venue.in_view).map(venue => venue.id)) };
  }, [isAsked, now.isError, now.isSuccess, now.isPlaceholderData, now.total, now.works, now.venues, read.total, read.works]);
  const goBack = useCallback(() => { if (view) showView(view); }, [view, showView]);

  return {
    read, waiting, catchUp, goBack, followsMap,
    withFarIslands: mapView !== viewBounds,
    toggleFollowsMap: () => setWholeIn(followsMap ? regionId : null),
  };
}
