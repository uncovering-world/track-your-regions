import { describe, it, expect, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { drawnZoom } from '@tyr/shared/drawnZoom';
import type { DrawnGround, Experience, ExperienceLocation } from '../../api/experiences';
import { GROUND, OPEN_CASING, OPEN_PLACE } from '../../theme/tokens';
import { buildExperienceMarkers, buildGroundedPlaces } from './buildMarkers';
import {
  buildGroundFeatures, DRAWN_ZOOM_STATE, GROUND_ORDER, GROUND_PROMOTE_ID, groundSize, LAYER_GROUND_FILL, LAYER_GROUND_LINE, UNTIL_ITS_GROUND,
  GROUND_LAYERS, groundBeenLineLayer, groundEdgeLayer, groundFillLayer, groundLineLayer, groundSelectedCasingLayer,
  groundSelectedEdgeLayer, groundSelectedLineLayer, groundSoftLayer,
} from './groundLayers';
import {
  buildHighlightData, buildMarkerFeatures, buildPointsHoverData, groundPinPlace, sceneHighlightPointLayer, sceneHighlightRingLayer,
  sceneHoverGlowLayer, sceneHoverRingLayer, sceneMarkerLayer, sceneTurningLayers,
} from './scene';
import { groundsUnderPointer } from './groundPointer';
import { groundCreditWords } from './GroundCredit';

/**
 * An area and a line drawn as what they are (ADR-0218 decision 5, #2652), on
 * two real places: Naqsh-e Jahan Square in Isfahan, 560 m from end to end,
 * which the database draws as its outline from zoom 11 and a pin below; and the
 * Øresund Bridge, its 8 km line from zoom 7. The Shah Mosque stands on the
 * square's southern edge and keeps its own pin over the outline.
 */

const SQUARES = 9;
const BRIDGES = 8;

const SQUARE_GROUND: DrawnGround = {
  shape: 'area',
  pin: [51.6773, 32.6575],
  extent: [51.6760, 32.6550, 51.6786, 32.6600],
  shape_min_zoom: 11,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[[[51.6760, 32.6550], [51.6786, 32.6550], [51.6786, 32.6600], [51.6760, 32.6600], [51.6760, 32.6550]]]],
  },
};

const BRIDGE_GROUND: DrawnGround = {
  shape: 'line',
  pin: [12.8216, 55.5764],
  extent: [12.7600, 55.5650, 12.8820, 55.5880],
  shape_min_zoom: 7,
  geometry: { type: 'MultiLineString', coordinates: [[[12.7600, 55.5650], [12.8216, 55.5764], [12.8820, 55.5880]]] },
};

function place(id: number, name: string, kindId: number, kindName: string, type: string, overrides: Partial<Experience> = {}): Experience {
  return {
    id, name, kind_id: kindId, kind_name: kindName, type, longitude: 0, latitude: 0, location_count: 1,
    kinds: [{ kind_id: kindId, kind_name: kindName, type }],
    ...overrides,
  } as Experience;
}

const square = place(41070, 'Naqsh-e Jahan Square', SQUARES, 'Squares & streets', 'square', { longitude: 51.6773, latitude: 32.6582 });
const bridge = place(40698, 'Øresund Bridge', BRIDGES, 'Bridges & engineering marvels', 'bridge');
const mosque = place(14860, 'Shah Mosque', 4, 'Places of worship', 'mosque', { longitude: 51.6772, latitude: 32.6548 });
const grounds = { [square.id]: SQUARE_GROUND, [bridge.id]: BRIDGE_GROUND };
const ownPin = { id: square.id, longitude: 51.6773, latitude: 32.6582, own_pin: true, in_region: true } as ExperienceLocation;

