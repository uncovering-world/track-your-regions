import { describe, it, expect, vi } from 'vitest';
import type { MapGeoJSONFeature, Point } from 'maplibre-gl';
import { hoverKeyOf, LAYER_TOWNS, markerUnderPointer, POINTER_LAYERS, type QueryableMap, townUnderPointer } from './markerUnderPointer';
import { LAYER_CHOSEN_REACH, LAYER_HIGHLIGHT_POINT, LAYER_MARKERS, MARKER_LAYERS } from './scene';

/**
 * The one question hover and click both ask (#1916): what the pointer means,
 * a dot of the selected object first and else the nearest pin. The Serapeum of Alexandria
 * and Pompey's Pillar are 81 m apart; with the Serapeum selected, its dot is
 * drawn over the Pillar's pin at city zoom, and both gestures must answer the
 * dot.
 */

const SERAPEUM: [number, number] = [29.8965, 31.1826];
const PILLAR: [number, number] = [29.8961, 31.1823];

function feature(layer: string, properties: Record<string, unknown>, coordinates: [number, number]): MapGeoJSONFeature {
  return {
    type: 'Feature', layer: { id: layer }, properties, geometry: { type: 'Point', coordinates },
  } as unknown as MapGeoJSONFeature;
}

const serapeumDot = feature(LAYER_HIGHLIGHT_POINT, { locationId: 501, name: 'Serapeum of Alexandria' }, SERAPEUM);
const pillarPin = feature(LAYER_MARKERS, {
  experienceId: 13927, locationId: 777, experienceName: "Pompey's Pillar",
}, PILLAR);

/** A map that holds `present` of the layers and answers the query with `under`, top first. */
function fakeMap(present: readonly string[], under: MapGeoJSONFeature[]) {
  const queryRenderedFeatures = vi.fn((_point: unknown, { layers }: { layers: string[] }) =>
    under.filter(({ layer }) => layers.includes(layer.id) || (layer.id === LAYER_MARKERS && layers.includes(MARKER_LAYERS[0]))));
  const map: QueryableMap = {
    getLayer: (id: string) => (present.includes(id) ? { id } : undefined),
    queryRenderedFeatures,
    project: ([lng, lat]) => ({ x: lng, y: lat }),
    unproject: ({ x }) => ({ lng: x }),
  };
  return { map, queryRenderedFeatures };
}
const point = { x: 10, y: 10 } as Point;

