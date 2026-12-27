import { useCallback, useMemo } from 'react';
import { isPlaceShown } from '../components/experienceMarkers/buildMarkers';
import { partsUnderWholes } from '../utils/partsUnderWholes';
import type { Narrowing } from '../utils/typeChoices';
import { useExperienceContext } from './useExperienceContext';

/**
 * How many of the places the list has loaded are read under another of them (#3268), of one kind or of every one,
 * which no count of those places takes in. A kind narrowed `by` a type leaves a part out only where its whole passes
 * too, as the list does. In a region whose list is cut these are some of its places, so they say nothing of its total.
 */
export function usePlacesUnderOthers() {
  const { experiences } = useExperienceContext();
  const places = useMemo(() => experiences.filter(place => !place.is_rejected), [experiences]);
  const under = useCallback((kindId: number | null, by: ReadonlyMap<string, Narrowing> = new Map()) => {
    const listed = by.size === 0 ? places : places.filter(place => isPlaceShown(place, kindId, by));
    return partsUnderWholes(listed, kindId);
  }, [places]);
  return {
    under: useMemo(() => under(null), [under]),
    countIn: useCallback((kindId: number, by?: ReadonlyMap<string, Narrowing>) => under(kindId, by).size, [under]),
  };
}
