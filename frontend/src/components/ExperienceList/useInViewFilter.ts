/**
 * What of a region's list the map shows (#553), unless the reader asks for the whole region or
 * looks for a place by its name.
 */

import { useEffect, useMemo, useState } from 'react';
import { withShapes } from '../../api/experiences';
import type { Experience, ExperienceLocation, GroundsQuery, PlaceGround } from '../../api/experiences';
import { experienceIdsInView } from './inView';
import type { MapView } from '../../utils/viewBounds';
import { GROUNDS_SETTLE_MS, useGroundShapes } from '../../hooks/useGroundsInView';
import { questionForView } from '../experienceMarkers/groundsView';

const NO_GROUNDS: Readonly<Record<number, PlaceGround>> = {};

export interface InViewFilter {
  /** The rows to list: those on the map, or the region's. */
  listedExperiences: Experience[];
  followsMap: boolean;
  toggleFollowsMap: () => void;
}

export function useInViewFilter(
  activeExperiences: Experience[],
  locationsByExperience: Record<number, ExperienceLocation[]>,
  viewBounds: MapView | null,
  regionId: number | null,
  /** The open place, listed wherever the camera goes: the way back from its page lands on it. */
  selectedExperienceId: number | null,
  /**
   * Where the region's places stand on their own outlines or lines, from the
   * region's points read: their outlines and lines are read for the view, the
   * question the map asks, which the cache answers once for both (#2782).
   */
  groundsByExperience: Readonly<Record<number, PlaceGround>> = NO_GROUNDS,
  /** A name is being looked for, which is a question about the whole region. */
  isNamed = false,
): InViewFilter {
  // Held as the region it was asked in: a question about this region, not a standing preference.
  const [wholeIn, setWholeIn] = useState<number | null>(null);
  const followsMap = !isNamed && (wholeIn === null || wholeIn !== regionId);

  // Asked as the map asks it (`useGroundsInView`): once the view has settled,
  // and held while it covers the view, so the two ask one question and a
  // fling's several views ask nothing of either in between.
  const [groundsQuery, setGroundsQuery] = useState<GroundsQuery | null>(null);
  useEffect(() => {
    const timer = setTimeout(
      () => setGroundsQuery(held => (viewBounds && followsMap ? questionForView(held, viewBounds.zoom, viewBounds) : null)),
      GROUNDS_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [viewBounds, followsMap]);
  const shapes = useGroundShapes(regionId, false, groundsQuery);
  const grounds = useMemo(() => withShapes(groundsByExperience, shapes), [groundsByExperience, shapes]);

  const listedExperiences = useMemo(() => {
    if (!followsMap || !viewBounds) return activeExperiences;
    const inView = experienceIdsInView(activeExperiences, locationsByExperience, viewBounds, grounds);
    return activeExperiences.filter(exp => inView.has(exp.id) || exp.id === selectedExperienceId);
  }, [followsMap, viewBounds, activeExperiences, locationsByExperience, grounds, selectedExperienceId]);

  return { listedExperiences, followsMap, toggleFollowsMap: () => setWholeIn(followsMap ? regionId : null) };
}
