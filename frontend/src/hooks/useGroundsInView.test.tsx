import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as maplibregl from 'maplibre-gl';

/**
 * How a map reads the outlines and lines in its view (ADR-0241): over Potsdam
 * at zoom 12 it asks once, asks again only once the map has rested somewhere
 * new, and keeps the outlines it holds drawn while the next answer is on its
 * way.
 */

const fetchRegionGrounds = vi.hoisted(() => vi.fn());
vi.mock('../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/experiences')>()),
  fetchRegionGrounds,
}));

import { GROUNDS_SETTLE_MS, useGroundsInView } from './useGroundsInView';

const SANSSOUCI = { type: 'MultiPolygon', coordinates: [[[[13.02, 52.40], [13.04, 52.40], [13.04, 52.41], [13.02, 52.40]]]] };
const BABELSBERG = { type: 'MultiPolygon', coordinates: [[[[13.09, 52.40], [13.11, 52.40], [13.11, 52.41], [13.09, 52.40]]]] };

/** A map at rest over a view, whose `moveend` listeners a test fires. */
function stubMap(view: { zoom: number; west: number; south: number; east: number; north: number }) {
  const listeners = new Map<string, Set<(event: object) => void>>();
  const heard = (event: string) => listeners.get(event) ?? new Set();
  const map = {
    getZoom: () => view.zoom,
    getBounds: () => ({ getWest: () => view.west, getSouth: () => view.south, getEast: () => view.east, getNorth: () => view.north }),
    on: (event: string, listener: (event: object) => void) => { listeners.set(event, heard(event).add(listener)); },
    off: (event: string, listener: (event: object) => void) => { heard(event).delete(listener); },
  };
  const moveTo = (next: Partial<typeof view>) => {
    Object.assign(view, next);
    for (const listener of heard('moveend')) listener({});
  };
  const startZoom = (event = {}) => { for (const listener of heard('zoomstart')) listener(event); };
  const listening = () => [...listeners.values()].reduce((sum, each) => sum + each.size, 0);
  return { map: map as unknown as maplibregl.Map, moveTo, startZoom, listening };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  fetchRegionGrounds.mockReset();
});

describe('the outlines and lines a map reads for its view', () => {
  it('asks for the view it opens on, for no more than is drawn in it, over the batch\'s places', async () => {
    fetchRegionGrounds.mockResolvedValue({ shapesByExperience: { 559: SANSSOUCI } });
    const { map } = stubMap({ zoom: 12.6, west: 12.98, south: 52.37, east: 13.12, north: 52.43 });
    const { result } = renderHook(() => useGroundsInView(map, 6737), { wrapper });

    await waitFor(() => expect(result.current).toEqual({ 559: SANSSOUCI }));
    expect(fetchRegionGrounds).toHaveBeenCalledTimes(1);
    const [regionId, query] = fetchRegionGrounds.mock.calls[0];
    expect([regionId, query.zoom]).toEqual([6737, 12.5]);
  });

  it('asks nothing without a map or a region', () => {
    renderHook(() => useGroundsInView(undefined, 6737), { wrapper });
    renderHook(() => useGroundsInView(stubMap({ zoom: 12, west: 13, south: 52, east: 13.1, north: 52.1 }).map, null), { wrapper });
    expect(fetchRegionGrounds).not.toHaveBeenCalled();
  });

  it('asks past the view as the first zoom starts, so an outline is in hand when its dot gives way (ADR-0330)', async () => {
    fetchRegionGrounds.mockResolvedValue({ shapesByExperience: { 559: SANSSOUCI } });
    const { map, moveTo, startZoom } = stubMap({ zoom: 12.4, west: 12.98, south: 52.37, east: 13.12, north: 52.43 });
    renderHook(() => useGroundsInView(map, 6737), { wrapper });
    await waitFor(() => expect(fetchRegionGrounds).toHaveBeenCalledTimes(1));

    // A frame reckoned without a drawing is no zoom of the reader's.
    act(() => startZoom({ isReckoned: true }));
    expect(fetchRegionGrounds).toHaveBeenCalledTimes(1);

    act(() => startZoom());
    await waitFor(() => expect(fetchRegionGrounds).toHaveBeenCalledTimes(2));
    const [[, opening], [, ahead]] = fetchRegionGrounds.mock.calls;
    expect(ahead).toEqual({ box: opening.box, zoom: 14 });

    // The zoom ends within what was asked, and the next one starts there: nothing more is asked.
    act(() => moveTo({ zoom: 12.9, west: 13.0, south: 52.38, east: 13.1, north: 52.42 }));
    act(() => startZoom());
    await new Promise(resolve => setTimeout(resolve, GROUNDS_SETTLE_MS + 50));
    expect(fetchRegionGrounds).toHaveBeenCalledTimes(2);
  });

  it('asks again once the map rests at a new zoom, and keeps what it holds drawn meanwhile', async () => {
    let answer: (value: unknown) => void = () => {};
    fetchRegionGrounds
      .mockResolvedValueOnce({ shapesByExperience: { 559: SANSSOUCI } })
      .mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const { map, moveTo } = stubMap({ zoom: 12.4, west: 12.98, south: 52.37, east: 13.12, north: 52.43 });
    const { result } = renderHook(() => useGroundsInView(map, 6737), { wrapper });
    await waitFor(() => expect(result.current).toEqual({ 559: SANSSOUCI }));

    // A short pan inside the box already read asks nothing.
    act(() => moveTo({ west: 12.981, east: 13.121 }));
    await new Promise(resolve => setTimeout(resolve, GROUNDS_SETTLE_MS + 50));
    expect(fetchRegionGrounds).toHaveBeenCalledTimes(1);

    act(() => moveTo({ zoom: 13.2 }));
    await waitFor(() => expect(fetchRegionGrounds).toHaveBeenCalledTimes(2));
    expect(fetchRegionGrounds.mock.calls[1][1].zoom).toBe(15);
    expect(result.current).toEqual({ 559: SANSSOUCI });

    await act(async () => answer({ shapesByExperience: { 559: SANSSOUCI, 560: BABELSBERG } }));
    await waitFor(() => expect(Object.keys(result.current)).toEqual(['559', '560']));
  });

  it('stops listening to the map once it is gone', () => {
    fetchRegionGrounds.mockResolvedValue({ shapesByExperience: {} });
    const { map, listening } = stubMap({ zoom: 12, west: 13, south: 52, east: 13.1, north: 52.1 });
    const { unmount } = renderHook(() => useGroundsInView(map, 6737), { wrapper });
    expect(listening()).toBe(2);
    unmount();
    expect(listening()).toBe(0);
  });
});
