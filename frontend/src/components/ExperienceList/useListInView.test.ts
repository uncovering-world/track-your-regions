import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Experience, NoLongerExperience, ExperienceLocation, DrawnGround } from '../../api/experiences';
import type { RegionTail } from '../../hooks/useRegionTail';
import type { MapView } from '../../utils/viewBounds';
import { useListInView } from './useListInView';

vi.mock('../../hooks/useGroundsInView', () => ({
  GROUNDS_SETTLE_MS: 150,
  useGroundShapes: () => ({}),
}));
vi.mock('./useTailCountsInView', () => ({
  useTailCountsInView: (_region: unknown, _view: unknown, enabled: boolean) =>
    ({ data: enabled ? counted.data : undefined, pending: enabled && counted.pending, failed: enabled && counted.failed }),
}));
const counted = vi.hoisted(() => ({
  data: undefined as { counts: Array<{ kindId: number; type: string; count: number }>; ids: number[] } | undefined,
  pending: false,
  failed: false,
}));
beforeEach(() => { counted.data = undefined; counted.pending = false; counted.failed = false; });

const PRAGUE: MapView = { west: 14.35, south: 50.05, east: 14.50, north: 50.11, zoom: 12 };
const PARIS: MapView = { west: 2.28, south: 48.82, east: 2.42, north: 48.88, zoom: 12 };
const place = (id: number, longitude: number, latitude: number): Experience => ({
  id, name: `Place ${id}`, longitude, latitude, kind_id: 4, kind_name: 'Places of worship', kind_priority: 4,
} as Experience);
const MAIN = [place(1, 14.42, 50.087), place(2, 2.35, 48.85)];
const SHADOWED = [place(3, 14.40, 50.09), place(4, 2.36, 48.86)].map(row => ({ ...row, type: 'church' }));
const GONE = [place(5, 14.41, 50.08), place(6, 2.34, 48.84)] as NoLongerExperience[];
const TAIL: RegionTail = {
  counts: [{ kindId: 4, type: 'church', count: 2 }],
  open: new Set([4]), toggle: vi.fn(), places: new Map([[4, SHADOWED]]), failed: new Set(),
  card: null, find: () => undefined,
};

function render(bounds: MapView | null = PRAGUE, selected: number | null = null) {
  return renderHook(({ viewBounds, selectedExperienceId }) => useListInView({
    experiences: MAIN, tail: TAIL, noLonger: GONE, locations: {}, grounds: {},
    regionId: 7, viewBounds, selectedExperienceId,
  }), { initialProps: { viewBounds: bounds, selectedExperienceId: selected } });
}

const ids = (rows: readonly Experience[]) => rows.map(row => row.id);