describe('a place standing on its own outline or line', () => {
  it('is one pin, at the pin the database put on its ground, not at the point a source gave', () => {
    const markers = buildExperienceMarkers([square], { [square.id]: [ownPin] }, null, undefined, grounds);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      experienceId: square.id, longitude: 51.6773, latitude: 32.6575, locationId: square.id, ground: SQUARE_GROUND,
    });
  });

  it('hands its pin over to its ground at one zoom: the pin until 11, the outline from it', () => {
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([square], {}, null, undefined, grounds)).features;
    expect(pin.properties).toMatchObject({ untilZoom: 11 });
    const [outline] = buildGroundFeatures(buildGroundedPlaces([square], grounds, {})).features;
    expect(outline.properties).toMatchObject({ fromZoom: 11, shape: 'area' });
  });

  it('carries the Commons file its outline is from, and nothing of the kind where it is OpenStreetMap\'s (ADR-0354)', () => {
    const commons = { file: 'Data:Isfahan.map', licence: 'CC-BY-4.0' };
    const [theirs] = buildGroundFeatures(buildGroundedPlaces([square], { [square.id]: { ...SQUARE_GROUND, commons } }, {})).features;
    expect(theirs.properties).toMatchObject({ commonsFile: commons.file, commonsLicence: commons.licence });
    const [osm] = buildGroundFeatures(buildGroundedPlaces([square], grounds, {})).features;
    expect(osm.properties).not.toHaveProperty('commonsFile');
  });

  it('stays its pin at every zoom, and draws no ground, until its outline is read for the view (ADR-0241)', () => {
    const standing = { ...SQUARE_GROUND, geometry: undefined };
    const waiting = { [square.id]: standing };
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([square], {}, null, undefined, waiting)).features;
    expect(pin.geometry.coordinates).toEqual(SQUARE_GROUND.pin);
    expect(pin.properties).not.toHaveProperty('untilZoom');
    expect(buildGroundedPlaces([square], waiting, {})).toEqual([]);
    expect(groundPinPlace(standing)).not.toHaveProperty('untilZoom');
    expect(groundPinPlace(SQUARE_GROUND)).toMatchObject({ untilZoom: 11 });
  });

  it('leaves a pin of a place with no ground drawn at every zoom', () => {
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([mosque], {}, null, undefined, grounds)).features;
    expect(pin.properties).not.toHaveProperty('untilZoom');
  });

  it("keeps a whole's parts' pins beside its outline", () => {
    const whole = { ...square, has_parts: true };
    const parts = [
      { id: 911, longitude: 51.677, latitude: 32.656, in_region: true },
      { id: 912, longitude: 51.678, latitude: 32.659, in_region: true },
    ] as ExperienceLocation[];
    const markers = buildExperienceMarkers([whole], { [whole.id]: parts }, null, undefined, grounds);
    expect(markers.map(m => m.locationId)).toEqual([911, 912]);
    expect(markers.every(m => m.ground === undefined)).toBe(true);
    expect(buildGroundedPlaces([whole], grounds, { [whole.id]: parts })).toHaveLength(1);
  });
});

