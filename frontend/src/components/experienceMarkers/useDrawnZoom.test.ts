import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { DRAWN_ZOOM_STATE } from './groundLayers';
import { useDrawnZoom } from './useDrawnZoom';

/** A map whose zoom a test moves, holding a global state as MapLibre does: none before its style is read. */
function stubMap(zoom: number, isLoaded = true) {
  const heard = new Map<string, (event: object) => void>();
  let state: Record<string, unknown> = {};
  const map = {
    style: { _loaded: isLoaded },
    getZoom: () => zoom,
    getGlobalState: () => state,
    setGlobalStateProperty: vi.fn((name: string, value: unknown) => { state[name] = value; }),
    on: (event: string, go: (event: object) => void) => { heard.set(event, go); },
    off: (event: string) => { heard.delete(event); },
  };
  const written = () => map.setGlobalStateProperty.mock.calls.map(([name, value]) => (name === DRAWN_ZOOM_STATE ? value : name));
  return {
    map: map as unknown as maplibregl.Map, heard, written,
    zoomTo: (next: number, event = {}) => { zoom = next; heard.get('zoom')?.(event); },
    readStyle: () => { state = {}; map.style._loaded = true; heard.get('style.load')?.({}); },
  };
}

describe('the number the dots and outlines change by (ADR-0330)', () => {
  it('follows the camera during the movement, in quarters, and is written only as the quarter changes', () => {
    const { map, written, zoomTo } = stubMap(9.9);
    renderHook(() => useDrawnZoom(map));
    for (const zoom of [9.95, 10.01, 10.1, 10.24, 10.26, 10.4]) zoomTo(zoom);
    expect(written()).toEqual([9.75, 10, 10.25]);
  });

  it('is the same at one view, zoomed in or out to it', () => {
    const { map, zoomTo } = stubMap(9);
    renderHook(() => useDrawnZoom(map));
    zoomTo(10.6);
    const onTheWayIn = map.getGlobalState()[DRAWN_ZOOM_STATE];
    zoomTo(12.3);
    zoomTo(10.6);
    expect(map.getGlobalState()[DRAWN_ZOOM_STATE]).toBe(onTheWayIn);
  });

  it('is written once the style is read, and again to one read anew', () => {
    const { map, written, readStyle, zoomTo } = stubMap(10.3, false);
    renderHook(() => useDrawnZoom(map));
    zoomTo(10.3);
    expect(written()).toEqual([]);
    readStyle();
    readStyle();
    expect(written()).toEqual([10.25, 10.25]);
  });

  it('passes over a frame reckoned without a drawing, and stops with the map', () => {
    const { map, written, heard, zoomTo } = stubMap(10);
    const { unmount } = renderHook(() => useDrawnZoom(map));
    zoomTo(3, { isReckoned: true });
    expect(written()).toEqual([10]);
    unmount();
    expect(heard.size).toBe(0);
  });
});
