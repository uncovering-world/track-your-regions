import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { isCircled, setCircledTowns, useCircledTowns } from './circledTowns';
import { townFeatures, townLayers, townNames } from './TownCircles';
import type { TownMark } from './townMarks';
import { useTownRule } from './useTownRule';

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

  it('has its room in the topmost layer, which MapLibre places first', () => {
    const layers = townNames('light');
    expect(layers.map(({ layout }) => Object.keys(layout ?? {}).some(key => key.startsWith('text')))).toEqual([true, false]);
  });

  it('takes its name off the other names of towns at the zooms it is drawn at', () => {
    const { result } = renderHook(() => useCircledTowns());
    act(() => setCircledTowns([rome(5), rome(6)]));
    const { filter } = featureFilter(isCircled(result.current, ['get', 'name']) as never, 'layer.filter' as never);
    const has = (zoom: number, name: string) => filter({ zoom } as never, { type: 1, properties: { name } } as never);
    expect([has(4, 'Rome'), has(5, 'Rome'), has(6, 'Rome'), has(7, 'Rome'), has(5, 'Siena'), has(5, 'Vatican City')]).toEqual([false, true, true, false, false, true]);
    act(() => setCircledTowns([]));
    expect(isCircled(result.current, ['get', 'name'])).toBe(false);
  });
});

describe('useTownRule', () => {
  it('brings the code of the circles with a crowd, and none for a short list', async () => {
    const { result, rerender } = renderHook(({ isCrowded }) => useTownRule(isCrowded), { initialProps: { isCrowded: false } });
    expect(result.current).toBeNull();
    rerender({ isCrowded: true });
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ isCrowded: false });
    expect(result.current).toBeNull();
  });
});