describe("a serial object's places, each drawn as its own ground (ADR-0242)", () => {
  // The Berlin Modernism Housing Estates: shown by their seven estates, and
  // holding no outline of their own. Britz's Hufeisensiedlung is an area on its
  // own outline from zoom 13; Zehlendorf's outline is not read yet.
  const BRITZ_GROUND: DrawnGround = {
    shape: 'area',
    pin: [13.4497, 52.4497],
    extent: [13.4444, 52.4467, 13.4552, 52.4527],
    shape_min_zoom: 13,
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[13.4444, 52.4467], [13.4552, 52.4467], [13.4552, 52.4527], [13.4444, 52.4527], [13.4444, 52.4467]]]],
    },
  };
  const estates = place(552, 'Berlin Modernism Housing Estates', 1, 'World Heritage Sites', 'cultural', { has_parts: true });
  const britz = { id: 38553, name: 'Großsiedlung Britz', longitude: 13.45, latitude: 52.45, in_region: true } as ExperienceLocation;
  const zehlendorf = { id: 38552, name: 'Waldsiedlung Zehlendorf', longitude: 13.257, latitude: 52.449, in_region: true } as ExperienceLocation;
  const locations = { [estates.id]: [britz, zehlendorf] };
  const estateGrounds = { [britz.id]: BRITZ_GROUND };

  it('draws Britz as its own outline, keyed by the estate, and nothing for the site itself', () => {
    const drawn = buildGroundedPlaces([estates], estateGrounds, locations);
    expect(drawn).toEqual([{
      placeId: britz.id, experienceId: estates.id, locationId: britz.id, name: 'Großsiedlung Britz',
      kindName: 'World Heritage Sites', ground: BRITZ_GROUND,
    }]);
    const [feature] = buildGroundFeatures(drawn).features;
    expect(feature.properties).toMatchObject({ [GROUND_PROMOTE_ID]: britz.id, experienceId: estates.id, locationId: britz.id });
    expect([12, 13].map(zoom => isDrawn(groundFillLayer, feature.properties ?? {}, zoom))).toEqual([false, true]);
  });

  it("leaves a place's ground to its own row, whichever row comes first", () => {
    // Britz listed on its own too, after the site that lists it: its own row owns its outline.
    const ownRow = place(britz.id, 'Großsiedlung Britz', 6, 'Monuments & memorials', 'memorial');
    for (const rows of [[estates, ownRow], [ownRow, estates]]) {
      const drawn = buildGroundedPlaces(rows, estateGrounds, locations);
      expect(drawn.map(g => [g.placeId, g.experienceId, g.locationId, g.alsoOf])).toEqual([[britz.id, britz.id, null, [estates.id]]]);
      // Selecting the estates still marks Britz's outline, which its own row opens.
      const [feature] = buildGroundFeatures(drawn, estates.id).features;
      expect(feature.properties?.selected).toBe(true);
    }
  });

  it('names an unnamed part by its reference, never by its site', () => {
    const unnamed = { ...britz, name: null, external_ref: '1239-005' } as unknown as ExperienceLocation;
    const [drawn] = buildGroundedPlaces([estates], estateGrounds, { [estates.id]: [unnamed] });
    expect(drawn.name).not.toBe(estates.name);
    expect(drawn.name).toContain('1239-005');
  });

  it("hands Britz's pin over to its outline at its zoom, and keeps Zehlendorf's pin at every zoom", () => {
    const markers = buildExperienceMarkers([estates], locations, null, undefined, estateGrounds);
    expect(markers.map(m => [m.locationId, m.longitude, m.latitude])).toEqual([
      [britz.id, BRITZ_GROUND.pin[0], BRITZ_GROUND.pin[1]], [zehlendorf.id, 13.257, 52.449],
    ]);
    const [britzPin, zehlendorfPin] = buildMarkerFeatures(markers).features;
    expect(britzPin.properties).toMatchObject({ untilZoom: 13 });
    expect(zehlendorfPin.properties).not.toHaveProperty('untilZoom');
  });

  it("draws the Villa dei Misteri's outline over Pompeii's, the smaller above", () => {
    const pompeii = { ...BRITZ_GROUND, geometry: { type: 'MultiPolygon' as const, coordinates: [[[[14.475, 40.745], [14.492, 40.745], [14.492, 40.756], [14.475, 40.756], [14.475, 40.745]]]] } };
    const villa = { ...BRITZ_GROUND, geometry: { type: 'MultiPolygon' as const, coordinates: [[[[14.477, 40.753], [14.479, 40.753], [14.479, 40.754], [14.477, 40.754], [14.477, 40.753]]]] } };
    const site = place(601, 'Archaeological Areas of Pompei, Herculaneum and Torre Annunziata', 1, 'World Heritage Sites', 'cultural', { has_parts: true });
    const parts = [
      { id: 37816, name: 'Pompeii', longitude: 14.485, latitude: 40.749, in_region: true },
      { id: 37821, name: 'Villa dei Misteri', longitude: 14.478, latitude: 40.7535, in_region: true },
    ] as ExperienceLocation[];
    const features = buildGroundFeatures(buildGroundedPlaces([site], { 37816: pompeii, 37821: villa }, { [site.id]: parts })).features;
    const key = (f: GeoJSON.Feature, layer: Drawn, name: string) => valueOf(layer, name, f.properties ?? {}, 16) as number;
    const [outer, inner] = features;
    expect(key(inner, groundFillLayer, 'fill-sort-key')).toBeGreaterThan(key(outer, groundFillLayer, 'fill-sort-key'));
    expect(key(inner, groundEdgeLayer, 'line-sort-key')).toBeGreaterThan(key(outer, groundEdgeLayer, 'line-sort-key'));
    // A tick on the Villa is the Villa's: its ground opens the Villa, never the site's other places.
    expect(inner.properties).toMatchObject({ placeId: 37821, locationId: 37821, experienceId: site.id });
  });
});

describe('a ground carries no name of its own (#2776)', () => {
  it('draws no label on an outline or a line: the hover card names the place', () => {
    expect(GROUND_ORDER.map(layer => layer.type)).not.toContain('symbol');
    expect(GROUND_ORDER.some(layer => 'layout' in layer && JSON.stringify(layer.layout).includes('text-field'))).toBe(false);
  });

  it('puts no point beside an area to hang a name on', () => {
    const features = buildGroundFeatures(buildGroundedPlaces([square], grounds, {})).features;
    expect(features.map(f => f.geometry.type)).toEqual(['MultiPolygon']);
  });
});

