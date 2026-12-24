import { useCallback, useMemo } from 'react';
import type { Experience } from '../api/experiences';
import { isPlaceShown } from '../components/experienceMarkers/buildMarkers';
import { nameHolds, shownInKind } from '../utils/placeKinds';
import { useExperienceContext } from './useExperienceContext';
import { useWorkVenueIds } from './useRegionWorks';
import { useVisitedExperiences } from './useVisitedExperiences';

/**
 * Whether what the reader chose apart from the kinds leaves a place: what they have not seen, what
 * is new, a name, by what the chosen kind calls the place. It holds for the folded places too, on the
 * map as in the list. The open place always passes, since the reader is on its page. While works are
 * listed, only the places that show one pass, whatever was chosen among the places.
 */
export function usePassesFilter(): (place: Experience) => boolean {
  const { placeFilter: { kindId, notSeen, onlyNew, name }, selectedExperienceId } = useExperienceContext();
  const { visitedStatusOf } = useVisitedExperiences();
  const workVenues = useWorkVenueIds();
  return useCallback(place => place.id === selectedExperienceId || (workVenues?.has(place.id) ?? (
    (!notSeen || visitedStatusOf(place.id) !== 'visited')
    && (!onlyNew || place.is_new === true)
    && (name.trim() === '' || nameHolds((kindId !== null && shownInKind(place, kindId)) || place, name))
  )), [workVenues, kindId, notSeen, onlyNew, name, selectedExperienceId, visitedStatusOf]);
}

/**
 * What of the region the reader asked to see, which the list and the map both draw: one kind or
 * every one, as it is narrowed, less what `usePassesFilter` leaves out. The open place stays.
 */
export function useShownPlaces(places: readonly Experience[]): Experience[] {
  const { placeFilter, kindNarrowings, selectedExperienceId } = useExperienceContext();
  const passes = usePassesFilter();
  return useMemo(() => places.filter(place => place.id === selectedExperienceId
    || (isPlaceShown(place, placeFilter.kindId, kindNarrowings) && passes(place))), [places, placeFilter.kindId, kindNarrowings, selectedExperienceId, passes]);
}
