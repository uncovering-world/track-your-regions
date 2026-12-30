import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { isCircled, setCircledTowns, useCircledTowns } from './circledTowns';
import { heatBeforeTowns, PointedTown, townFeatures, townLayers, townNames } from './TownCircles';
import { LAYER_TOWNS } from './markerUnderPointer';
import type { TownMark } from './townMarks';
import { usePhotos, useTownRule } from './laterCode';

/** A map by the streets, which a test brings away from them. */
const view = vi.hoisted(() => ({ zoom: 14, heard: new Map<string, (event?: unknown) => void>() }));
vi.mock('react-map-gl/maplibre', async original => ({
  ...await original<object>(),
  useMap: () => ({ current: { getMap: () => MAP_IN_VIEW } }),
}));
const MAP_IN_VIEW = {
  getZoom: () => view.zoom, getCanvas: () => document.createElement('canvas'), project: () => ({ x: 0, y: 0 }), unproject: () => ({ lng: 0 }),
  getLayer: (id: string) => id === LAYER_TOWNS,
  queryRenderedFeatures: (_: unknown, { layers }: { layers: string[] }) => (layers.includes(LAYER_TOWNS) ? townFeatures([rome(5)]).features.map(town => ({ ...town, layer: { id: LAYER_TOWNS } })) : []),
  on: (kind: string, tell: () => void) => { view.heard.set(kind, tell); }, off: (kind: string) => { view.heard.delete(kind); },
};

const rome = (zoom: number): TownMark => ({ name: 'Rome', at: [12.483, 41.893], order: 330, zoom, places: 143, been: 5, covers: ['Vatican City'] });

describe("a town's circle", () => {
  it.each(['light', 'dark'] as const)('is drawn by layers MapLibre can read in the %s theme', (mode) => {
    const style = { version: 8, glyphs: 'https://example.com/{fontstack}/{range}.pbf', sources: { 'exp-towns': { type: 'geojson', data: townFeatures([rome(5)]) } }, layers: [...townLayers(mode), ...townNames(mode)] };
    expect(validateStyleMin(style as never).map(({ message }) => message)).toEqual([]);
  });

  it('is drawn at its own whole zoom alone', () => {
    const { filter } = featureFilter(townNames('light')[0].filter as never, 'layer.filter' as never);
    const [{ properties }] = townFeatures([rome(5)]).features;
    expect([4, 5, 6].map(zoom => filter({ zoom } as never, { type: 1, properties } as never))).toEqual([false, true, false]);
  });

  it('comes at the zoom the heat goes at', () => {
    expect(new Set([heatBeforeTowns.maxzoom, ...townLayers('light').map(({ minzoom }) => minzoom)])).toEqual(new Set([4]));
  });

  it('has its room in the topmost layer, which MapLibre places first', () => {
    const layers = townNames('light');
    expect(layers.map(({ layout }) => Object.keys(layout ?? {}).some(key => key.startsWith('text')))).toEqual([true, false]);
  });

  it('takes its name off the other names of towns at the zooms it is drawn at', () => {
    const { result } = renderHook(() => useCircledTowns());
    // Each with a circle in one country, and the Middletown of Ohio with none beside that of Dayton.
    const others = [{ ...rome(5), name: 'Middletown', at: [-72.65, 41.56] as const, covers: [] }, { ...rome(5), name: 'Dayton', at: [-84.19, 39.76] as const, covers: [] }];
    act(() => setCircledTowns([rome(5), rome(6), rome(8), ...others]));
    const { filter } = featureFilter(isCircled(result.current, ['get', 'name']) as never, 'layer.filter' as never);
    const has = (zoom: number, name: string, [lng, lat] = rome(5).at) => {
      const [x, y] = [((lng + 180) / 360) * 2 ** zoom, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** zoom];
      const at = [{ x: (x % 1) * 8192, y: (y % 1) * 8192 }];
      return filter({ zoom } as never, { type: 1, properties: { name }, geometry: [at] } as never, { z: zoom, x: Math.floor(x), y: Math.floor(y) } as never);
    };
    expect([4, 5, 6, 7, 8, 9].map(zoom => has(zoom, 'Rome'))).toEqual([false, true, true, false, true, false]);
    expect([has(5, 'Siena'), has(5, 'Vatican City')]).toEqual([false, true]);
    // The Rome of Georgia keeps its name.
    expect(has(5, 'Rome', [-85.165, 34.257])).toBe(false);
    expect([has(5, 'Middletown', [-72.65, 41.56]), has(5, 'Middletown', [-84.4, 39.52])]).toEqual([true, false]);
    act(() => setCircledTowns([]));
    expect(isCircled(result.current, ['get', 'name'])).toBe(false);
  });
});

describe('the card of a town under the pointer', () => {
  it('goes as the map moves from under a pointer at rest', () => {
    render(<PointedTown />);
    act(() => view.heard.get('mousemove')?.({ point: { x: 0, y: 0 } }));
    expect(screen.getByText('Rome')).toBeInTheDocument();
    act(() => view.heard.get('movestart')?.());
    expect(screen.queryByText('Rome')).toBeNull();
  });
});

describe('useTownRule', () => {
  it('brings the code of the circles with a crowd seen from afar, and none for a short list or by the streets', async () => {
    const { result, rerender } = renderHook(({ isCrowded }) => useTownRule(isCrowded, false), { initialProps: { isCrowded: false } });
    rerender({ isCrowded: true });
    expect(view.heard.has('zoom')).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
    view.zoom = 10.9;
    view.heard.get('zoom')?.();
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ isCrowded: false });
    expect(result.current).toBeNull();
  });
});

describe('useTownRule with a place open', () => {
  it('leaves the code alone while the map passes over the country, and brings it when it stands there', async () => {
    view.zoom = 5;
    const { result } = renderHook(() => useTownRule(true, true));
    expect(view.heard.has('zoom')).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
    view.heard.get('idle')?.();
    await waitFor(() => expect(result.current).not.toBeNull());
  });
});

describe('usePhotos', () => {
  it('brings the code of the photographs only once the map stands still by the streets', async () => {
    view.zoom = 16.4;
    const { result } = renderHook(() => usePhotos());
    expect(view.heard.has('zoom')).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
    view.heard.get('idle')?.();
    await waitFor(() => expect(result.current).not.toBeNull());
  });
});
