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