describe('a place standing on its ground that a whole lists as its part', () => {
  // The Øresund Bridge, also listed by a whole it is a part of: one pin, the
  // bridge's, whichever row is drawn first.
  const own = { id: bridge.id, longitude: 12.85, latitude: 55.57, own_pin: true, in_region: true } as ExperienceLocation;
  const whole = place(9100, 'A whole the bridge is a part of', 1, 'World Heritage Sites', 'cultural', { has_parts: true });
  const asPart = { id: bridge.id, longitude: 12.85, latitude: 55.57, in_region: true } as ExperienceLocation;
  const locations = { [bridge.id]: [own], [whole.id]: [asPart] };

  it("folds the whole's pin of the bridge into the bridge's pin, whichever is drawn first", () => {
    for (const order of [[bridge, whole], [whole, bridge]]) {
      const markers = buildExperienceMarkers(order, locations, null, undefined, grounds);
      expect(markers).toHaveLength(1);
      expect(markers[0]).toMatchObject({ experienceId: bridge.id, longitude: BRIDGE_GROUND.pin[0], latitude: BRIDGE_GROUND.pin[1] });
      expect(markers[0].experienceIds).toEqual(expect.arrayContaining([bridge.id, whole.id]));
    }
  });
});

describe('the moment a dot becomes its outline (ADR-0330)', () => {
  // Gartenstadt Falkenberg in Berlin, 362 m, is as long as its dot at zoom 10.85, and is drawn from the next quarter.
  const falkenberg: DrawnGround = { ...SQUARE_GROUND, shape_min_zoom: 11 };
  const siemensstadt: DrawnGround = { ...SQUARE_GROUND, shape_min_zoom: 10.25 };
  /** What MapLibre's own filter keeps of the pin and of the outline, on a tile of the view's whole zoom. */
  const drawnAt = (ground: DrawnGround, zoom: number, globalState: Record<string, unknown> = { [DRAWN_ZOOM_STATE]: drawnZoom(zoom) }) => {
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([square], {}, null, undefined, { [square.id]: ground })).features;
    const [outline] = buildGroundFeatures(buildGroundedPlaces([square], { [square.id]: ground }, {})).features;
    const isKept = (layer: { filter?: unknown }, properties: unknown) =>
      featureFilter(layer.filter as never, 'layer.filter' as never, globalState).filter({ zoom: Math.floor(zoom) } as never, { type: 1, properties } as never);
    return { dot: isKept(sceneTurningLayers.full, pin.properties), outline: isKept(groundFillLayer, outline.properties) };
  };

  it('comes at a quarter of a zoom, not at the whole one the tile is of', () => {
    expect(drawnAt(siemensstadt, 10.24)).toEqual({ dot: true, outline: false });
    expect(drawnAt(siemensstadt, 10.25)).toEqual({ dot: false, outline: true });
    expect(drawnAt(falkenberg, 10.99)).toEqual({ dot: true, outline: false });
    expect(drawnAt(falkenberg, 11)).toEqual({ dot: false, outline: true });
  });

  it('never draws both and never neither, at any zoom', () => {
    for (let zoom = 9; zoom < 12; zoom += 0.01) {
      const { dot, outline } = drawnAt(siemensstadt, zoom);
      expect(dot).toBe(!outline);
    }
  });

  it('is read off the tile on a map that keeps no such number', () => {
    expect(drawnAt(siemensstadt, 10.9, {})).toEqual({ dot: true, outline: false });
    expect(drawnAt(siemensstadt, 11, {})).toEqual({ dot: false, outline: true });
  });
});

describe('the grounds drawn', () => {
  it('follow the kind rule of their pins', () => {
    const drawn = buildGroundedPlaces([square, bridge, mosque], grounds, {});
    expect(drawn).toEqual([
      {
        placeId: square.id, experienceId: square.id, locationId: null, name: square.name, kindName: 'Squares & streets',
        ground: SQUARE_GROUND,
      },
      {
        placeId: bridge.id, experienceId: bridge.id, locationId: null, name: bridge.name,
        kindName: 'Bridges & engineering marvels', ground: BRIDGE_GROUND,
      },
    ]);
    // With one kind chosen, the other's outlines go with its pins.
    expect(buildGroundedPlaces([square, bridge], grounds, {}, BRIDGES))
      .toEqual([expect.objectContaining({ experienceId: bridge.id })]);
  });

  it('are brown, green where the traveller has been, and red for the open one alone, in either theme', () => {
    const drawn = buildGroundedPlaces([square, bridge], grounds, {});
    const colours = (selected: number | null, mode: 'light' | 'dark', been?: number) =>
      buildGroundFeatures(drawn, selected, { mode, isBeen: id => id === been }).features.map(f => f.properties?.color);
    expect(colours(null, 'light')).toEqual([GROUND.light.place, GROUND.light.place]);
    expect(colours(null, 'dark', bridge.id)).toEqual([GROUND.dark.place, GROUND.dark.been]);
    expect(colours(bridge.id, 'light', bridge.id)).toEqual([GROUND.light.place, OPEN_PLACE]);
  });

  it('carry the geometry as it came, the area as an area and the line as a line', () => {
    const features = buildGroundFeatures(buildGroundedPlaces([square, bridge], grounds, {})).features;
    expect(features.map(f => [f.geometry.type, f.properties?.shape, f.properties?.fromZoom]))
      .toEqual([['MultiPolygon', 'area', 11], ['MultiLineString', 'line', 7]]);
  });

  it('stop the pin layer at its ground', () => {
    for (const { filter } of Object.values(sceneTurningLayers)) expect(JSON.stringify(filter)).toContain(JSON.stringify(UNTIL_ITS_GROUND));
    // MapLibre lays out a whole source again as the number changes, so the thousands of other pins do not read it.
    expect(JSON.stringify(sceneMarkerLayer)).not.toContain('global-state');
    expect(GROUND_ORDER.map(l => l.source)).toEqual(GROUND_ORDER.map(() => 'exp-ground'));
  });
});

