import { describe, it, expect, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import type { DrawnGround, Experience, ExperienceLocation, StandingGround } from '../../api/experiences';
import { experienceColor } from '../../utils/kindColors';
import { buildExperienceMarkers, buildGroundedPlaces } from './buildMarkers';
import {
  buildGroundFeatures, GROUND_ORDER, LAYER_GROUND_FILL, LAYER_GROUND_LINE, UNTIL_ITS_GROUND,
  GROUND_LAYERS, groundEdgeLayer, groundFillLayer, groundLineLayer, groundSelectedEdgeLayer, groundSelectedLineLayer,
} from './groundLayers';
import {
  buildHighlightData, buildMarkerFeatures, groundPinPlace, SCENE_MARKER_ORDER, SCENE_OVERLAY_ORDER, SCENE_SOURCES,
} from './scene';
import { groundUnderPointer } from './useGroundClicks';
import { groundCreditWords } from './GroundCredit';
import { POINTER_LAYERS } from './markerUnderPointer';

/**
 * An area and a line drawn as what they are (ADR-0218 decision 5, #2652), on
 * two real places: Naqsh-e Jahan Square in Isfahan, 560 m from end to end,
 * which the database draws as its outline from zoom 11 and a pin below; and the
 * Øresund Bridge, its 8 km line from zoom 7. The Shah Mosque stands on the
 * square's southern edge and keeps its own pin over the outline.
 */

const SQUARES = 9;
const BRIDGES = 8;

const SQUARE_GROUND: DrawnGround & StandingGround = {
  shape: 'area',
  pin: [51.6773, 32.6575],
  extent: [51.6760, 32.6550, 51.6786, 32.6600],
  shape_min_zoom: 11,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[[[51.6760, 32.6550], [51.6786, 32.6550], [51.6786, 32.6600], [51.6760, 32.6600], [51.6760, 32.6550]]]],
  },
};

const BRIDGE_GROUND: DrawnGround & StandingGround = {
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
const ownPoint = { id: 901, longitude: 51.6773, latitude: 32.6582, own_point: true, in_region: true } as ExperienceLocation;

describe('a place standing on its own outline or line', () => {
  it('is one pin, at the pin the database put on its ground, not at the point a source gave', () => {
    const markers = buildExperienceMarkers([square], { [square.id]: [ownPoint] }, new Set(), null, undefined, grounds);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      experienceId: square.id, longitude: 51.6773, latitude: 32.6575, locationId: 901, ground: SQUARE_GROUND,
    });
  });

  it('hands its pin over to its ground at one zoom: the pin until 11, the outline from it', () => {
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([square], {}, new Set(), null, undefined, grounds)).features;
    expect(pin.properties).toMatchObject({ untilZoom: 11 });
    const [outline] = buildGroundFeatures(buildGroundedPlaces([square], grounds, new Set())).features;
    expect(outline.properties).toMatchObject({ fromZoom: 11, shape: 'area' });
  });

  it('stays its pin at every zoom, and draws no ground, until its outline is read for the view (ADR-0241)', () => {
    const standing = { ...SQUARE_GROUND, geometry: undefined };
    const waiting = { [square.id]: standing };
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([square], {}, new Set(), null, undefined, waiting)).features;
    expect(pin.geometry.coordinates).toEqual(SQUARE_GROUND.pin);
    expect(pin.properties).not.toHaveProperty('untilZoom');
    expect(buildGroundedPlaces([square], waiting, new Set())).toEqual([]);
    expect(groundPinPlace(standing)).not.toHaveProperty('untilZoom');
    expect(groundPinPlace(SQUARE_GROUND)).toMatchObject({ untilZoom: 11 });
  });

  it('leaves a pin of a place with no ground drawn at every zoom', () => {
    const [pin] = buildMarkerFeatures(buildExperienceMarkers([mosque], {}, new Set(), null, undefined, grounds)).features;
    expect(pin.properties).not.toHaveProperty('untilZoom');
  });

  it("keeps a whole's parts' pins beside its outline", () => {
    const whole = { ...square, has_parts: true };
    const parts = [
      { id: 911, longitude: 51.677, latitude: 32.656, in_region: true },
      { id: 912, longitude: 51.678, latitude: 32.659, in_region: true },
    ] as ExperienceLocation[];
    const markers = buildExperienceMarkers([whole], { [whole.id]: parts }, new Set(), null, undefined, grounds);
    expect(markers.map(m => m.locationId)).toEqual([911, 912]);
    expect(markers.every(m => m.ground === undefined)).toBe(true);
    expect(buildGroundedPlaces([whole], grounds, new Set())).toHaveLength(1);
  });
});

