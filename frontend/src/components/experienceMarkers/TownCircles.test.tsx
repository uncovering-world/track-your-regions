import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { isCircled, setCircledTowns, useCircledTowns } from './circledTowns';
import { heatBeforeTowns, townFeatures, townLayers, townNames } from './TownCircles';
import type { TownMark } from './townMarks';
import { useTownRule } from './useTownRule';

/** A map by the streets, which a test brings away from them. */
const view = vi.hoisted(() => ({ zoom: 14, moved: null as (() => void) | null }));
vi.mock('react-map-gl/maplibre', async original => ({
  ...await original<object>(),
  useMap: () => ({ current: { getMap: () => MAP_IN_VIEW } }),
}));
const MAP_IN_VIEW = { getZoom: () => view.zoom, on: (_: string, moved: () => void) => { view.moved = moved; }, off: () => { view.moved = null; } };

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
    act(() => setCircledTowns([rome(5), rome(6), rome(8)]));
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
    act(() => setCircledTowns([]));
    expect(isCircled(result.current, ['get', 'name'])).toBe(false);
  });
});

describe('useTownRule', () => {
  it('brings the code of the circles with a crowd seen from afar, and none for a short list or by the streets', async () => {
    const { result, rerender } = renderHook(({ isCrowded }) => useTownRule(isCrowded), { initialProps: { isCrowded: false } });
    rerender({ isCrowded: true });
    expect(view.moved).not.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
    view.zoom = 10.9;
    view.moved?.();
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ isCrowded: false });
    expect(result.current).toBeNull();
  });
});