/** A `step`'s output at `x`, from its first output and its stops. */
function stepAt(x: number, [first, ...stops]: unknown[]): unknown {
  let value = first;
  for (let i = 0; i < stops.length; i += 2) if (x >= (stops[i] as number)) value = stops[i + 1];
  return value;
}

/**
 * The few expression operators the ground and the selection layers are written
 * in, evaluated for one feature at one zoom of the view as MapLibre does, so a
 * spec can ask what is drawn where rather than how the expression is spelled.
 */
function evaluate(expr: unknown, properties: Record<string, unknown>, zoom: number, state: Record<string, unknown> = {}): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr as [string, ...unknown[]];
  const at = (arg: unknown) => evaluate(arg, properties, zoom, state);
  switch (op) {
    case 'zoom': return Math.floor(zoom);
    case 'global-state': return args[0] === DRAWN_ZOOM_STATE ? drawnZoom(zoom) : null;
    case 'number': return args.map(at).find(value => typeof value === 'number');
    case 'get': return properties[args[0] as string] ?? null;
    case 'feature-state': return state[args[0] as string] ?? null;
    case 'boolean': return typeof at(args[0]) === 'boolean' ? at(args[0]) : at(args[1]);
    case 'has': return (args[0] as string) in properties;
    case '!': return at(args[0]) !== true;
    case 'any': return args.some(arg => at(arg) === true);
    case 'all': return args.every(arg => at(arg) === true);
    case '==': return at(args[0]) === at(args[1]);
    case 'literal': return args[0];
    case 'in': return (at(args[1]) as unknown[]).includes(at(args[0]));
    case '<': return (at(args[0]) as number) < (at(args[1]) as number);
    case '>=': return (at(args[0]) as number) >= (at(args[1]) as number);
    case '+': return (at(args[0]) as number) + (at(args[1]) as number);
    case 'step': return at(stepAt(at(args[0]) as number, args.slice(1)));
    case '-': return args.length === 1 ? -(at(args[0]) as number) : (at(args[0]) as number) - (at(args[1]) as number);
    case 'case': {
      for (let i = 0; i + 1 < args.length; i += 2) if (at(args[i]) === true) return at(args[i + 1]);
      return at(args[args.length - 1]);
    }
    default: throw new Error(`the spec's evaluator has no ${op}`);
  }
}

type Drawn = { filter?: unknown; layout?: object; paint?: object };
const isDrawn = (layer: Drawn, properties: Record<string, unknown>, zoom: number) =>
  layer.filter === undefined || evaluate(layer.filter, properties, zoom) === true;
const valueOf = (layer: Drawn, key: string, properties: Record<string, unknown>, zoom: number, state: Record<string, unknown> = {}) =>
  evaluate({ ...layer.layout, ...layer.paint }[key as never], properties, zoom, state);