describe("a serial object's outline (ADR-0239)", () => {
  // The Berlin Modernism Housing Estates: shown by its seven estates, and its
  // outline, an area round each of six of them, drawn under their pins from
  // zoom 10. It holds no pin and no frame of its own.
  const ESTATES_GROUND: DrawnGround = {
    shape: 'none',
    pin: null,
    extent: null,
    shape_min_zoom: 10,
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[13.25, 52.44], [13.26, 52.44], [13.26, 52.45], [13.25, 52.45], [13.25, 52.44]]]],
    },
  };
  const estates = place(552, 'Berlin Modernism Housing Estates', 1, 'World Heritage Sites', 'cultural', { has_parts: true });
  const zehlendorf = { id: 931, longitude: 13.257, latitude: 52.449, in_region: true } as ExperienceLocation;

  it('is washed and edged from its zoom, with no name and no pin of its own', () => {
    const features = buildGroundFeatures(buildGroundedPlaces([estates], { [estates.id]: ESTATES_GROUND }, new Set())).features;
    expect(features.map(f => [f.geometry.type, f.properties?.shape, f.properties?.fromZoom]))
      .toEqual([['MultiPolygon', 'none', 10]]);
    const outline = features[0].properties ?? {};
    expect([9, 10].map(zoom => isDrawn(groundFillLayer, outline, zoom))).toEqual([false, true]);
    expect([9, 10].map(zoom => isDrawn(groundEdgeLayer, outline, zoom))).toEqual([false, true]);
  });

  it("keeps its parts' pins at every zoom over it", () => {
    const markers = buildExperienceMarkers(
      [estates], { [estates.id]: [zehlendorf] }, new Set(), null, undefined, { [estates.id]: ESTATES_GROUND });
    expect(markers.map(m => m.locationId)).toEqual([931]);
    const [pin] = buildMarkerFeatures(markers).features;
    expect(pin.properties).not.toHaveProperty('untilZoom');
  });

  it('draws no name, though an area under the same filter does', () => {
    const named = GROUND_ORDER.filter(layer => layer.type === 'symbol' && JSON.stringify(layer.filter).includes('"area"'));
    expect(named.length).toBeGreaterThan(0);
    expect(named.every(layer => !JSON.stringify(layer.filter).includes('"none"'))).toBe(true);
  });
});

describe("a place standing on its ground, with two points of its own", () => {
  // The Øresund Bridge's two points, the second also listed by a whole the
  // bridge is a part of: both are drawn at the bridge's one pin.
  const second = { id: 902, longitude: 12.85, latitude: 55.57, own_point: true, in_region: true } as ExperienceLocation;
  const first = { ...second, id: 901, longitude: 12.80 } as ExperienceLocation;
  const whole = place(9100, 'A whole the bridge is a part of', 1, 'World Heritage Sites', 'cultural', { has_parts: true });
  const asPart = { id: 902, longitude: 12.85, latitude: 55.57, in_region: true } as ExperienceLocation;
  const locations = { [bridge.id]: [first, second], [whole.id]: [asPart] };

  it("folds a whole's pin of its second point into its pin, whichever is drawn first", () => {
    for (const order of [[bridge, whole], [whole, bridge]]) {
      const markers = buildExperienceMarkers(order, locations, new Set(), null, undefined, grounds);
      expect(markers).toHaveLength(1);
      expect(markers[0]).toMatchObject({ experienceId: bridge.id, longitude: BRIDGE_GROUND.pin[0], latitude: BRIDGE_GROUND.pin[1] });
      expect(markers[0].experienceIds).toEqual(expect.arrayContaining([bridge.id, whole.id]));
      expect(markers[0].kindColors).toHaveLength(2);
    }
  });
});

