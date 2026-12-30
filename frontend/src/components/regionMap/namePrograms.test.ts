import { createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { farTowns } from './FarTowns';
import { nameLayer } from './RegionNames';
import { shapeNames } from './ShapeNames';

/** What MapLibre tells drawing programs apart by (`ProgramConfiguration`): how each value hangs on the feature and the zoom. */
const program = (layer: SymbolLayerSpecification) => ['text-opacity', 'text-color', 'text-halo-color', 'text-halo-width', 'text-halo-blur'].map(name => {
  const value = (layer.paint as Record<string, unknown>)[name];
  if (!Array.isArray(value)) return `${name}: constant`;
  const read = createPropertyExpression(value, name, (latest.paint_symbol as Record<string, unknown>)[name] as never);
  if (read.result === 'error') throw new Error(`${name} is not an expression`);
  return `${name}: ${read.value.kind}`;
});

describe('the names over the globe', () => {
  it('are drawn with one program, whatever they name', () => {
    const regions = program(nameLayer('light'));
    expect(regions).toEqual(['text-opacity: composite', 'text-color: source', 'text-halo-color: source', 'text-halo-width: constant', 'text-halo-blur: constant']);
    for (const layer of [nameLayer('light', true), shapeNames('light', [0, 0], 'water'), shapeNames('light', [0, 0], 'land'), farTowns('light', new Map(), [0, 0], 'great'), farTowns('light', undefined, [0, 0], 'small')]) {
      expect(program(layer), layer.id).toEqual(regions);
    }
  });
});

describe('a name that has room only a zoom nearer', () => {
  const layer = nameLayer('light', true);
  // As MapLibre draws it: read at the whole zooms on either side, and carried from one to the other by the curve.
  const shownAt = (zoom: number) => {
    const read = createPropertyExpression(layer.paint!['text-opacity'], 'text-opacity', (latest.paint_symbol as Record<string, unknown>)['text-opacity'] as never);
    if (read.result === 'error' || read.value.kind !== 'composite') throw new Error('not of the feature and the zoom');
    const { value } = read;
    const [from, to] = [5, 6].map(whole => value.evaluate({ zoom: whole }, { type: 'Feature', properties: { zoom: 5 }, geometry: [] } as never) as number);
    return from + (to - from) * value.interpolationFactor(zoom, 5, 6);
  };

  it('is hardly seen while it would lie on the town it will clear, and is whole where it clears it', () => {
    for (const zoom of [5, 5.3, 5.7]) expect(shownAt(zoom)).toBeLessThan(0.03);
    expect(shownAt(5.85)).toBeLessThan(0.2);
    expect(shownAt(6)).toBe(1);
  });

  it('takes room from the towns only once it is seen', () => {
    const [, , before, ...steps] = layer.layout!['text-ignore-placement'] as unknown as [string, unknown, boolean, ...(number | boolean)[]];
    const isUnseen = (zoom: number) => steps.reduce<boolean>((now, at, i) => (i % 2 === 0 && zoom >= (at as number) ? steps[i + 1] as boolean : now), before);
    expect([5, 5.4, 5.84, 5.86, 5.99, 6].map(isUnseen)).toEqual([true, true, true, false, false, true]);
    expect(nameLayer('light').layout!['text-ignore-placement']).toBe(false);
  });
});