describe('the selected place on its own outline or line (#2763)', () => {
  const highlightLayers = [sceneHighlightRingLayer, sceneHighlightPointLayer];
  const dotOf = (places: Parameters<typeof buildHighlightData>[0]) =>
    buildHighlightData(places).features[0].properties as Record<string, unknown>;

  it('keeps its ring and dot at its pin below its zoom, and none at its centre from it', () => {
    // Meidan Emam, its outline from zoom 11: ringed at 10, not at 16 over its name.
    const squareDot = dotOf([groundPinPlace(SQUARE_GROUND)]);
    // The Øresund Bridge, its line from zoom 7.
    const bridgeDot = dotOf([groundPinPlace(BRIDGE_GROUND)]);
    for (const layer of highlightLayers) {
      expect([10, 11, 16].map(zoom => isDrawn(layer, squareDot, zoom))).toEqual([true, false, false]);
      expect([6, 7].map(zoom => isDrawn(layer, bridgeDot, zoom))).toEqual([true, false]);
    }
  });

  it('keeps the ring of a selected place with no ground at every zoom', () => {
    const mosqueDot = dotOf([{ coordinates: [51.6772, 32.6548], locationId: null, name: null }]);
    for (const layer of highlightLayers) expect(isDrawn(layer, mosqueDot, 18)).toBe(true);
  });

  it('draws it whatever kind is chosen, and leaves the others of its kind out', () => {
    const drawn = buildGroundedPlaces([square, bridge], grounds, {}, 4, new Map(), square.id);
    expect(drawn.map(each => each.experienceId)).toEqual([square.id]);
  });

  it('marks only the selected place\'s feature', () => {
    const places = buildGroundedPlaces([square, bridge], grounds, {});
    expect(buildGroundFeatures(places, square.id).features.map(f => f.properties?.selected)).toEqual([true, false]);
    expect(buildGroundFeatures(places, bridge.id).features.map(f => f.properties?.selected)).toEqual([false, true]);
    expect(buildGroundFeatures(places).features.map(f => f.properties?.selected)).toEqual([false, false]);
  });

  const props = (f: GeoJSON.Feature) => f.properties ?? {};
  const drawnFor = (f: GeoJSON.Feature, zoom: number) => GROUND_ORDER.filter(layer => isDrawn(layer, props(f), zoom)).map(layer => layer.id);

  it('draws it between two pale lines, which no other place has: the open place is told without its red', () => {
    const places = buildGroundedPlaces([square, bridge], grounds, {});
    for (const id of [square.id, bridge.id]) {
      const features = buildGroundFeatures(places, id, { isBeen: each => each !== id }).features;
      const cased = features.filter(f => isDrawn(groundSelectedCasingLayer, props(f), 16));
      expect(cased.map(f => props(f).experienceId)).toEqual([id]);
    }
    expect(groundSelectedCasingLayer.paint?.['line-color']).toBe(OPEN_CASING);
    // The pale lines stand outside the band, so the name of the street is read between them.
    const [, line] = buildGroundFeatures(places, bridge.id).features;
    for (const zoom of [9, 13, 14, 16, 18]) {
      expect(valueOf(groundSelectedCasingLayer, 'line-gap-width', props(line), zoom))
        .toBe(valueOf(groundSelectedLineLayer, 'line-width', props(line), zoom));
    }
  });

  it('draws an open street stronger than any other from afar, and lets its name be read from close by', () => {
    const [street] = buildGroundFeatures(buildGroundedPlaces([bridge], grounds, {}), bridge.id).features;
    const strength = (layer: Drawn, zoom: number, state = {}) => valueOf(layer, 'line-opacity', props(street), zoom, state) as number;
    for (const zoom of [9, 13]) expect(strength(groundSelectedLineLayer, zoom)).toBeGreaterThan(strength(groundLineLayer, zoom, { hovered: true }));
    expect(strength(groundSelectedLineLayer, 16)).toBeLessThanOrEqual(0.5);
  });

  it('draws the open place once, in its own layers, the outline over its neighbours in the tone', () => {
    const places = buildGroundedPlaces([square, bridge], grounds, {});
    const [area] = buildGroundFeatures(places, square.id).features;
    const [, line] = buildGroundFeatures(places, bridge.id).features;
    expect(drawnFor(area, 16)).toEqual([LAYER_GROUND_FILL, groundSelectedCasingLayer.id, groundSelectedEdgeLayer.id]);
    expect(drawnFor(area, 11)).toEqual(drawnFor(area, 16));
    expect(drawnFor(line, 16)).toEqual([groundSelectedCasingLayer.id, groundSelectedLineLayer.id]);
    const key = (selected: boolean) => valueOf(groundFillLayer, 'fill-sort-key', { ...props(area), selected }, 16) as number;
    expect(key(true)).toBeGreaterThan(key(false));
    // And a click on the open street still opens it.
    expect(GROUND_LAYERS).toContain(groundSelectedLineLayer.id);
  });

  it('draws the open place over every other stroke: a square crossed by a bridge', () => {
    const at = (layer: { id: string }) => GROUND_ORDER.findIndex(l => l.id === layer.id);
    for (const open of [groundSelectedCasingLayer, groundSelectedEdgeLayer, groundSelectedLineLayer]) {
      for (const plain of [groundFillLayer, groundSoftLayer, groundEdgeLayer, groundLineLayer, groundBeenLineLayer]) {
        expect(at(open)).toBeGreaterThan(at(plain));
      }
    }
  });
});

