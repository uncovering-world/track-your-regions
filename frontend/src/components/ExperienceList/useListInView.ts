/** The main list and its extra sections answer the same map view and share its way back. */
import { useMemo } from 'react';
import type { Experience, ExperienceLocation, PlaceGround } from '../../api/experiences';
import type { SectionExperience } from '../shared/sectionMarks';
import type { RegionTail } from '../../hooks/useRegionTail';
import { tailPins } from '../../hooks/useRegionTail';
import type { MapView } from '../../utils/viewBounds';
import { rowsByKindName } from './kindRows';
import { useInViewFilter } from './useInViewFilter';
import { useTailCountsInView } from './useTailCountsInView';

export function useListInView(opts: {
  experiences: Experience[];
  tail: RegionTail;
  noLonger: readonly SectionExperience[];
  locations: Record<number, ExperienceLocation[]>;
  grounds: Readonly<Record<number, PlaceGround>>;
  viewBounds: MapView | null;
  regionId: number | null;
  selectedExperienceId: number | null;
}) {
  const { experiences, tail, noLonger, locations, grounds, viewBounds, regionId, selectedExperienceId } = opts;
  // A place can be shown in one kind and shadowed in another. Count it once
  // in the way back, while leaving its rows in their own sections.
  const all = useMemo(() => {
    const listed = [...experiences, ...tailPins(experiences, tail.places)];
    return [...listed, ...tailPins(listed, new Map([[0, [...noLonger]]]))];
  }, [experiences, tail.places, noLonger]);
  const view = useInViewFilter(all, locations, viewBounds, regionId, selectedExperienceId, grounds);
  const countsInView = view.isFiltered && tail.counts.length > 0;
  const counted = useTailCountsInView(regionId, viewBounds, countsInView);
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
  // Extra sections never contribute to a kind's catalogue total.
  const totalByKind = useMemo(() => rowsByKindName(experiences), [experiences]);
  const shownCount = useMemo(() => new Set([
    ...listedExperiences, ...noLongerRows, ...[...visibleTail.places.values()].flat(),
  ].map(place => place.id)).size, [listedExperiences, noLongerRows, visibleTail.places]);
  const outsideView = counted.data && view.isFiltered ? all.length - shownCount : view.outsideView;
  let tailCountState: 'ready' | 'pending' | 'failed' = 'ready';
  if (counted.pending) tailCountState = 'pending';
  else if (counted.failed) tailCountState = 'failed';
  const hasHiddenTail = counted.data !== undefined && tail.counts.some(entry => {
    const inView = counted.data!.counts.find(row => row.kindId === entry.kindId && row.type === entry.type)?.count ?? 0;
    const keepsCard = selectedExperienceId !== null && !tailVisible!.has(selectedExperienceId) && tail.places.get(entry.kindId)?.some(row =>
      row.id === selectedExperienceId && row.type === entry.type);
    return entry.count > inView + (keepsCard ? 1 : 0);
  });
  return {
    ...view, outsideView, listedExperiences, totalByKind, tail: visibleTail, noLongerRows,
    countsInView,
    tailCountState,
    hasHiddenTail,
    canToggleRegion: outsideView > 0 || hasHiddenTail
      || (view.showWholeRegion && viewBounds !== null && tail.counts.length > 0),
    nothingInView: (all.length > 0 || countsInView) && listedExperiences.length === 0 && noLongerRows.length === 0
      && [...visibleTail.places.values()].every(rows => rows.length === 0)
      && !counted.pending && (!countsInView || counted.data?.ids.length === 0),
  };
}
