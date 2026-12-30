import { createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { groundEdgeLayer, groundFillLayer, groundSelectedEdgeLayer, groundSoftLayer } from '../experienceMarkers/groundLayers';
import { extentFillLayer, extentLineLayer } from '../experienceMarkers/layers';
import { farTowns } from './FarTowns';
import { contextFillPaint, contextOutlinePaint, hullFillPaint, regionFillPaint, regionOutlinePaint, rootRegionBorderPaint } from './layerStyles';
import { nameLayer } from './RegionNames';
import { shapeNames } from './ShapeNames';

/** What MapLibre tells drawing programs apart by (`ProgramConfiguration`): how each value hangs on the feature and the zoom. */
const pattern = (kind: 'fill' | 'line' | 'symbol', paint: unknown, names: string[]) => names.map(name => {
  const value = (paint as Record<string, unknown>)[name];
  if (!Array.isArray(value)) return `${name}: constant`;
  const read = createPropertyExpression(value, name, (latest[`paint_${kind}`] as Record<string, unknown>)[name] as never);
  if (read.result === 'error') throw new Error(`${name} is not an expression`);
  return `${name}: ${read.value.kind}`;
});
const program = ({ paint }: { paint?: unknown }) => pattern('symbol', paint, ['text-opacity', 'text-color', 'text-halo-color', 'text-halo-width', 'text-halo-blur']);
const fill = (paint: unknown) => pattern('fill', paint, ['fill-color', 'fill-opacity']);
const line = (paint: unknown) => pattern('line', paint, ['line-color', 'line-width', 'line-opacity', 'line-blur', 'line-gap-width', 'line-offset']);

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

describe('the regions and the outlines of places', () => {
  it('are filled with one program, and none more for the edge of the fill', () => {
    for (const paint of [regionFillPaint(1), hullFillPaint(undefined), contextFillPaint(1), groundFillLayer.paint, groundSoftLayer.paint, (extentFillLayer as { paint?: unknown }).paint]) {
      expect(fill(paint)).toEqual(['fill-color: source', 'fill-opacity: source']);
      expect(paint).toMatchObject({ 'fill-antialias': false });
    }
  });

  it('are lined with one program', () => {
    const own = line(regionOutlinePaint(1));
    for (const paint of [contextOutlinePaint(1), groundEdgeLayer.paint, groundSelectedEdgeLayer.paint, (extentLineLayer as { paint?: unknown }).paint]) expect(line(paint)).toEqual(own);
  });

  it('are lined with one program on the map of the world too', () => {
    expect(line(rootRegionBorderPaint())).toEqual(line(regionOutlinePaint(undefined)));
  });
});