describe('a street and a small square from afar and from close by (#3738)', () => {
  const props = (f: GeoJSON.Feature) => f.properties ?? {};
  const drawnFor = (f: GeoJSON.Feature, zoom: number) => GROUND_ORDER.filter(layer => isDrawn(layer, props(f), zoom)).map(layer => layer.id);
  const featuresOf = (been: boolean) => buildGroundFeatures(buildGroundedPlaces([square, bridge], grounds, {}), null, { isBeen: () => been }).features;

  it('draws a street as a soft brown band until zoom 14, and as an ochre one from it, never narrower than it was', () => {
    const [, street] = featuresOf(false);
    const at = (key: string) => [9, 13.9, 14, 16].map(zoom => valueOf(groundLineLayer, key, props(street), zoom));
    expect(at('line-color')).toEqual([GROUND.light.place, GROUND.light.place, GROUND.light.street, GROUND.light.street]);
    expect(at('line-width')).toEqual([4, 4, 8, 12]);
    // See-through at every zoom: the street's name lies under it.
    for (const opacity of at('line-opacity')) expect(opacity).toBeLessThan(0.5);
  });

  it("draws the square as a tone alone while it is small, and gives it its edge once it is two zooms in or the streets are near", () => {
    const [area] = featuresOf(false);
    // Naqsh-e Jahan Square, its outline from zoom 11 at 16 pixels: 64 pixels long at 13.
    expect([11, 12].map(zoom => drawnFor(area, zoom))).toEqual(Array(2).fill([LAYER_GROUND_FILL, groundSoftLayer.id]));
    expect([13, 14, 18].map(zoom => drawnFor(area, zoom))).toEqual(Array(3).fill([LAYER_GROUND_FILL, groundEdgeLayer.id]));
    // A courtyard drawn from zoom 14 has its edge at once.
    const late = { ...props(area), fromZoom: 14 };
    expect([isDrawn(groundEdgeLayer, late, 14), isDrawn(groundSoftLayer, late, 14)]).toEqual([true, false]);
  });

  it('tells a place the traveller has been to by a line, and not by its green alone', () => {
    const [square0, street0] = featuresOf(false);
    const [square1, street1] = featuresOf(true);
    for (const zoom of [11, 12, 14, 18]) {
      // A line runs along a street's band: in its middle from afar, on both its sides where the street's name is read.
      expect([isDrawn(groundBeenLineLayer, props(street0), zoom), isDrawn(groundBeenLineLayer, props(street1), zoom)]).toEqual([false, true]);
      expect(valueOf(groundBeenLineLayer, 'line-gap-width', props(street1), zoom))
        .toBe(zoom < 14 ? 0 : valueOf(groundLineLayer, 'line-width', props(street1), zoom));
      // A square has its edge at every zoom, twice as thick as another's.
      expect(isDrawn(groundEdgeLayer, props(square1), zoom)).toBe(true);
      expect(valueOf(groundEdgeLayer, 'line-width', props(square1), zoom)).toBe(2);
      expect(valueOf(groundEdgeLayer, 'line-width', props(square0), zoom)).toBe(1);
    }
    expect(valueOf(groundLineLayer, 'line-color', props(street1), 16)).toBe(GROUND.light.been);
  });
});

describe('the ground under the pointer', () => {
  const at = { x: 1, y: 1 } as maplibregl.Point;
  function mapWith(underPins: unknown[], underGround: unknown[]) {
    return {
      getLayer: () => ({}),
      queryRenderedFeatures: vi.fn((_point: unknown, { layers }: { layers: string[] }) => (
        layers.includes(LAYER_GROUND_FILL) ? underGround : underPins)),
    } as unknown as maplibregl.Map;
  }

  const ids = (map: maplibregl.Map) => groundsUnderPointer(map, at).map(p => p.experienceId);

  it('is the square, from inside its outline', () => {
    const map = mapWith([], [{ properties: { placeId: square.id, experienceId: square.id } }]);
    expect(ids(map)).toEqual([square.id]);
  });

  it('leaves a pin over the outline to answer for itself: the Shah Mosque, not the square', () => {
    const map = mapWith([{ properties: { experienceId: mosque.id } }], [{ properties: { placeId: square.id, experienceId: square.id } }]);
    expect(ids(map)).toEqual([]);
  });

  it('asks only the layers the style holds', () => {
    const map = {
      getLayer: (id: string) => (id === LAYER_GROUND_LINE ? {} : undefined),
      queryRenderedFeatures: vi.fn(() => [{ properties: { placeId: bridge.id, experienceId: bridge.id } }]),
    } as unknown as maplibregl.Map;
    expect(ids(map)).toEqual([bridge.id]);
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith(at, { layers: [LAYER_GROUND_LINE] });
  });
});

