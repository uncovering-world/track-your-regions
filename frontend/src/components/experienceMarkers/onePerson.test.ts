/** What the map draws paler while it shows one person's places, asked of MapLibre's own reading of the layers (#3462). */

import { describe, expect, it } from 'vitest';
import { createPropertyExpression, latest, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { isPinOfAny } from './buildMarkers';
import { buildGroundFeatures, GROUND_ORDER } from './groundLayers';
import { heatmapLayer } from './layers';
import { PALE, paler, palerButTheirs } from './onePerson';
import { sceneChosenLayers, sceneMarkerLayer, sceneTurningLayers } from './scene';
import { heatBeforeTowns, townLayers, townNames } from './TownCircles';

interface Drawn { type: string; paint?: object }
/** A paint property of the layer for one feature at a zoom, and 1 where the layer says nothing of it. */
function valueOf(layer: Drawn, key: string, zoom: number, properties: Record<string, unknown> = {}, state: Record<string, unknown> = {}): number {
  const value = (layer.paint as Record<string, unknown> | undefined)?.[key] ?? 1;
  const spec = (latest as unknown as Record<string, Record<string, unknown>>)[`paint_${layer.type}`][key];
  const read = createPropertyExpression(value, key, spec as never);
  if (read.result === 'error') throw new Error(JSON.stringify(read.value));
  const parsed = read.value as unknown as { evaluate: (at: object, feature: object, state: object) => number };
  return parsed.evaluate({ zoom }, { type: 1, properties }, state);
}
const ZOOMS = [2, 4, 5.5, 7, 9, 11, 13, 16];

describe('the rest of the map', () => {
  it.each([
    ['the heat', heatmapLayer, ['heatmap-opacity']],
    ["the heat before the towns' circles", heatBeforeTowns, ['heatmap-opacity']],
    ['the pins', sceneMarkerLayer, ['circle-opacity', 'circle-stroke-opacity']],
    ['the small pins that turn', sceneTurningLayers.small, ['circle-opacity', 'circle-stroke-opacity']],
    ['the full pins that turn', sceneTurningLayers.full, ['circle-opacity', 'circle-stroke-opacity']],
    ["a town's circle", townLayers('light')[0], ['circle-opacity', 'circle-stroke-opacity']],
  ] as const)('draws %s at a third of its opacity at every zoom, and never at none', (_, layer, keys) => {
    for (const key of keys) for (const zoom of ZOOMS) {
      const whole = valueOf(layer, key, zoom, { zoom: 5 });
      expect(valueOf(paler(layer as never), key, zoom, { zoom: 5 })).toBeCloseTo(whole * PALE);
    }
  });

  it('keeps the names of the towns, and changes no more than opacities', () => {
    const [name] = townNames('light');
    expect(paler(name)).toBe(name);
    const { paint, ...rest } = paler(sceneMarkerLayer);
    const { paint: was, ...own } = sceneMarkerLayer;
    expect(rest).toEqual(own);
    expect(paint).toMatchObject({ 'circle-radius': was?.['circle-radius'], 'circle-color': was?.['circle-color'] });
  });

  it("leaves an outline of the person's whole, and one under the pointer", () => {
    for (const layer of GROUND_ORDER) {
      const key = `${layer.type}-opacity`;
      for (const zoom of ZOOMS) {
        const whole = valueOf(layer, key, zoom, {}, {});
        const now = (properties: object, state = {}) => valueOf(palerButTheirs(layer), key, zoom, properties as never, state);
        expect(now({ chosen: false })).toBeCloseTo(whole * PALE);
        expect(now({ chosen: true })).toBeCloseTo(whole);
        expect(now({ chosen: false }, { hovered: true })).toBeCloseTo(valueOf(layer, key, zoom, {}, { hovered: true }));
      }
    }
  });

  it('is drawn by layers MapLibre can read', () => {
    const data = { type: 'FeatureCollection', features: [] };
    const layers = [...GROUND_ORDER.map(palerButTheirs), ...[heatmapLayer, sceneMarkerLayer, sceneTurningLayers.small, sceneTurningLayers.full, sceneChosenLayers.pins, sceneChosenLayers.reach].map(layer => paler(layer as never))] as { source?: string }[];
    const sources = Object.fromEntries(layers.map(layer => [layer.source ?? 'any', { type: 'geojson', data }]));
    const style = { version: 8, glyphs: 'https://example.com/{fontstack}/{range}.pbf', sources, layers: layers.map(layer => ({ ...layer, source: layer.source ?? 'any' })) };
    expect(validateStyleMin(style as never).map(({ message }) => message)).toEqual([]);
  });
});

describe("the person's pins", () => {
  it('are larger than any other pin at every zoom, in the colour it has', () => {
    for (const zoom of ZOOMS) expect(valueOf(sceneChosenLayers.pins, 'circle-radius', zoom)).toBeGreaterThan(1.3 * valueOf(sceneMarkerLayer, 'circle-radius', zoom));
    expect(sceneChosenLayers.pins.paint?.['circle-color']).toEqual(sceneMarkerLayer.paint?.['circle-color']);
  });

  it('are those standing for a place of theirs, whichever of its places a pin opens first', () => {
    expect(isPinOfAny({ experienceIds: [9, 2] }, new Set([1, 2]))).toBe(true);
    expect(isPinOfAny({ experienceIds: [9] }, new Set([1, 2]))).toBe(false);
  });

  it('say on an outline whether it is theirs, by any place it is drawn for, and nothing at other times', () => {
    const square = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
    const places = [{ placeId: 5, experienceId: 1, alsoOf: [], locationId: 5, name: '', kindName: '', ground: { geometry: square } }, { placeId: 7, experienceId: 7, alsoOf: [2], locationId: null, name: '', kindName: '', ground: { geometry: square } }, { placeId: 8, experienceId: 8, locationId: null, name: '', kindName: '', ground: { geometry: square } }];
    const said = (chosen?: ReadonlySet<number>) => buildGroundFeatures(places as never, null, { chosen }).features.map(({ properties }) => properties?.chosen);
    expect(said(new Set([1, 2]))).toEqual([true, true, false]);
    expect(said()).toEqual([undefined, undefined, undefined]);
  });
});
