import { describe, it, expect } from 'vitest';
import type { LayerProps } from 'react-map-gl/maplibre';
import { buildExtentData, extentCasingLayer, extentFillLayer, extentLineLayer, EMPTY_FC } from './layers';
import { groundFillLayer, groundSelectedCasingLayer, groundSelectedEdgeLayer, OPEN_TONE } from './groundLayers';

const POLYGON: GeoJSON.Geometry = {
  type: 'Polygon',
  coordinates: [[[26.23, 39.95], [26.24, 39.95], [26.24, 39.96], [26.23, 39.95]]],
};

/**
 * `LayerProps` is the union of every layer react-map-gl accepts, and two of its
 * members carry neither `paint` nor `source` — a custom layer and `background` —
 * so the compiler refuses to read either off the union. The narrowing belongs to
 * the test rather than to the declarations, which stay `LayerProps` like every
 * other layer in the file.
 */
const spec = (layer: LayerProps) => layer as {
  source?: string;
  paint?: Record<string, unknown>;
};

describe('buildExtentData', () => {
  it('carries the shape and the colour the pin is drawn in', () => {
    const data = buildExtentData(POLYGON, '#B45309');
    expect(data.features).toHaveLength(1);
    expect(data.features[0].geometry).toEqual(POLYGON);
    expect(data.features[0].properties).toEqual({ color: '#B45309' });
  });

  it('draws nothing for a place with no extent', () => {
    expect(buildExtentData(null, '#B45309')).toEqual(EMPTY_FC);
    expect(buildExtentData(undefined, '#B45309')).toEqual(EMPTY_FC);
  });
});

describe('the extent layers', () => {
  it('paint in the feature\'s own colour, which says whether the place is open or under the pointer', () => {
    expect(spec(extentFillLayer).paint?.['fill-color']).toEqual(['get', 'color']);
    expect(spec(extentLineLayer).paint?.['line-color']).toEqual(['get', 'color']);
  });

  it('are drawn as an open place drawn as itself is, so a site looks one way at every zoom', () => {
    expect(spec(extentLineLayer).paint).toEqual(groundSelectedEdgeLayer.paint);
    for (const key of ['line-color', 'line-width'] as const) {
      expect(spec(extentCasingLayer).paint?.[key]).toBe(groundSelectedCasingLayer.paint?.[key]);
    }
    expect(JSON.stringify(groundFillLayer.paint?.['fill-opacity'])).toContain(`["==",["get","selected"],true],${OPEN_TONE}`);
    expect(spec(extentFillLayer).paint?.['fill-opacity']).toEqual(['case', ['has', 'name'], OPEN_TONE, OPEN_TONE]);
    // Under 30%, at which the basemap's own names stopped being readable inside Pompeii.
    expect(OPEN_TONE).toBeLessThan(0.3);
  });

  it('reads from the extent source and from nothing else', () => {
    for (const layer of [extentFillLayer, extentCasingLayer, extentLineLayer]) expect(spec(layer).source).toBe('exp-extent');
  });
});