describe('the map view across the list and its extra sections', () => {
  it('counts a folded tail by the view without loading its rows, and keeps the way back in both directions', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderHook(() => useListInView({
      experiences: [MAIN[0]], tail: { ...TAIL, open: new Set(), places: new Map() }, noLonger: [],
      locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(result.current.tail.counts[0].count).toBe(1);
    expect(result.current.tail.places.size).toBe(0);
    expect(result.current.outsideView).toBe(0);
    expect(result.current.canToggleRegion).toBe(true);
    act(() => result.current.toggleWholeRegion());
    expect(result.current.tail.counts[0].count).toBe(2);
    expect(result.current.canToggleRegion).toBe(true);
    act(() => result.current.toggleWholeRegion());
    expect(result.current.tail.counts[0].count).toBe(1);
  });

  it('lists the ids the folded count answers, including a ground whose pin is off screen', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [4] };
    const { result } = render();
    expect(ids(result.current.tail.places.get(4)!)).toEqual([4]);
  });

  it('does not call the view empty when a folded tail has places there', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderHook(() => useListInView({
      experiences: [MAIN[1]], tail: { ...TAIL, open: new Set(), places: new Map() }, noLonger: [],
      locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(result.current.listedExperiences).toEqual([]);
    expect(result.current.nothingInView).toBe(false);
  });

  it('does not offer an already listed ground as another hidden place', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [4] };
    const { result } = renderHook(() => useListInView({
      experiences: [], tail: { ...TAIL, counts: counted.data!.counts, places: new Map([[4, [SHADOWED[1]]]]) },
      noLonger: [], locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(ids(result.current.tail.places.get(4)!)).toEqual([4]);
    expect(result.current.outsideView).toBe(0);
    expect(result.current.canToggleRegion).toBe(false);
  });

  it('does not offer a retained open tail card as another hidden place', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderHook(() => useListInView({
      experiences: [], tail: TAIL, noLonger: [], locations: {}, grounds: {},
      regionId: 7, selectedExperienceId: 4, viewBounds: PRAGUE,
    }));
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3, 4]);
    expect(result.current.outsideView).toBe(0);
    expect(result.current.hasHiddenTail).toBe(false);
    expect(result.current.canToggleRegion).toBe(false);
  });

  it.each(['pending', 'failed', 'empty', 'no tail'] as const)('reports an empty view only after confirming a folded tail: %s', state => {
    counted.pending = state === 'pending';
    counted.failed = state === 'failed';
    if (state === 'empty') counted.data = { counts: [], ids: [] };
    const { result } = renderHook(() => useListInView({
      experiences: [MAIN[1]], tail: { ...TAIL, counts: state === 'no tail' ? [] : TAIL.counts, places: new Map() },
      noLonger: [], locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(result.current.nothingInView).toBe(state === 'empty' || state === 'no tail');
  });

  it.each(['pending', 'failed', 'empty', 'matches'] as const)('handles a region with only folded tails: %s', state => {
    counted.pending = state === 'pending';
    counted.failed = state === 'failed';
    if (state === 'empty') counted.data = { counts: [], ids: [] };
    if (state === 'matches') counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderHook(() => useListInView({
      experiences: [], tail: { ...TAIL, open: new Set(), places: new Map() }, noLonger: [],
      locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(result.current.nothingInView).toBe(state === 'empty');
    act(() => result.current.toggleWholeRegion());
    expect(result.current.nothingInView).toBe(false);
    expect(result.current.tail.counts[0].count).toBe(2);
  });

  it('filters both extra sections and follows a pan without changing the held rows', () => {
    const { result, rerender } = render();
    expect(ids(result.current.listedExperiences)).toEqual([1]);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3]);
    expect(ids(result.current.noLongerRows)).toEqual([5]);
    expect(result.current.outsideView).toBe(3);
    expect(result.current.totalByKind.get('Places of worship')).toBe(2);

    rerender({ viewBounds: PARIS, selectedExperienceId: null });
    expect(ids(result.current.listedExperiences)).toEqual([2]);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([4]);
    expect(ids(result.current.noLongerRows)).toEqual([6]);
    expect(ids(TAIL.places.get(4)!)).toEqual([3, 4]);
  });

  it.each([4, 6])('keeps open card %s even outside the view and does not count it as hidden', selected => {
    const { result } = render(PRAGUE, selected);
    const rows = [...result.current.tail.places.values()].flat().concat(result.current.noLongerRows);
    expect(ids(rows)).toContain(selected);
    expect(result.current.outsideView).toBe(2);
  });

  it('restores and filters all three sets with the same control', () => {
    const { result } = render();
    act(() => result.current.toggleWholeRegion());
    expect(ids(result.current.listedExperiences)).toEqual([1, 2]);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3, 4]);
    expect(ids(result.current.noLongerRows)).toEqual([5, 6]);
    expect(result.current.outsideView).toBe(3);
    act(() => result.current.toggleWholeRegion());
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3]);
    expect(ids(result.current.noLongerRows)).toEqual([5]);
  });

  it('leaves all rows available without a map view', () => {
    const { result } = render(null);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3, 4]);
    expect(ids(result.current.noLongerRows)).toEqual([5, 6]);
    expect(result.current.outsideView).toBe(0);
  });

  it('offers the way back even when only extra sections have off-screen places, counting a place once', () => {
    counted.data = { counts: [], ids: [] };
    const { result } = renderHook(() => useListInView({
      experiences: [], tail: { ...TAIL, places: new Map([[4, SHADOWED], [7, SHADOWED]]) }, noLonger: GONE,
      locations: {}, grounds: {}, regionId: 7, selectedExperienceId: null,
      viewBounds: { west: 20, east: 21, south: 20, north: 21, zoom: 12 },
    }));
    expect(result.current.nothingInView).toBe(true);
    expect(result.current.outsideView).toBe(4);
    act(() => result.current.toggleWholeRegion());
    expect(result.current.nothingInView).toBe(false);
    expect(result.current.noLongerRows).toHaveLength(2);
  });

  it('reads the tail cards’ points and grounds as the map draws them', () => {
    const whole = { ...SHADOWED[1], has_parts: true, longitude: null, latitude: null };
    const ground: DrawnGround = {
      pin: [2.36, 48.86], extent: [14.3, 50, 14.6, 50.2], shape_min_zoom: 10,
      geometry: { type: 'MultiPolygon', coordinates: [[[[14.3, 50], [14.6, 50], [14.6, 50.2], [14.3, 50.2], [14.3, 50]]]] },
    } as DrawnGround;
    const { result } = renderHook(() => useListInView({
      experiences: [], tail: { ...TAIL, places: new Map([[4, [whole]]]) }, noLonger: GONE,
      locations: { [whole.id]: [{ longitude: 14.42, latitude: 50.087, in_region: true } as ExperienceLocation] },
      grounds: { [GONE[1].id]: ground }, regionId: 7, selectedExperienceId: null, viewBounds: PRAGUE,
    }));
    expect(ids(result.current.tail.places.get(4)!)).toEqual([whole.id]);
    expect(ids(result.current.noLongerRows)).toEqual([5, 6]);
    expect(result.current.nothingInView).toBe(false);
  });
});
