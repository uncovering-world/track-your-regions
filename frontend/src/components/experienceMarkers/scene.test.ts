/**
 * The scene of a region's places, and what a map with a heat adds to it: the
 * cross-fade, a `minzoom` and an opacity ramp on the pin, and nothing else. A
 * paint value changed in `layers.ts` rather than in `scene.ts` would draw one
 * place two ways, which is what this spec fails on.
 */

import { describe, it, expect } from 'vitest';
import type { LayerProps } from 'react-map-gl/maplibre';
import type { Experience } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import {
  HEATMAP_MAX_ZOOM, MARKER_FADE_START,
  markerLayer,
  hoverGlowLayer, hoverRingLayer, highlightRingLayer, highlightPointLayer,
  SOURCE_MARKERS, SOURCE_HIGHLIGHT, SOURCE_HOVER,
} from './layers';
import {
  SCENE_SOURCES,
  sceneMarkerLayer,
  sceneHoverGlowLayer, sceneHoverRingLayer, sceneHighlightRingLayer, sceneHighlightPointLayer,
  EMPTY_FC, buildPointHoverData, buildPointsHoverData,
  buildHighlightData, buildMarkerFeatures,
} from './scene';
import { PIN } from '../../theme/tokens';

/** The Louvre's courtyard, which is where a reader checks a ring by eye. */
const LOUVRE: [number, number] = [2.3376, 48.8606];

type Spec = {
  id?: string;
  type?: string;
  source?: string;
  minzoom?: number;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
};
const spec = (layer: LayerProps | object) => layer as Spec;

/** The opacity properties the cross-fade drives, by layer type. */
const FADE_KEYS = ['circle-opacity', 'circle-stroke-opacity', 'text-opacity'];
const FADE_IN = ['interpolate', ['linear'], ['zoom'], MARKER_FADE_START, 0, HEATMAP_MAX_ZOOM, 1];

/** A layer with the cross-fade taken back off. */
function withoutFade(layer: LayerProps): Spec {
  const { paint, ...rest } = spec(layer);
  delete rest.minzoom;
  const kept = Object.fromEntries(
    Object.entries(paint ?? {}).filter(([key]) => !FADE_KEYS.includes(key)),
  );
  return { ...rest, paint: kept };
}

describe('the pin over a heat', () => {
  it('is the scene layer, and differs only by the cross-fade', () => {
    expect(withoutFade(markerLayer)).toEqual(sceneMarkerLayer);
  });

  it('starts at the fade band and ramps its opacity across it', () => {
    const layer = spec(markerLayer);
    expect(layer.minzoom).toBe(MARKER_FADE_START);
    const ramps = Object.entries(layer.paint ?? {}).filter(([key]) => FADE_KEYS.includes(key));
    expect(ramps.length).toBeGreaterThan(0);
    for (const [, value] of ramps) expect(value).toEqual(FADE_IN);
  });
});

describe('the selection and the hover over a heat', () => {
  it('are the scene layers as they stand', () => {
    expect(hoverGlowLayer).toBe(sceneHoverGlowLayer);
    expect(hoverRingLayer).toBe(sceneHoverRingLayer);
    expect(highlightRingLayer).toBe(sceneHighlightRingLayer);
    expect(highlightPointLayer).toBe(sceneHighlightPointLayer);
  });

  it('are drawn from the scene sources', () => {
    expect([SOURCE_MARKERS, SOURCE_HIGHLIGHT, SOURCE_HOVER])
      .toEqual([SCENE_SOURCES.markers, SCENE_SOURCES.highlight, SCENE_SOURCES.hover]);
  });
});

describe('the hover builders', () => {
  it('ring a point by its geometry alone', () => {
    expect(buildPointHoverData(LOUVRE)).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: LOUVRE }, properties: {} }],
    });
  });

  it('clear to one shared empty collection', () => {
    expect(EMPTY_FC).toEqual({ type: 'FeatureCollection', features: [] });
    expect(buildPointsHoverData([])).toEqual(EMPTY_FC);
  });
});

describe('buildHighlightData', () => {
  it('names each place, and null for a dot that stands for no one place', () => {
    const data = buildHighlightData([
      { coordinates: LOUVRE, locationId: 7, name: 'Louvre' },
      { coordinates: [2.35, 48.85], locationId: null, name: null },
    ]);
    expect(data.features.map(f => f.properties)).toEqual([
      { locationId: 7, name: 'Louvre' },
      { locationId: null, name: null },
    ]);
    expect(data.features[0].geometry).toEqual({ type: 'Point', coordinates: LOUVRE });
  });
});