describe('the grounds drawn', () => {
  it('are drawn in the colour their pin takes, under the same kind rule', () => {
    const drawn = buildGroundedPlaces([square, bridge, mosque], grounds, new Set());
    expect(drawn).toEqual([
      { experienceId: square.id, name: square.name, color: experienceColor(SQUARES, 'square'), ground: SQUARE_GROUND },
      { experienceId: bridge.id, name: bridge.name, color: experienceColor(BRIDGES, 'bridge'), ground: BRIDGE_GROUND },
    ]);
    // With one kind folded in the list, its outlines go with its pins.
    expect(buildGroundedPlaces([square, bridge], grounds, new Set(['Squares & streets'])))
      .toEqual([expect.objectContaining({ experienceId: bridge.id })]);
  });

  it('carry the geometry as it came, the area as an area and the line as a line', () => {
    const features = buildGroundFeatures(buildGroundedPlaces([square, bridge], grounds, new Set())).features;
    expect(features.map(f => [f.geometry.type, f.properties?.shape, f.properties?.fromZoom]))
      .toEqual([['MultiPolygon', 'area', 11], ['Point', 'area', 11], ['MultiLineString', 'line', 7]]);
    // The square's name stands once, at its pin, however many tiles its outline crosses.
    expect(features[1].geometry).toEqual({ type: 'Point', coordinates: SQUARE_GROUND.pin });
  });

  it('stop every pin layer, the split disc\'s included, at its ground', () => {
    expect(SCENE_MARKER_ORDER.length).toBeGreaterThan(1);
    for (const layer of SCENE_MARKER_ORDER) {
      expect(JSON.stringify(layer.filter)).toContain(JSON.stringify(UNTIL_ITS_GROUND));
    }
    expect(GROUND_ORDER.map(l => l.source)).toEqual(GROUND_ORDER.map(() => 'exp-ground'));
  });
});

/**
 * The few expression operators the ground and the selection layers are written
 * in, evaluated for one feature at one zoom as MapLibre does, so a spec can ask
 * what is drawn where rather than how the expression is spelled.
 */
