import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { DOTS_GIVEN_ROOM_TO, nearNames, STREETS_FROM } from '../../constants/atlasStyle';
import { DotRoom, LAYER_DOT_ROOM } from './DotRoom';
import { sceneMarkerLayer, STANDS_FOR_ITSELF } from './scene';

interface Drawn { id: string; source?: string; filter: unknown[]; minzoom?: number; maxzoom?: number; layout: Record<string, unknown> }
const drawn = vi.hoisted(() => [] as Drawn[]);
const held = vi.hoisted(() => ({ images: new Set<string>(), heard: new Map<string, () => void>() }));
const map = vi.hoisted(() => ({
  hasImage: (id: string) => held.images.has(id),
  addImage: (id: string) => { held.images.add(id); },
  on: (event: string, go: () => void) => { held.heard.set(event, go); },
  off: () => undefined,
}));
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: { getMap: () => map } }),
  Layer: (layer: Drawn) => { drawn.push(layer); return null; },
}));

beforeEach(() => {
  drawn.length = 0;
  held.images.clear();
  held.heard.clear();
});

describe('the room of a dot among the names', () => {
  it('stands at the dots drawn, always, and goes where a place becomes its outline', () => {
    render(<DotRoom source="exp-markers" />);
    const layer = drawn.at(-1)!;
    expect(layer).toMatchObject({ id: LAYER_DOT_ROOM, source: 'exp-markers', minzoom: 0, maxzoom: DOTS_GIVEN_ROOM_TO });
    expect(layer.filter[1]).toEqual(sceneMarkerLayer.filter);
    render(<DotRoom source="exp-turning" turns />);
    expect(drawn.at(-1)!.filter[1]).toEqual(STANDS_FOR_ITSELF);
    expect(layer.layout['icon-overlap']).toBe('always');
    expect(held.images.has(layer.layout['icon-image'] as string)).toBe(true);
  });

  it('stands from afar only at the full dots, not at the small ones', () => {
    render(<DotRoom source="exp-markers" />);
    const { filter } = featureFilter(drawn.at(-1)!.filter as never, 'layer.filter' as never);
    const isGiven = (zoom: number, leads: number) => filter({ zoom } as never, { type: 1, properties: { leads } } as never);
    expect([isGiven(5, 4), isGiven(5, 12), isGiven(STREETS_FROM, 99)]).toEqual([true, false, true]);
  });

  it('ends where streets are named, whose names cannot step aside', () => {
    expect(DOTS_GIVEN_ROOM_TO).toBeLessThanOrEqual(nearNames('light').find(layer => layer.id === 'street-names')!.minzoom!);
  });

  it('gives its picture again to a style set anew', () => {
    render(<DotRoom source="exp-markers" />);
    held.images.clear();
    act(() => held.heard.get('styledata')?.());
    expect(held.images.size).toBe(1);
  });
});

describe('the names of towns and quarters', () => {
  it('lie on the ground, where MapLibre places them right on the globe too', () => {
    for (const id of ['town-names', 'quarter-names']) {
      expect(nearNames('light').find(layer => layer.id === id)!.layout).toMatchObject({ 'text-pitch-alignment': 'map', 'text-rotation-alignment': 'viewport' });
    }
  });

  it('stand on their own spot first, and step aside from a dot no farther than two letters', () => {
    for (const id of ['town-names', 'quarter-names']) {
      const places = nearNames('light').find(layer => layer.id === id)!.layout!['text-variable-anchor-offset' as never] as unknown as (string | number[])[];
      expect(places.slice(0, 2)).toEqual(['center', [0, 0]]);
      const far = places.filter(Array.isArray).map(([x, y]) => Math.hypot(x, y));
      expect(far).toHaveLength(25);
      expect(Math.max(...far)).toBeLessThan(2);
    }
  });
});
