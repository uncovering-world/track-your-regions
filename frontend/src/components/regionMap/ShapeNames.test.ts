import { createExpression, featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { cos, sin, type Middle } from './middle';
import { shapeNames } from './ShapeNames';

/** A name as its tile holds it (`stands` in martin/names/names.py). */
const named = (lng: number, lat: number, enters: number) => ({
  type: 2 as const,
  properties: { name: 'x', kind: 'water', order: 1, spacing: 0.1, x: cos(lat) * cos(lng), y: cos(lat) * sin(lng), z: sin(lat), enters: enters - Math.log2(cos(lat)), size: 5 * cos(lat) },
});
const MEDITERRANEAN = named(18, 35, 2.5);
const shown = (middle: Middle, zoom: number, name = MEDITERRANEAN) =>
  featureFilter(shapeNames('light', middle, name.properties?.kind === 'water' ? 'water' : 'land').filter as never, 'filter').filter({ zoom } as never, name as never);
const opacity = (middle: Middle, zoom: number) => {
  const read = createExpression(shapeNames('light', middle, 'water').paint!['text-opacity'] as never, 'text-opacity');
  if (read.result === 'error') throw new Error('not an expression');
  return read.value.evaluate({ zoom } as never, MEDITERRANEAN as never) as number;
};

describe('shapeNames', () => {
  it.each(['light', 'dark'] as const)('is a layer MapLibre can read in the %s theme', (mode) => {
    const style = { version: 8, glyphs: 'https://example.com/{fontstack}/{range}.pbf', sources: { 'shape-names': { type: 'vector', url: 'https://example.com/names' } }, layers: [shapeNames(mode, [10, 50], 'water'), shapeNames(mode, [10, 50], 'land')] };
    expect(validateStyleMin(style as never).map(({ message }) => message)).toEqual([]);
  });

  it('shows a name from the zoom its letters are read at', () => {
    expect([1, 2, 3].map(zoom => shown([18, 35], zoom))).toEqual([false, true, true]);
  });

  it('brings a name in sooner on a globe turned north, which draws the south larger', () => {
    expect(shown([18, 35], 1)).toBe(false);
    expect(shown([18, 60], 1)).toBe(false);
    expect(shown([18, 65], 1)).toBe(true);
  });

  it('leaves out a name at the rim and on the far side', () => {
    expect(shown([-70, 35], 5)).toBe(false);
    expect(shown([-162, -35], 5)).toBe(false);
  });

  it('fades a name in where it comes before its letters fit', () => {
    expect(opacity([18, 35], 2)).toBe(0);
    expect(opacity([18, 35], 2.35)).toBeCloseTo(0.5);
    expect(opacity([18, 35], 3)).toBe(1);
  });
});
