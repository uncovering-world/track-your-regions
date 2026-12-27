/**
 * The scene both experience maps draw, and what Map mode adds to it.
 *
 * Map mode's layers are the scene's plus the cross-fade with its heatmap — a
 * `minzoom` and an opacity ramp on the pin layers — and nothing else. A paint
 * value changed in `layers.ts` rather than in `scene.ts` would put the two maps
 * back to disagreeing about what a pin looks like, which is what this spec
 * fails on. Discover's half is `discover/discoverMapLayers.test.ts`.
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
  SCENE_SOURCES, SCENE_MARKER_ORDER, SCENE_OVERLAY_ORDER, MARKER_LAYERS,
  sceneMarkerLayer,
  sceneHoverGlowLayer, sceneHoverRingLayer, sceneHighlightRingLayer, sceneHighlightPointLayer,
  EMPTY_FC, buildPointHoverData, buildPointsHoverData, buildSizedRing,
  buildHighlightData, buildMarkerFeatures, featureShowsExperience,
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

/** A layer with Map mode's cross-fade taken back off. */
function withoutFade(layer: LayerProps): Spec {
  const { paint, ...rest } = spec(layer);
  delete rest.minzoom;
  const kept = Object.fromEntries(
    Object.entries(paint ?? {}).filter(([key]) => !FADE_KEYS.includes(key)),
  );
  return { ...rest, paint: kept };
}

describe("Map mode's pin layers", () => {
  const pairs: [string, LayerProps, object][] = [
    ['the point', markerLayer, sceneMarkerLayer],
  ];

  it.each(pairs)('%s is the scene layer, and differs only by the cross-fade', (_name, mapMode, scene) => {
    expect(withoutFade(mapMode)).toEqual(scene);
  });

  it.each(pairs)('%s starts at the fade band and ramps its opacity across it', (_name, mapMode) => {
    const layer = spec(mapMode);
    expect(layer.minzoom).toBe(MARKER_FADE_START);
    const ramps = Object.entries(layer.paint ?? {}).filter(([key]) => FADE_KEYS.includes(key));
    expect(ramps.length).toBeGreaterThan(0);
    for (const [, value] of ramps) expect(value).toEqual(FADE_IN);
  });

  it('are the scene pin layers, in the scene order', () => {
    expect([markerLayer].map(l => spec(l).id))
      .toEqual(SCENE_MARKER_ORDER.map(l => l.id));
    expect(SCENE_MARKER_ORDER.map(l => l.id)).toEqual([...MARKER_LAYERS]);
  });
});

describe("Map mode's selection and hover", () => {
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

describe('the overlay order', () => {
  it('puts the selection under the hover, the ring over its glow', () => {
    expect(SCENE_OVERLAY_ORDER.map(l => l.id)).toEqual([
      'exp-highlight-ring', 'exp-highlight-point', 'exp-hover-glow', 'exp-hover-ring',
    ]);
  });
});

describe('the hover builders', () => {
  it('ring a point with no properties, so the layers paint it at their defaults', () => {
    expect(buildPointHoverData(LOUVRE)).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: LOUVRE }, properties: {} }],
    });
  });

  it('size a ring to sit outside a drawn circle, and put it after the plain points', () => {
    const sized = buildSizedRing([2.35, 48.85], 22);
    expect(sized.properties).toEqual({ hoverRadius: 32, ringRadius: 26 });

    const data = buildPointsHoverData([LOUVRE], [sized]);
    expect(data.features).toHaveLength(2);
    expect(data.features[0].properties).toEqual({});
    expect(data.features[1]).toBe(sized);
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

  it('names the other objects a point is a place of, and answers for each (#2122)', () => {
    // Seville Cathedral's pin opens the cathedral and is a place of Seville's
    // World Heritage site too.
    const cathedral = { ...pin, id: '13223-13546', experienceId: 13223, experienceIds: [13223, 1175], locationId: 13546 };
    const properties = buildMarkerFeatures([cathedral]).features[0].properties;
    expect(properties).toMatchObject({ experienceId: 13223, alsoOf: '1175' });
    expect(featureShowsExperience(properties, 13223)).toBe(true);
    expect(featureShowsExperience(properties, 1175)).toBe(true);
    expect(featureShowsExperience(properties, 117)).toBe(false);
    expect(featureShowsExperience(buildMarkerFeatures([pin]).features[0].properties, 1175)).toBe(false);
  });

  it('marks a pin the source placed only roughly, drawn as a ring (#1912)', () => {
    // The Longmen Grottoes' point, given to the whole minute 10 km from the caves.
    const longmen = { ...pin, location: { approximate: 'whole-minute' } as MarkerData['location'] };
    expect(buildMarkerFeatures([longmen]).features[0].properties).toMatchObject({ approximate: true });
    const ringed = (paint: unknown) => JSON.stringify(paint).includes('"approximate"');
    expect(ringed(sceneMarkerLayer.paint?.['circle-color'])).toBe(true);
    expect(ringed(sceneMarkerLayer.paint?.['circle-stroke-color'])).toBe(true);
  });

  it('keeps a speck placed only roughly apart from an exact one: a small ring, and nothing before specks show', () => {
    /** The value the style writes at one of its zoom stops for a speck, exact or not. */
    const at = (name: 'circle-color' | 'circle-stroke-width' | 'circle-radius', stop: number, approximate: boolean) => {
      const properties: Record<string, unknown> = { minor: true, approximate, color: PIN.place };
      const read = (part: unknown): unknown => {
        if (!Array.isArray(part)) return part;
        if (part[0] === 'get') return properties[part[1] as string];
        if (part[0] === '==') return read(part[1]) === read(part[2]);
        const [, when, then, ...rest] = part;
        if (read(when)) return read(then);
        return read(rest.length === 1 ? rest[0] : ['case', ...rest]);
      };
      const stops = sceneMarkerLayer.paint![name] as unknown[];
      return read(stops[stops.indexOf(stop, 3) + 1]);
    };
    expect(at('circle-color', 8, true)).not.toBe(at('circle-color', 8, false));
    expect(at('circle-stroke-width', 5, true)).toBe(1);
    expect(at('circle-stroke-width', 5, false)).toBe(0);
    expect([at('circle-stroke-width', 4.5, true), at('circle-radius', 4.5, true)]).toEqual([0, 0]);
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

  it('is a speck off the leading ones, unless the traveller has been there', () => {
    const pins = [at(1, 501), at(2, 502), at(3, 503)];
    const drawn = buildMarkerFeatures(pins, id => id === 502, new Set([pins[0].id])).features;
    expect(drawn.map(pin => pin.properties?.minor ?? false)).toEqual([false, false, true]);
  });
});
