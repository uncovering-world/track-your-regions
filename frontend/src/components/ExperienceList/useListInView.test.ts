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

const base = { isNamed: false, isReading: false, experiences: MAIN, tail: TAIL, noLonger: GONE, locations: {}, grounds: {}, regionId: 7 };

const renderIn = (over: Partial<Parameters<typeof useListInView>[0]> = {}, first: MapView | null = PRAGUE) => renderHook(
  (view: { viewBounds: MapView | null }) => useListInView({ ...base, selectedExperienceId: null, ...over, ...view }),
  { initialProps: { viewBounds: first } },
);

const ids = (rows: readonly Experience[]) => rows.map(row => row.id);

describe('the map view across the list and its folded sections', () => {
  it('lists everything of the region once the reader asks for it', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderIn();
    act(() => result.current.toggleFollowsMap());
    expect(ids(result.current.listedExperiences)).toEqual([1, 2]);
    expect(result.current.tail.counts[0].count).toBe(2);
    expect(ids(result.current.noLongerRows)).toEqual([5, 6]);
  });

  it('says that some of what is folded lies outside the map, while the list follows it', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderIn({ noLonger: [] });
    expect(result.current.hidesFolded).toBe(true);
    act(() => result.current.toggleFollowsMap());
    expect(result.current.hidesFolded).toBe(false);
  });

  it('counts a folded tail by the view without loading its rows', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [3] };
    const { result } = renderIn({ tail: { ...TAIL, open: new Set(), places: new Map() } });
    expect(result.current.tail.counts[0].count).toBe(1);
    expect(result.current.tail.places.size).toBe(0);
  });

  it('lists the ids the folded count answers, including a ground whose pin is off screen', () => {
    counted.data = { counts: [{ kindId: 4, type: 'church', count: 1 }], ids: [4] };
    expect(ids(renderIn().result.current.tail.places.get(4)!)).toEqual([4]);
  });

  it.each([['pending', 'pending'], ['failed', 'failed'], ['ready', 'ready']] as const)('says how the count of the tail stands: %s', (state, expected) => {
    counted.pending = state === 'pending';
    counted.failed = state === 'failed';
    expect(renderIn().result.current.tailCountState).toBe(expected);
  });

  it('filters both folded sections and follows a pan without changing the held rows', () => {
    const { result, rerender } = renderIn();
    expect(ids(result.current.listedExperiences)).toEqual([1]);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([3]);
    expect(ids(result.current.noLongerRows)).toEqual([5]);

    rerender({ viewBounds: PARIS });
    expect(ids(result.current.listedExperiences)).toEqual([2]);
    expect(ids(result.current.tail.places.get(4)!)).toEqual([4]);
    expect(ids(result.current.noLongerRows)).toEqual([6]);
    expect(ids(TAIL.places.get(4)!)).toEqual([3, 4]);
  });

  it('keeps nothing before the first view of a region, and waits from then on', () => {
    const { result, rerender } = renderIn({ isReading: true }, null);
    expect(ids(result.current.listedExperiences)).toEqual([1, 2]);
    rerender({ viewBounds: PRAGUE });
    expect(ids(result.current.listedExperiences)).toEqual([1]);
    expect(result.current.waiting).toBeNull();
    rerender({ viewBounds: PARIS });
    expect(ids(result.current.listedExperiences)).toEqual([1]);
    expect(result.current.waiting).toMatchObject({ onMap: 1, listedView: PRAGUE });
  });

  it('counts no points once the map is under the heat, though the list keeps its nearer view', () => {
    const { result, rerender } = renderIn({ isReading: true });
    expect(result.current.points).toBe(1);
    rerender({ viewBounds: { west: 5, south: 45, east: 25, north: 55, zoom: 4 } });
    expect(ids(result.current.listedExperiences)).toEqual([1]);
    expect(result.current.points).toBeNull();
  });

  it('knows which of the folded places left the map too, and counts only the list’s own', () => {
    const { result, rerender } = renderIn({ isReading: true });
    rerender({ viewBounds: PARIS });
    expect(result.current.waiting?.onMap).toBe(1);
    expect(result.current.waiting?.offMap).toEqual(new Set([1, 3, 5]));
  });

  it.each([4, 6])('keeps the open place %s even outside the view', selected => {
    const { result } = renderIn({ selectedExperienceId: selected });
    const rows = [...result.current.tail.places.values()].flat().concat(result.current.noLongerRows);
    expect(ids(rows)).toContain(selected);
  });

  it('reads the tail cards’ points and grounds as the map draws them', () => {
    const whole = { ...SHADOWED[1], has_parts: true, longitude: null, latitude: null };
    const ground: DrawnGround = {
      pin: [2.36, 48.86], extent: [14.3, 50, 14.6, 50.2], shape_min_zoom: 10,
      geometry: { type: 'MultiPolygon', coordinates: [[[[14.3, 50], [14.6, 50], [14.6, 50.2], [14.3, 50.2], [14.3, 50]]]] },
    } as DrawnGround;
    const { result } = renderIn({
      experiences: [], tail: { ...TAIL, places: new Map([[4, [whole]]]) },
      locations: { [whole.id]: [{ longitude: 14.42, latitude: 50.087, in_region: true } as ExperienceLocation] },
      grounds: { [GONE[1].id]: ground },
    });
    expect(ids(result.current.tail.places.get(4)!)).toEqual([whole.id]);
    expect(ids(result.current.noLongerRows)).toEqual([5, 6]);
  });
});
