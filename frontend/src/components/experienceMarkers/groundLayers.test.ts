import { describe, it, expect, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import type { Experience, ExperienceLocation, PlaceGround } from '../../api/experiences';
import { experienceColor } from '../../utils/kindColors';
import { buildExperienceMarkers, buildGroundedPlaces } from './buildMarkers';
import {
  buildGroundFeatures, GROUND_ORDER, LAYER_GROUND_FILL, LAYER_GROUND_LINE, UNTIL_ITS_GROUND,
} from './groundLayers';
import { buildMarkerFeatures, SCENE_MARKER_ORDER } from './scene';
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

const SQUARE_GROUND: PlaceGround = {
  shape: 'area',
  pin: [51.6773, 32.6575],
  extent: [51.6760, 32.6550, 51.6786, 32.6600],
  shape_min_zoom: 11,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[[[51.6760, 32.6550], [51.6786, 32.6550], [51.6786, 32.6600], [51.6760, 32.6600], [51.6760, 32.6550]]]],
  },
};

const BRIDGE_GROUND: PlaceGround = {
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
      const markers = buildExperienceMarkers(order, locations, new Set(['World Heritage Sites', 'Bridges & engineering marvels']), null, undefined, grounds);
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
    // With one kind open in the list, the other kind's outlines go with its pins.
    expect(buildGroundedPlaces([square, bridge], grounds, new Set(['Bridges & engineering marvels'])))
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