describe('markerUnderPointer', () => {
  it('answers the dot where it is drawn over a pin, so hover and click agree on the Serapeum', () => {
    const { map } = fakeMap(POINTER_LAYERS, [serapeumDot, pillarPin]);
    const under = markerUnderPointer(map, point);
    expect(under).toEqual({
      kind: 'highlight', locationId: 501, name: 'Serapeum of Alexandria', coordinates: SERAPEUM,
    });
    expect(hoverKeyOf(under)).toBe('highlight:501');
  });

  it('answers the pin where it is alone', () => {
    const { map } = fakeMap(POINTER_LAYERS, [pillarPin]);
    expect(markerUnderPointer(map, point)).toEqual({
      kind: 'pin', experienceId: 13927, locationId: 777, name: "Pompey's Pillar", coordinates: PILLAR,
    });
    // A pin at a place's own coordinate names no point.
    const own = feature(LAYER_MARKERS, { experienceId: 7, locationId: null, experienceName: 'Victory Arch' }, PILLAR);
    expect(markerUnderPointer(fakeMap(POINTER_LAYERS, [own]).map, point)).toMatchObject({ kind: 'pin', locationId: null });
    expect(hoverKeyOf({ kind: 'pin', experienceId: 7, locationId: null, name: '', coordinates: PILLAR })).toBe('7:');
  });

  it('answers the nearest of the pins that reach the pointer, though another lies on top', () => {
    const [far, near] = [feature(LAYER_MARKERS, { experienceId: 1, name: 'Palmenhaus' }, [2, 3]), feature(LAYER_MARKERS, { experienceId: 2, name: 'Albertina' }, [8, 9])];
    expect(markerUnderPointer(fakeMap(POINTER_LAYERS, [far, near]).map, point)).toMatchObject({ experienceId: 2 });
  });

  it('answers the nearest on a map turned past 180°, where a place keeps the longitude it has', () => {
    const [taveuni, vanuaBalavu] = [feature(LAYER_MARKERS, { experienceId: 1, name: 'Taveuni' }, [-179.99, 0]), feature(LAYER_MARKERS, { experienceId: 2, name: 'Vanua Balavu' }, [-179.98, 0])];
    const { map } = fakeMap(POINTER_LAYERS, [vanuaBalavu, taveuni]);
    expect(markerUnderPointer(map, { x: 180.01, y: 0 } as Point)).toMatchObject({ experienceId: 1 });
  });

  it('answers no pin where a town\'s circle is, and the nearest of the circles', () => {
    const circle = (name: string, at: [number, number]) => feature(LAYER_TOWNS, { name, places: 20, been: 0 }, at);
    const [cologne, bonn] = [circle('Cologne', [2, 3]), circle('Bonn', [8, 9])];
    expect(markerUnderPointer(fakeMap(POINTER_LAYERS, [pillarPin]).map, point)).toMatchObject({ kind: 'pin' });
    expect(markerUnderPointer(fakeMap([...POINTER_LAYERS, LAYER_TOWNS], [pillarPin, cologne]).map, point)).toBeNull();
    expect(townUnderPointer(fakeMap([LAYER_TOWNS], [cologne, bonn]).map, point)).toMatchObject({ name: 'Bonn', places: 20, at: [8, 9] });
    expect(townUnderPointer(fakeMap(POINTER_LAYERS, [pillarPin]).map, point)).toBeNull();
  });

  it('answers the open place\'s dot before the circle it lies on, for both gestures', () => {
    const circle = feature(LAYER_TOWNS, { name: 'Cologne', places: 20, been: 0 }, [2, 3]);
    const { map } = fakeMap([...POINTER_LAYERS, LAYER_TOWNS], [serapeumDot, circle]);
    expect(townUnderPointer(map, point)).toBeNull();
    expect(markerUnderPointer(map, point)).toMatchObject({ kind: 'highlight' });
  });

  it('names only the layers the style holds, and asks nothing when it holds none', () => {
    // The highlight layer is unmounted while a region loads; naming it would
    // make the query fire an error.
    const { map, queryRenderedFeatures } = fakeMap(MARKER_LAYERS, [pillarPin]);
    markerUnderPointer(map, point);
    expect(queryRenderedFeatures).toHaveBeenCalledWith(point, { layers: [...MARKER_LAYERS] });

    const none = fakeMap([], []);
    expect(markerUnderPointer(none.map, point)).toBeNull();
    expect(none.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(hoverKeyOf(null)).toBeNull();
  });

  it('answers nothing for a pin with no object, and an empty query', () => {
    const orphan = feature(LAYER_MARKERS, { name: 'x' }, PILLAR);
    expect(markerUnderPointer(fakeMap(POINTER_LAYERS, [orphan]).map, point)).toBeNull();
    expect(markerUnderPointer(fakeMap(POINTER_LAYERS, []).map, point)).toBeNull();
  });
});

describe("a pin of the person whose places are shown, over a town's circle", () => {
  it('answers before the circle it is drawn over', () => {
    const town = feature(LAYER_TOWNS, { name: 'Edinburgh' }, [0, 0]);
    const pin = feature(LAYER_CHOSEN_REACH, { experienceId: 5, experienceName: 'Edinburgh Castle' }, [0, 0]);
    const present = [...POINTER_LAYERS, LAYER_TOWNS];
    expect(townUnderPointer(fakeMap(present, [pin, town]).map, point)).toBeNull();
    expect(townUnderPointer(fakeMap(present, [town]).map, point)).not.toBeNull();
    expect(markerUnderPointer(fakeMap(present, [pin, town]).map, point)).toMatchObject({ kind: 'pin', experienceId: 5 });
  });
});