describe('the credit an outline or a line carries', () => {
  it('names what is drawn, and is nothing while nothing is', () => {
    expect(groundCreditWords({ areas: 0, lines: 0 })).toBeNull();
    expect(groundCreditWords({ areas: 1, lines: 0 })).toBe('Outline');
    expect(groundCreditWords({ areas: 2, lines: 1 })).toBe('Outlines and line');
    expect(groundCreditWords({ areas: 0, lines: 3 })).toBe('Lines');
  });
});

describe('a hovered place on its own outline or line (#2772, #2776)', () => {
  const HOVERED = { hovered: true };
  const props = (f: GeoJSON.Feature) => f.properties ?? {};

  it('draws an outline and a street stronger, one the traveller has been to included', () => {
    for (const been of [false, true]) {
      const [outline, street] = buildGroundFeatures(buildGroundedPlaces([square, bridge], grounds, {}), null, { isBeen: () => been }).features;
      for (const zoom of [11, 16]) {
        for (const [layer, key, f] of [
          [groundFillLayer, 'fill-opacity', outline], [groundEdgeLayer, 'line-width', outline], [groundLineLayer, 'line-opacity', street],
        ] as const) {
          expect(valueOf(layer, key, props(f), zoom, HOVERED) as number).toBeGreaterThan(valueOf(layer, key, props(f), zoom) as number);
        }
      }
    }
  });

  it('is never drawn as the open place is', () => {
    const [outline] = buildGroundFeatures(buildGroundedPlaces([square], grounds, {})).features;
    expect(isDrawn(groundSelectedCasingLayer, props(outline), 16)).toBe(false);
  });

  it('keys each ground by its place, the id its hover is written under', () => {
    const features = buildGroundFeatures(buildGroundedPlaces([square, bridge], grounds, {})).features;
    expect(features.map(f => f.properties?.[GROUND_PROMOTE_ID])).toEqual([square.id, bridge.id]);
  });

  it('rings a hovered pin only until its ground is drawn: Meidan Emam at 10, not at 16', () => {
    const hoverLayers = [sceneHoverGlowLayer, sceneHoverRingLayer];
    const [atPin] = buildPointsHoverData([{ coordinates: SQUARE_GROUND.pin, untilZoom: 11 }]).features;
    const [plain] = buildPointsHoverData([[51.6772, 32.6548]]).features;
    for (const layer of hoverLayers) {
      expect([10, 16].map(zoom => isDrawn(layer, props(atPin), zoom))).toEqual([true, false]);
      expect(isDrawn(layer, props(plain), 16)).toBe(true);
    }
  });
});

describe('how much ground a place covers', () => {
  // Red Square inside the Kremlin and Red Square's outline, both near 55.75° N.
  const box = (w: number, s: number, e: number, n: number): DrawnGround['geometry'] => ({
    type: 'MultiPolygon', coordinates: [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]],
  });

  it('orders an outline inside another before it, and a line before both', () => {
    const redSquare = groundSize(box(37.619, 55.753, 37.623, 55.756));
    const kremlin = groundSize(box(37.610, 55.747, 37.625, 55.757));
    expect(redSquare).toBeGreaterThan(0);
    expect(redSquare).toBeLessThan(kremlin);
    expect(groundSize(BRIDGE_GROUND.geometry)).toBe(0);
  });

  it('ranks an outline inside another the smaller wherever either ring starts', () => {
    // The outer ring starts on its northern edge, the inner one on its southern.
    const outer: DrawnGround['geometry'] = {
      type: 'MultiPolygon', coordinates: [[[[0, 56], [0, 55], [1, 55], [1, 56], [0, 56]]]],
    };
    const inner = box(0.0001, 55.0001, 0.9999, 55.9999);
    expect(groundSize(inner)).toBeLessThan(groundSize(outer));
  });

  it('leaves out an outline\'s hole', () => {
    const holed: DrawnGround['geometry'] = {
      type: 'MultiPolygon',
      coordinates: [[
        [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]],
        [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]],
      ]],
    };
    expect(groundSize(holed)).toBeCloseTo(groundSize(box(0, 0, 4, 4)) * 0.75, 6);
  });
});
