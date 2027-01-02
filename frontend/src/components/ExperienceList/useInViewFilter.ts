/**
 * What of a region's list the map shows (#553), unless the reader asks for the whole region or
 * looks for a place by its name.
 */

import { useEffect, useMemo, useState } from 'react';
import { withShapes } from '../../api/experiences';
import type { Experience, ExperienceLocation, PlaceGround } from '../../api/experiences';
import { experienceIdsInView } from './inView';
import type { MapView } from '../../utils/viewBounds';
import { GROUNDS_SETTLE_MS, useGroundShapes } from '../../hooks/useGroundsInView';
import { type AskedGrounds, askForView } from '../experienceMarkers/groundsView';

const NO_IDS: ReadonlySet<number> = new Set();
const NO_GROUNDS: Readonly<Record<number, PlaceGround>> = {};

/** The places the view shows, or null where there is no view to ask. */
export function useIdsInView(
  places: Experience[],
  locationsByExperience: Record<number, ExperienceLocation[]>,
  view: MapView | null,
  regionId: number | null,
  groundsByExperience: Readonly<Record<number, PlaceGround>>,
): ReadonlySet<number> | null {
  // Asked as the map asks it (`useGroundsInView`): once the view has settled,
  // and held while it covers the view, so the two ask one question and a
  // fling's several views ask nothing of either in between. A view widened to
  // far islands asks for what the map shows of it: the places out there are
  // asked at their pins.
  const [asked, setAsked] = useState<AskedGrounds | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(held => (view ? askForView(held, view.zoom, view.shown ?? view) : null)), GROUNDS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [view]);
  const shapes = useGroundShapes(regionId, asked?.question ?? null);
  const grounds = useMemo(() => withShapes(groundsByExperience, shapes), [groundsByExperience, shapes]);
  return useMemo(
    () => (view === null ? null : experienceIdsInView(places, locationsByExperience, view, grounds)), [view, places, locationsByExperience, grounds],
  );
}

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
  /** The places of the person the map shows together, listed wherever the camera goes as the open place is. */
  keptIds: ReadonlySet<number> = NO_IDS,
): InViewFilter {
  // Held as the region it was asked in: a question about this region, not a standing preference.
  const [wholeIn, setWholeIn] = useState<number | null>(null);
  const followsMap = !isNamed && (wholeIn === null || wholeIn !== regionId);

  const inView = useIdsInView(activeExperiences, locationsByExperience, followsMap ? viewBounds : null, regionId, groundsByExperience);
  const listedExperiences = useMemo(
    () => (inView === null ? activeExperiences : activeExperiences.filter(exp => inView.has(exp.id) || exp.id === selectedExperienceId || keptIds.has(exp.id))),
    [inView, activeExperiences, selectedExperienceId, keptIds],
  );

  return { listedExperiences, followsMap, toggleFollowsMap: () => setWholeIn(followsMap ? regionId : null) };
}