describe('buildMarkerFeatures', () => {
  const louvre = {
    id: 12, name: 'Louvre', kind_id: 2, type: null, longitude: LOUVRE[0], latitude: LOUVRE[1],
  } as unknown as Experience;

  const pin: MarkerData = {
    id: '12-34', experienceId: 12, experienceIds: [12], locationId: 34, experience: louvre,
    longitude: LOUVRE[0], latitude: LOUVRE[1], locationName: 'Cour Napoléon',
    words: { title: 'Cour Napoléon', under: 'Part of Louvre', isPart: true },
  };

  it('keys each pin by its place and carries what the handlers and layers read', () => {
    const [feature] = buildMarkerFeatures([pin]).features;
    expect(feature.id).toBe('12-34');
    expect(feature.geometry.coordinates).toEqual(LOUVRE);
    expect(feature.properties).toEqual({
      experienceId: 12,
      locationId: 34,
      name: 'Cour Napoléon',
      experienceName: 'Louvre',
      color: PIN.place,
      approximate: false,
    });
  });

  it('marks a pin the source placed only roughly, drawn as a ring (#1912)', () => {
    // The Longmen Grottoes' point, given to the whole minute 10 km from the caves.
    const longmen = { ...pin, location: { approximate: 'whole-minute' } as MarkerData['location'] };
    expect(buildMarkerFeatures([longmen]).features[0].properties).toMatchObject({ approximate: true });
    const ringed = (paint: unknown) => JSON.stringify(paint).includes('"approximate"');
    expect(ringed(sceneMarkerLayer.paint?.['circle-color'])).toBe(true);
    expect(ringed(sceneMarkerLayer.paint?.['circle-stroke-color'])).toBe(true);
  });

  /** The value the style writes at one of its zooms for a pin. */
  const at = (name: 'circle-color' | 'circle-stroke-width' | 'circle-radius', stop: number, pin: Record<string, unknown>) => {
    const properties: Record<string, unknown> = { color: PIN.place, approximate: false, ...pin };
    const read = (part: unknown): unknown => {
      if (!Array.isArray(part)) return part;
      if (part[0] === 'get') return properties[part[1] as string];
      if (part[0] === 'coalesce') return read(part[1]) ?? read(part[2]);
      if (part[0] === '==') return read(part[1]) === read(part[2]);
      if (part[0] === '<=') return Number(read(part[1])) <= Number(read(part[2]));
      const [, when, then, ...rest] = part;
      if (read(when)) return read(then);
      return read(rest.length === 1 ? rest[0] : ['case', ...rest]);
    };
    const stops = sceneMarkerLayer.paint![name] as unknown[];
    return read(stops[stops.indexOf(stop, 3) + 1]);
  };

  it('draws a small dot placed only roughly as a small ring', () => {
    const small = { leads: 14 };
    expect(at('circle-color', 8, { ...small, approximate: true })).not.toBe(at('circle-color', 8, small));
    expect([at('circle-stroke-width', 5, { ...small, approximate: true }), at('circle-stroke-width', 5, small)]).toEqual([1, 0]);
  });

  it('draws a dot full from its own zoom on and small before it, and one of no zoom always full', () => {
    const radius = (zoom: number, leads?: number) => Number(at('circle-radius', zoom, { leads }));
    expect(radius(12, 12)).toBe(radius(12));
    expect(radius(11, 12)).toBeLessThan(radius(11) / 1.5);
    expect(radius(11, 12)).toBeGreaterThan(1);
  });

  it('leaves the small dots of a crowd to the heat from afar, and shows those of a short list', () => {
    const radius = (pin: object, zoom = 4) => at('circle-radius', zoom, { leads: 9, ...pin });
    expect(radius({ crowded: true, heated: true })).toBe(0);
    expect(radius({ crowded: false, heated: false })).toBeGreaterThan(1);
    // Where towns carry the places the heat has gone at zoom 4, and a nuraghe far from every town shows from there.
    expect([radius({ crowded: true, heated: false }, 3), radius({ crowded: true, heated: false })]).toEqual([0, 1.75]);
    // MapLibre draws between two whole zooms and answers a pointer at the very zoom: a stop between them parts the two.
    for (const value of Object.values(sceneMarkerLayer.paint!)) {
      const stops = (value as unknown[]).slice(3).filter((_, i) => i % 2 === 0);
      expect(stops.every(Number.isInteger)).toBe(true);
    }
  });
});

describe("a pin's colour", () => {
  const at = (experienceId: number, locationId: number | null) => ({
    id: `${experienceId}-${locationId}`, experienceId, experienceIds: [experienceId], locationId, locationName: null,
    words: { title: 'Struve Geodetic Arc', under: null, isPart: false },
    experience: { id: experienceId, name: 'Struve Geodetic Arc' } as Experience, longitude: 26.7, latitude: 58.4,
  }) as MarkerData;

  it('is green for the place the traveller has been to, and ink for its neighbour of the same site (ADR-0314)', () => {
    const pins = buildMarkerFeatures([at(1187, 501), at(1187, 502), at(7, null)], id => id === 501 || id === 7).features;
    expect(pins.map(pin => pin.properties?.color)).toEqual([PIN.been, PIN.place, PIN.been]);
  });

  it('carries the zoom its dot is full from, unless the traveller has been there: that one always is', () => {
    const pins = [at(1, 501), at(2, 502), at(3, 503)];
    const drawn = buildMarkerFeatures(pins, id => id === 502, new Map([[pins[0].id, 2], [pins[1].id, 9], [pins[2].id, 14]]), true).features;
    expect(drawn.map(pin => pin.properties?.leads)).toEqual([2, undefined, 14]);
    const heated = (inside?: ReadonlyMap<string, readonly number[]>) => buildMarkerFeatures(pins, undefined, new Map(), true, inside).features.map(pin => pin.properties?.heated);
    expect([heated(), heated(new Map([[pins[0].id, [4]]]))]).toEqual([[true, true, true], [false, false, false]]);
  });
});
