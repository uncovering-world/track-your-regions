import { useCallback, useMemo } from 'react';
import { partsUnderWholes } from '../utils/partsUnderWholes';
import { useExperienceContext } from './useExperienceContext';
import { useRegionLocations } from './useRegionLocations';

/**
 * How many of the region's places are read under another of them (#3268), of one kind or of every one, which no
 * count of the region's places takes in. A region whose list is cut knows only some of its places, and leaves out none.
 */
export function usePlacesUnderOthers() {
  const { experiences, regionId, regionCut } = useExperienceContext();
  const { locationsByExperience } = useRegionLocations(regionId);
  const places = useMemo(() => experiences.filter(place => !place.is_rejected), [experiences]);
  const under = useCallback((kindId: number | null) => (regionCut ? NONE : partsUnderWholes(places, locationsByExperience, kindId)), [regionCut, places, locationsByExperience]);
  return { under: useMemo(() => under(null), [under]), countIn: useCallback((kindId: number) => under(kindId).size, [under]) };
}

const NONE: ReadonlySet<number> = new Set();
