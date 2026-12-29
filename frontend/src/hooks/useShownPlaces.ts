import { useCallback, useMemo } from 'react';
import type { Experience } from '../api/experiences';
import { isPlaceShown } from '../components/experienceMarkers/buildMarkers';
import { nameHolds, shownInKind } from '../utils/placeKinds';
import { useExperienceContext } from './useExperienceContext';
import { useWorkVenueIds } from './useRegionWorks';
import { useVisitedExperiences } from './useVisitedExperiences';

/** The open place's id where the choice would leave it out: it stays, since the reader is on its page. */
function useSpared(keeps: (place: Experience) => boolean): number | null {
  const { selectedExperienceId, getExperienceById } = useExperienceContext();
  const open = selectedExperienceId === null ? undefined : getExperienceById(selectedExperienceId);
  return open !== undefined && !keeps(open) ? open.id : null;
}

/**
 * Whether what the reader chose apart from the kinds leaves a place: what they have not seen, what
 * is new, a name, by what the chosen kind calls the place. It holds for the folded places too, on the
 * map as in the list. The open place always passes. While works are listed, only the places that show
 * one pass, whatever was chosen among the places.
 *
 * The map builds every dot on this function, so another open place changes it only where that place
 * would not pass by itself.
 */
export function usePassesFilter(): (place: Experience) => boolean {
  const { placeFilter: { kindId, notSeen, onlyNew, name } } = useExperienceContext();
  const { visitedStatusOf } = useVisitedExperiences();
  const workVenues = useWorkVenueIds();
  const fits = useCallback((place: Experience) => workVenues?.has(place.id) ?? (
    (!notSeen || visitedStatusOf(place.id) !== 'visited')
    && (!onlyNew || place.is_new === true)
    && (name.trim() === '' || nameHolds((kindId !== null && shownInKind(place, kindId)) || place, name))
  ), [workVenues, kindId, notSeen, onlyNew, name, visitedStatusOf]);
  const spared = useSpared(fits);
  return useCallback(place => place.id === spared || fits(place), [spared, fits]);
}

/**
 * What of the region the reader asked to see, which the list and the map both draw: one kind or
 * every one, as it is narrowed, less what `usePassesFilter` leaves out. The open place stays.
 */
export function useShownPlaces(places: readonly Experience[]): Experience[] {
  const { placeFilter: { kindId }, kindNarrowings } = useExperienceContext();
  const passes = usePassesFilter();
  const fits = useCallback(
    (place: Experience) => isPlaceShown(place, kindId, kindNarrowings) && passes(place), [kindId, kindNarrowings, passes],
  );
  const spared = useSpared(fits);
  return useMemo(() => places.filter(place => place.id === spared || fits(place)), [places, spared, fits]);
}