function evaluate(expr: unknown, properties: Record<string, unknown>, zoom: number): unknown {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr as [string, ...unknown[]];
  const at = (arg: unknown) => evaluate(arg, properties, zoom);
  switch (op) {
    case 'zoom': return zoom;
    case 'get': return properties[args[0] as string] ?? null;
    case 'has': return (args[0] as string) in properties;
    case '!': return at(args[0]) !== true;
    case 'any': return args.some(arg => at(arg) === true);
    case 'all': return args.every(arg => at(arg) === true);
    case '==': return at(args[0]) === at(args[1]);
    case 'literal': return args[0];
    case 'in': return (at(args[1]) as unknown[]).includes(at(args[0]));
    case '<': return (at(args[0]) as number) < (at(args[1]) as number);
    case '>=': return (at(args[0]) as number) >= (at(args[1]) as number);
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
const valueOf = (layer: Drawn, key: string, properties: Record<string, unknown>, zoom: number) =>
  evaluate({ ...layer.layout, ...layer.paint }[key as never], properties, zoom);

describe('the selected place on its own outline or line (#2763)', () => {
  const highlightLayers = SCENE_OVERLAY_ORDER.filter(layer => layer.source === SCENE_SOURCES.highlight);
  const dotOf = (places: Parameters<typeof buildHighlightData>[0]) =>
    buildHighlightData(places).features[0].properties as Record<string, unknown>;

  it('keeps its ring and dot at its pin below its zoom, and none at its centre from it', () => {
    expect(highlightLayers.map(layer => layer.id)).toEqual(['exp-highlight-ring', 'exp-highlight-point']);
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

  it('marks only the selected place\'s features, its name\'s point included', () => {
    const places = buildGroundedPlaces([square, bridge], grounds, new Set());
    expect(buildGroundFeatures(places, square.id).features.map(f => f.properties?.selected)).toEqual([true, true, false]);
    expect(buildGroundFeatures(places, bridge.id).features.map(f => f.properties?.selected)).toEqual([false, false, true]);
    expect(buildGroundFeatures(places).features.map(f => f.properties?.selected)).toEqual([false, false, false]);
  });

  it('draws a selected outline with a stronger edge and wash, over its neighbours', () => {
    const places = buildGroundedPlaces([square], grounds, new Set());
    const [selected] = buildGroundFeatures(places, square.id).features;
    const [plain] = buildGroundFeatures(places).features;
    const props = (f: GeoJSON.Feature) => f.properties ?? {};
    const at16 = (layer: Drawn, key: string, f: GeoJSON.Feature) => valueOf(layer, key, props(f), 16) as number;
    expect(at16(groundFillLayer, 'fill-opacity', selected)).toBeGreaterThan(at16(groundFillLayer, 'fill-opacity', plain));
    expect(at16(groundFillLayer, 'fill-sort-key', selected)).toBeGreaterThan(at16(groundFillLayer, 'fill-sort-key', plain));
    // The selected edge is a layer of its own, drawn only for the selected square.
    expect([isDrawn(groundSelectedEdgeLayer, props(selected), 16), isDrawn(groundSelectedEdgeLayer, props(plain), 16)])
      .toEqual([true, false]);
    expect(at16(groundSelectedEdgeLayer, 'line-width', selected)).toBeGreaterThan(at16(groundEdgeLayer, 'line-width', plain));
  });

  it('draws a selected line with a stronger stroke, over its neighbours', () => {
    const places = buildGroundedPlaces([bridge], grounds, new Set());
    const [selected] = buildGroundFeatures(places, bridge.id).features;
    const [plain] = buildGroundFeatures(places).features;
    const props = (f: GeoJSON.Feature) => f.properties ?? {};
    expect([isDrawn(groundSelectedLineLayer, props(selected), 9), isDrawn(groundSelectedLineLayer, props(plain), 9)])
      .toEqual([true, false]);
    expect(valueOf(groundSelectedLineLayer, 'line-width', props(selected), 9) as number)
      .toBeGreaterThan(valueOf(groundLineLayer, 'line-width', props(plain), 9) as number);
    // And a click on its wider stroke still opens it.
    expect(GROUND_LAYERS).toContain(groundSelectedLineLayer.id);
  });

  it('draws the selected edge or line over every unselected stroke: a square crossed by a bridge', () => {
    const at = (layer: { id: string }) => GROUND_ORDER.findIndex(l => l.id === layer.id);
    for (const selected of [groundSelectedEdgeLayer, groundSelectedLineLayer]) {
      for (const plain of [groundFillLayer, groundEdgeLayer, groundLineLayer]) expect(at(selected)).toBeGreaterThan(at(plain));
    }
  });
});

describe('a click on a ground', () => {
  const at = { x: 1, y: 1 } as maplibregl.Point;
  function mapWith(underPins: unknown[], underGround: unknown[]) {
    return {
      getLayer: () => ({}),
      queryRenderedFeatures: vi.fn((_point: unknown, { layers }: { layers: string[] }) => (
        layers.includes(LAYER_GROUND_FILL) ? underGround : underPins)),
    } as unknown as maplibregl.Map;
  }

  it('opens the square from inside its outline', () => {
    const map = mapWith([], [{ properties: { experienceId: square.id } }]);
    expect(groundUnderPointer(map, at)).toBe(square.id);
  });

  it('leaves a pin over the outline to answer for itself: the Shah Mosque, not the square', () => {
    const map = mapWith([{ properties: { experienceId: mosque.id } }], [{ properties: { experienceId: square.id } }]);
    expect(groundUnderPointer(map, at)).toBeNull();
  });

  it('asks only the layers the style holds', () => {
    const map = {
      getLayer: (id: string) => (id === LAYER_GROUND_LINE ? {} : undefined),
      queryRenderedFeatures: vi.fn(() => [{ properties: { experienceId: bridge.id } }]),
    } as unknown as maplibregl.Map;
    expect(groundUnderPointer(map, at, POINTER_LAYERS)).toBe(bridge.id);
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
