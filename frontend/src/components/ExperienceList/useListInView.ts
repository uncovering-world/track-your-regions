/** The region's list and its folded sections, all of the region or all of what is on the map. */
import { useMemo } from 'react';
import type { Experience, ExperienceLocation, PlaceGround } from '../../api/experiences';
import type { SectionExperience } from '../shared/sectionMarks';
import type { RegionTail } from '../../hooks/useRegionTail';
import { tailPins } from '../../hooks/useRegionTail';
import type { MapView } from '../../utils/viewBounds';
import { useInViewFilter } from './useInViewFilter';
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
}) {
  const { experiences, tail, noLonger, locations, grounds, viewBounds, regionId, selectedExperienceId, isNamed } = opts;
  const all = useMemo(() => {
    const listed = [...experiences, ...tailPins(experiences, tail.places)];
    return [...listed, ...tailPins(listed, new Map([[0, [...noLonger]]]))];
  }, [experiences, tail.places, noLonger]);
  const view = useInViewFilter(all, locations, viewBounds, regionId, selectedExperienceId, grounds, isNamed);
  const counted = useTailCountsInView(regionId, viewBounds, view.followsMap && viewBounds !== null && tail.counts.length > 0);
  const tailVisible = useMemo(() => counted.data ? new Set(counted.data.ids) : null, [counted.data]);
  const visible = useMemo(() => new Set(view.listedExperiences.map(exp => exp.id)), [view.listedExperiences]);
  const listedExperiences = useMemo(() => experiences.filter(exp => visible.has(exp.id)), [experiences, visible]);
  const noLongerRows = useMemo(() => noLonger.filter(exp => visible.has(exp.id)), [noLonger, visible]);
  const visibleTail = useMemo(() => ({
    ...tail,
    counts: counted.data?.counts ?? tail.counts,
    places: new Map([...tail.places].map(([kindId, rows]) => [kindId, rows.filter(exp =>
      exp.id === selectedExperienceId || (tailVisible ?? visible).has(exp.id))])),
  }), [tail, visible, tailVisible, counted.data, selectedExperienceId]);
  let tailCountState: 'ready' | 'pending' | 'failed' = 'ready';
  if (counted.pending) tailCountState = 'pending';
  else if (counted.failed) tailCountState = 'failed';
  const hidesFolded = view.followsMap
    && (noLongerRows.length < noLonger.length || countOf(visibleTail) < countOf(tail));
  return { ...view, listedExperiences, hidesFolded, tail: visibleTail, noLongerRows, tailCountState };
}
