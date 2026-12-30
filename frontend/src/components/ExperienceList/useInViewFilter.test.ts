import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInViewFilter } from './useInViewFilter';
import { askAhead, askForOpening } from '../experienceMarkers/groundsView';
import type { MapView } from '../../utils/viewBounds';
import type { Experience } from '../../api/experiences';

// The outlines read for the view: none in these regions, and no request; the
// questions asked are kept.
const asked = vi.hoisted(() => ({ queries: [] as unknown[] }));
vi.mock('../../hooks/useGroundsInView', () => ({
  GROUNDS_SETTLE_MS: 150,
  useGroundShapes: (_regionId: number | null, query: unknown) => {
    asked.queries.push(query);
    return {};
  },
}));

const exp = (id: number, longitude: number, latitude: number, kind = 'UNESCO') =>
  ({ id, name: `E${id}`, longitude, latitude, kind_name: kind } as Experience);

const PRAGUE: MapView = { west: 14.35, south: 50.05, east: 14.50, north: 50.11, zoom: 12 };
/** Two in Prague, one in Paris, one in Vienna. */
const REGION = [exp(1, 14.42, 50.087), exp(2, 2.35, 48.85), exp(3, 14.40, 50.09), exp(4, 16.37, 48.21)];

interface Asked { bounds: MapView | null; regionId: number | null; selected: number | null; isNamed?: boolean }

const render = (bounds: MapView | null, regionId: number | null = 7, selected: number | null = null) =>
  renderHook(
    (props: Asked) =>
      useInViewFilter(REGION, {}, props.bounds, props.regionId, props.selected, undefined, props.isNamed),
    { initialProps: { bounds, regionId, selected } as Asked },
  );

const listed = ({ result }: ReturnType<typeof render>) => result.current.listedExperiences.map(e => e.id);

describe('useInViewFilter', () => {
  it('lists what the view holds, and the whole region once the reader asks', () => {
    const rendered = render(PRAGUE);
    expect(listed(rendered)).toEqual([1, 3]);
    act(() => rendered.result.current.toggleFollowsMap());
    expect(listed(rendered)).toEqual([1, 2, 3, 4]);
    act(() => rendered.result.current.toggleFollowsMap());
    expect(listed(rendered)).toEqual([1, 3]);
  });

  it('reads no outline while the whole region is listed', () => {
    vi.useFakeTimers();
    try {
      const rendered = render(PRAGUE);
      act(() => rendered.result.current.toggleFollowsMap());
      asked.queries = [];
      act(() => { vi.advanceTimersByTime(150); });
      expect(asked.queries.filter(Boolean)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the places of a widened view, and asks for the outlines of what the map shows', () => {
    vi.useFakeTimers();
    try {
      render(PRAGUE);
      act(() => { vi.advanceTimersByTime(150); });
      const ofTheMap = asked.queries.at(-1);
      expect(ofTheMap).toBeTruthy();
      const rendered = render({ ...PRAGUE, west: 2, south: 48, east: 17, shown: PRAGUE });
      expect(listed(rendered)).toEqual([1, 2, 3, 4]);
      act(() => { vi.advanceTimersByTime(150); });
      expect(asked.queries.at(-1)).toEqual(ofTheMap);
    } finally {
      vi.useRealTimers();
    }
  });

  it('looks for a name in the whole region, wherever the map stands', () => {
    const rendered = render(PRAGUE);
    rendered.rerender({ bounds: PRAGUE, regionId: 7, selected: null, isNamed: true });
    expect(listed(rendered)).toEqual([1, 2, 3, 4]);
  });

  it('lists the whole region while the map has not said what it shows', () => {
    expect(listed(render(null))).toEqual([1, 2, 3, 4]);
  });

  it('does not carry the ask into another region', () => {
    const rendered = render(PRAGUE);
    act(() => rendered.result.current.toggleFollowsMap());
    rendered.rerender({ bounds: PRAGUE, regionId: 8, selected: null });
    expect(rendered.result.current.followsMap).toBe(true);
    expect(listed(rendered)).toEqual([1, 3]);
  });

  it('keeps the open place listed after the map drifts off it', () => {
    expect(listed(render(PRAGUE, 7, 2))).toEqual([1, 2, 3]);
  });

  it('asks for the outlines by the question the map holds, so a zoom-in within its whole zoom asks nothing past what the map asked as the zoom started', () => {
    vi.useFakeTimers();
    try {
      asked.queries = [];
      const { rerender } = render(PRAGUE);
      act(() => { vi.advanceTimersByTime(150); });
      const opening = askForOpening(PRAGUE.zoom, PRAGUE);
      expect(asked.queries.at(-1)).toEqual(opening.question);
      // Half a zoom closer, about the same centre: the map holds what it asked as the zoom started, and the list comes to it.
      const closer: MapView = { west: 14.39, south: 50.07, east: 14.46, north: 50.10, zoom: 12.5 };
      rerender({ bounds: closer, regionId: 7, selected: null });
      act(() => { vi.advanceTimersByTime(150); });
      const held = asked.queries.at(-1);
      expect(held).toEqual(askAhead(opening).question);
      rerender({ bounds: { ...closer, zoom: 12.9 }, regionId: 7, selected: null });
      act(() => { vi.advanceTimersByTime(150); });
      expect(asked.queries.at(-1)).toBe(held);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing for the views a fling passes through, only for the one it settles on, as the map does', () => {
    vi.useFakeTimers();
    try {
      asked.queries = [];
      const { rerender } = render(PRAGUE);
      act(() => { vi.advanceTimersByTime(150); });
      const asks = () => new Set(asked.queries.filter(Boolean)).size;
      expect(asks()).toBe(1);
      // Through Vienna to Paris inside one settling window: only Paris is asked.
      rerender({ bounds: { west: 16.3, south: 48.18, east: 16.45, north: 48.24, zoom: 12 }, regionId: 7, selected: null });
      act(() => { vi.advanceTimersByTime(60); });
      rerender({ bounds: { west: 2.28, south: 48.82, east: 2.42, north: 48.88, zoom: 12 }, regionId: 7, selected: null });
      act(() => { vi.advanceTimersByTime(150); });
      expect(asks()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
