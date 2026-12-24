import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cardPlacesQuery } from '../../api/experienceCardQueries';
import { listedPinsBy, type Experience } from '../../api/experiences';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { useNavigation } from '../../hooks/useNavigation';
import { useRegionLocations } from '../../hooks/useRegionLocations';
import { CARD_BROWSE_THRESHOLD } from '../ExperienceList/CardLocationList';
import { pointStepsOf } from '../ExperienceList/pointSteps';

/** The parts of the open place, and the steps from the open one of them to its neighbours. */
export function usePartsOf(place: Experience) {
  const { regionId, getExperienceById, tail, tailPoints, selectedPointId } = useExperienceContext();
  const { selectedRegion } = useNavigation();
  // A pin that names and pictures nothing its row does is joined to the row (#657). A place of a
  // tail has points of its own, which the region's batch leaves out.
  const { locationsByExperience, locationsResolved: batchResolved } = useRegionLocations(regionId);
  const parts = useMemo(
    () => listedPinsBy({ [place.id]: locationsByExperience[place.id] ?? [] }, getExperienceById)[place.id],
    [locationsByExperience, getExperienceById, place.id],
  );
  const inTail = !(place.id in locationsByExperience) && place.id in tailPoints;
  const locations = inTail ? tailPoints[place.id] : parts;
  // Its points are read on their own, and the page waits for them, or it opens with no part and then moves.
  const tailOnItsWay = tail.card?.id === place.id && !(place.id in locationsByExperience) && !inTail;

  // The open part's steps go through the parts in this region, or through its own group of the list
  // where the list is long enough to draw groups (#1271).
  const { data: openPlaces, isLoading: placesLoading } = useQuery({
    ...cardPlacesQuery(place.id, regionId),
    enabled: selectedPointId !== null && (locations?.length ?? 0) > CARD_BROWSE_THRESHOLD,
  });
  const pointSteps = useMemo(() => {
    if (selectedPointId === null) return null;
    const paths = openPlaces && new Map(openPlaces.locations.map(part => [part.id, part.region_path]));
    return pointStepsOf(locations ?? [], selectedPointId, selectedRegion?.name, paths);
  }, [selectedPointId, locations, openPlaces, selectedRegion?.name]);

  return {
    locations,
    locationsResolved: inTail || (batchResolved && !tailOnItsWay),
    pointSteps,
    // Until the groups are read, a step could leave the open part's own.
    stepsPending: pointSteps === null && placesLoading,
  };
}
