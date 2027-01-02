/** The region's list and its folded sections, all of the region or all of what is on the map. */
import { useMemo } from 'react';
import type { Experience, ExperienceLocation, PlaceGround } from '../../api/experiences';
import type { SectionExperience } from '../shared/sectionMarks';
import type { RegionTail } from '../../hooks/useRegionTail';
import { tailPins } from '../../hooks/useRegionTail';
import type { MapView } from '../../utils/viewBounds';
import { useIdsInView, useInViewFilter } from './useInViewFilter';
import { MARKER_FADE_START } from '../experienceMarkers/layers';
import { pointCount } from './inView';
import { useKeptView } from './useKeptView';
import { useTailCountsInView } from './useTailCountsInView';

const countOf = (tail: RegionTail) => tail.counts.reduce((sum, entry) => sum + entry.count, 0);

export function useListInView(opts: {
  experiences: Experience[];
  tail: RegionTail;
  noLonger: readonly SectionExperience[];
  locations: Record<number, ExperienceLocation[]>;
  grounds: Readonly<Record<number, PlaceGround>>;
  viewBounds: MapView | null;
  regionId: number | null;
  selectedExperienceId: number | null;
  isNamed: boolean;
  /** The reader is looking at the list, so the map's movements wait (`useKeptView`). */
  isReading: boolean;
  /** Places listed wherever the map stands (`useInViewFilter`). */
  keptIds?: ReadonlySet<number>;
}) {
  const { experiences, tail, noLonger, locations, grounds, regionId, selectedExperienceId, isNamed, isReading } = opts;
  const { view: viewBounds, isBehind, catchUp } = useKeptView(opts.viewBounds, regionId, isReading);
  const all = useMemo(() => {
    const listed = [...experiences, ...tailPins(experiences, tail.places)];
    return [...listed, ...tailPins(listed, new Map([[0, [...noLonger]]]))];
  }, [experiences, tail.places, noLonger]);
  const view = useInViewFilter(all, locations, viewBounds, regionId, selectedExperienceId, grounds, isNamed, opts.keptIds);
  const onMapNow = useIdsInView(all, locations, isBehind && view.followsMap ? opts.viewBounds : null, regionId, grounds);
  const counted = useTailCountsInView(regionId, viewBounds, view.followsMap && viewBounds !== null && tail.counts.length > 0);
  const tailVisible = useMemo(() => counted.data ? new Set(counted.data.ids) : null, [counted.data]);
  const visible = useMemo(() => new Set(view.listedExperiences.map(exp => exp.id)), [view.listedExperiences]);
  const listedExperiences = useMemo(() => experiences.filter(exp => visible.has(exp.id)), [experiences, visible]);
  // Under the heat the map marks no point for each place, whichever view the list was kept at.
  const isUnderHeat = opts.viewBounds !== null && opts.viewBounds.zoom < MARKER_FADE_START;
  const points = useMemo(() => {
    if (isUnderHeat) return null;
    return pointCount(listedExperiences, locations, view.followsMap ? viewBounds : null, grounds);
  }, [listedExperiences, locations, viewBounds, view.followsMap, grounds, isUnderHeat]);
  const noLongerRows = useMemo(() => noLonger.filter(exp => visible.has(exp.id)), [noLonger, visible]);
  const visibleTail = useMemo(() => ({
    ...tail,
    counts: counted.data?.counts ?? tail.counts,
    places: new Map([...tail.places].map(([kindId, rows]) => [kindId, rows.filter(exp =>
      exp.id === selectedExperienceId || (tailVisible ?? visible).has(exp.id))])),
  }), [tail, visible, tailVisible, counted.data, selectedExperienceId]);
  const waiting = useMemo(() => {
    if (onMapNow === null) return null;
    const next = experiences.filter(exp => onMapNow.has(exp.id));
    // Behind only where catching up would change the list.
    if (next.length === listedExperiences.length && listedExperiences.every(exp => onMapNow.has(exp.id))) return null;
    return { onMap: next.length, offMap: new Set(all.filter(exp => !onMapNow.has(exp.id)).map(exp => exp.id)), listedView: viewBounds };
  }, [onMapNow, experiences, listedExperiences, all, viewBounds]);
  let tailCountState: 'ready' | 'pending' | 'failed' = 'ready';
  if (counted.pending) tailCountState = 'pending';
  else if (counted.failed) tailCountState = 'failed';
  const hidesFolded = view.followsMap
    && (noLongerRows.length < noLonger.length || countOf(visibleTail) < countOf(tail));
  return { ...view, waiting, catchUp, listedExperiences, points, hidesFolded, tail: visibleTail, noLongerRows, tailCountState };
}
