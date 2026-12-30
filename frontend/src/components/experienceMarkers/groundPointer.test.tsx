import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { MapRef } from 'react-map-gl/maplibre';
import type * as maplibregl from 'maplibre-gl';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import { LAYER_GROUND_FILL, LAYER_GROUND_LINE, SOURCE_GROUND } from './groundLayers';
import { groundsUnderPointer, markHoveredGround, wireGroundHover } from './groundPointer';
import { GroundChooser, GroundPlacesList } from './GroundChooser';
import { LAYER_TOWNS } from './markerUnderPointer';
import { LAYER_HIGHLIGHT_POINT, MARKER_LAYERS, EMPTY_FC } from './scene';
import { useMarkerInteractions } from './useMarkerInteractions';

/**
 * A place's outline or line answers the pointer as its pin does (#2776), on
 * real places: Meidan Emam in Esfahan, a square drawn as its outline at zoom
 * 16; Red Square, inside the Kremlin and Red Square's World Heritage outline,
 * where a pointer is over both; the Shah Mosque, whose pin stands on the
 * square's edge and answers for itself.
 */

const MEIDAN_EMAM = { id: 591, name: 'Meidan Emam, Esfahan', color: '#7b1fa2', kindName: 'World Heritage Sites', size: 7e-6 };
const RED_SQUARE = { id: 41063, name: 'Red Square (Moscow)', color: '#00897b', kindName: 'Squares & streets', size: 3e-6 };
const KREMLIN = { id: 733, name: 'Kremlin and Red Square, Moscow', color: '#7b1fa2', kindName: 'World Heritage Sites', size: 4e-5 };

type Ground = typeof MEIDAN_EMAM & { locationId?: number };
/** A ground's feature, keyed by its place: the object's own, or one of its places' (ADR-0242). */
const groundFeature = (g: Ground, layer = LAYER_GROUND_FILL) => ({
  layer: { id: layer },
  properties: {
    placeId: g.locationId ?? g.id, experienceId: g.id, ...(g.locationId != null ? { locationId: g.locationId } : {}),
    name: g.name, color: g.color, kindName: g.kindName, size: g.size,
  },
  geometry: { type: 'Polygon', coordinates: [] },
} as unknown as maplibregl.MapGeoJSONFeature);
/** A dot of the selected object's places, drawn over the grounds. */
const dotFeature = (coordinates: [number, number]) => ({
  layer: { id: LAYER_HIGHLIGHT_POINT },
  properties: { locationId: 12, name: 'Sheikh Lotfollah Mosque' },
  geometry: { type: 'Point', coordinates },
} as unknown as maplibregl.MapGeoJSONFeature);
const pinFeature = (experienceId: number, coordinates: [number, number]) => ({
  layer: { id: MARKER_LAYERS[0] },
  properties: { experienceId, locationId: null, experienceName: 'Shah Mosque' },
  geometry: { type: 'Point', coordinates },
} as unknown as maplibregl.MapGeoJSONFeature);

type Handler = (e: unknown) => void;

/** A map that answers a query by the layers it is asked about, as MapLibre does. */
function fakeMap() {
  let pins: maplibregl.MapGeoJSONFeature[] = [];
  let grounds: maplibregl.MapGeoJSONFeature[] = [];
  let nearby: maplibregl.MapGeoJSONFeature[] = [];
  const handlers = new Map<string, Set<Handler>>();
  const canvas = { style: {} as CSSStyleDeclaration, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const map = {
    on: vi.fn((event: string, a: string | Handler, b?: Handler) => {
      const k = typeof a === 'string' ? `${event}:${a}` : event;
      const fn = (typeof a === 'string' ? b : a) as Handler;
      if (!handlers.has(k)) handlers.set(k, new Set());
      handlers.get(k)!.add(fn);
    }),
    off: vi.fn((event: string, a: string | Handler, b?: Handler) => {
      const k = typeof a === 'string' ? `${event}:${a}` : event;
      handlers.get(k)?.delete((typeof a === 'string' ? b : a) as Handler);
    }),
    getLayer: vi.fn((id: string) => (id === LAYER_TOWNS && !pins.some(pin => pin.layer.id === id) ? undefined : { id })),
    queryRenderedFeatures: vi.fn((at: unknown, { layers }: { layers: string[] }) => [
      ...pins.filter(f => layers.includes(f.layer.id)),
      ...[...grounds, ...(Array.isArray(at) ? nearby : [])].filter(f => layers.includes(f.layer.id)),
    ]),
    getCanvas: () => canvas,
    getSource: vi.fn((id: string) => (id === SOURCE_GROUND ? {} : undefined)),
    setFeatureState: vi.fn(),
  };
  const at = (x: number, lngLat: [number, number], type = 'mousemove') => ({
    point: { x, y: 10 }, lngLat: { lng: lngLat[0], lat: lngLat[1] }, originalEvent: { type, clientX: x, clientY: 10 },
  });
  const emit = (event: string, payload: unknown) => {
    for (const fn of [...(handlers.get(event) ?? [])]) fn(payload);
  };
  return {
    map,
    canvas,
    /** `nearby` is what a box round the pointer meets and the pointer does not. */
    under: (next: { pins?: maplibregl.MapGeoJSONFeature[]; grounds?: maplibregl.MapGeoJSONFeature[]; nearby?: maplibregl.MapGeoJSONFeature[] }) => {
      pins = next.pins ?? [];
      grounds = next.grounds ?? [];
      nearby = next.nearby ?? [];
    },
    move: (x: number, lngLat: [number, number]) => emit('mousemove', at(x, lngLat)),
    /** A move onto a layer: its own handlers, registered with the pins before the grounds', run first. */
    moveOnto: (layer: string, x: number, lngLat: [number, number]) => {
      emit(`mousemove:${layer}`, at(x, lngLat));
      emit('mousemove', at(x, lngLat));
    },
    click: (x: number, lngLat: [number, number]) => emit('click', at(x, lngLat, 'click')),
    out: () => emit('mouseout', {}),
  };
}

const ON_THE_SQUARE: [number, number] = [51.6777, 32.6571];
const IN_RED_SQUARE: [number, number] = [37.6208, 55.7539];

const HERE = { x: 1, y: 1 } as maplibregl.Point;

describe('the places under the pointer', () => {
  it('names every ground there once, smallest first: Red Square before the Kremlin it lies in', () => {
    const { map, under } = fakeMap();
    // The Kremlin's outline is cut by a tile edge under the pointer, and comes back twice.
    under({ grounds: [groundFeature(KREMLIN), groundFeature(RED_SQUARE), groundFeature(KREMLIN)] });
    expect(groundsUnderPointer(map as unknown as maplibregl.Map, HERE)).toEqual([
      {
        placeId: RED_SQUARE.id, experienceId: RED_SQUARE.id, locationId: null,
        name: RED_SQUARE.name, kindName: RED_SQUARE.kindName, color: RED_SQUARE.color,
      },
      {
        placeId: KREMLIN.id, experienceId: KREMLIN.id, locationId: null,
        name: KREMLIN.name, kindName: KREMLIN.kindName, color: KREMLIN.color,
      },
    ]);
  });

  it('counts a line once, though its selected stroke is drawn over its plain one', () => {
    const { map, under } = fakeMap();
    const bridge = { ...MEIDAN_EMAM, id: 1235, name: 'The Forth Bridge', size: 0 };
    under({ grounds: [groundFeature(bridge, LAYER_GROUND_LINE), groundFeature(bridge, 'exp-ground-selected-line')] });
    expect(groundsUnderPointer(map as unknown as maplibregl.Map, HERE).map(p => p.experienceId)).toEqual([1235]);
  });

  it('names none under a town\'s circle, so that a press there only goes to the town', () => {
    const { map, under } = fakeMap();
    const circle = { ...pinFeature(0, [12.33, 45.44]), layer: { id: LAYER_TOWNS }, properties: { name: 'Venice', places: 60, been: 0 } } as unknown as maplibregl.MapGeoJSONFeature;
    under({ pins: [circle], grounds: [groundFeature(KREMLIN)] });
    expect(groundsUnderPointer(map as unknown as maplibregl.Map, HERE)).toEqual([]);
  });
});

describe('a ground just beside the pointer (ADR-0330)', () => {
  it('answers, so that a shape 14 pixels long is a target of 24, as a dot is', () => {
    const { map, under } = fakeMap();
    under({ nearby: [groundFeature(RED_SQUARE)] });
    expect(groundsUnderPointer(map as unknown as maplibregl.Map, { x: 100, y: 60 } as maplibregl.Point).map(p => p.experienceId)).toEqual([RED_SQUARE.id]);
    expect(map.queryRenderedFeatures.mock.lastCall?.[0]).toEqual([[95, 55], [105, 65]]);
  });

  it('gives way to the ground the pointer is on, to a pin and to a town\'s circle', () => {
    const { map, under } = fakeMap();
    const answered = () => groundsUnderPointer(map as unknown as maplibregl.Map, HERE).map(p => p.experienceId);
    under({ grounds: [groundFeature(KREMLIN)], nearby: [groundFeature(RED_SQUARE)] });
    expect(answered()).toEqual([KREMLIN.id]);
    under({ pins: [pinFeature(14860, [51.6772, 32.6548])], nearby: [groundFeature(MEIDAN_EMAM)] });
    expect(answered()).toEqual([]);
    const circle = { ...pinFeature(0, [12.33, 45.44]), layer: { id: LAYER_TOWNS }, properties: { name: 'Venice', places: 60, been: 0 } } as unknown as maplibregl.MapGeoJSONFeature;
    under({ pins: [circle], nearby: [groundFeature(KREMLIN)] });
    expect(answered()).toEqual([]);
  });
});

describe('the mark on a hovered ground', () => {
  it('marks the places it is given and takes back the ones it marked before', () => {
    const { map } = fakeMap();
    markHoveredGround(map as unknown as maplibregl.Map, [RED_SQUARE.id, KREMLIN.id]);
    markHoveredGround(map as unknown as maplibregl.Map, [MEIDAN_EMAM.id]);
    expect(map.setFeatureState.mock.calls).toEqual([
      [{ source: SOURCE_GROUND, id: RED_SQUARE.id }, { hovered: true }],
      [{ source: SOURCE_GROUND, id: KREMLIN.id }, { hovered: true }],
      [{ source: SOURCE_GROUND, id: RED_SQUARE.id }, { hovered: false }],
      [{ source: SOURCE_GROUND, id: KREMLIN.id }, { hovered: false }],
      [{ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: true }],
    ]);
  });

  it('writes nothing while the map holds no ground source', () => {
    const { map } = fakeMap();
    map.getSource.mockReturnValue(undefined);
    markHoveredGround(map as unknown as maplibregl.Map, [MEIDAN_EMAM.id]);
    expect(map.setFeatureState).not.toHaveBeenCalled();
  });
});

describe('the hover of a ground', () => {
  it('is over the square at the pointer, and off when the pointer leaves it, onto a pin, or off the map', () => {
    const fake = fakeMap();
    const over = vi.fn();
    const off = vi.fn();
    wireGroundHover(fake.map as unknown as maplibregl.Map, { over, off });

    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    expect(over).toHaveBeenLastCalledWith([expect.objectContaining({ experienceId: MEIDAN_EMAM.id })], ON_THE_SQUARE);
    expect(fake.canvas.style.cursor).toBe('pointer');

    fake.under({});
    fake.move(6, [51.68, 32.66]);
    expect(off).toHaveBeenCalledTimes(1);
    expect(fake.canvas.style.cursor).toBe('');

    // The Shah Mosque's pin on the square's edge answers for itself.
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    fake.under({ pins: [pinFeature(14860, [51.6772, 32.6548])], grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(7, [51.6772, 32.6548]);
    expect(off).toHaveBeenCalledTimes(2);

    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    fake.out();
    expect(off).toHaveBeenCalledTimes(3);
  });

  it('is not there for the move a browser makes up after a tap', () => {
    const fake = fakeMap();
    const over = vi.fn();
    const off = vi.fn();
    wireGroundHover(fake.map as unknown as maplibregl.Map, { over, off });
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
    fake.move(5, ON_THE_SQUARE);
    expect(over).not.toHaveBeenCalled();
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    fake.move(5, ON_THE_SQUARE);
    expect(over).toHaveBeenCalledTimes(1);
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
    fake.move(5, ON_THE_SQUARE);
    expect(off).toHaveBeenCalledTimes(1);
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  });
});

const meidanEmam = {
  id: MEIDAN_EMAM.id, name: MEIDAN_EMAM.name, subtitle: 'square in Isfahan, Iran', kind_id: 1,
  kind_name: 'World Heritage Sites', treasure_count: 0, finds_count: 0,
  image_url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Naqsh-e_Jahan.jpg', image_credit: null,
} as unknown as Experience;
const redSquare = { ...meidanEmam, id: RED_SQUARE.id, name: RED_SQUARE.name, subtitle: null, kind_id: 9, kind_name: 'Squares & streets' } as Experience;
const kremlin = { ...meidanEmam, id: KREMLIN.id, name: KREMLIN.name, subtitle: null } as Experience;
const BY_ID = new Map<number, Experience>([[meidanEmam.id, meidanEmam], [redSquare.id, redSquare], [kremlin.id, kremlin]]);
// A grounded place's one pin, at the point the database put on its outline.
const PIN: [number, number] = [51.6773, 32.6575];
/**
 * The Berlin Modernism Housing Estates: a serial object holding no outline of
 * its own, each estate a pin of the object and, from its zoom, its own outline
 * (ADR-0242): Gartenstadt Falkenberg's.
 */
const BERLIN_ESTATES = { id: 2001, name: 'Berlin Modernism Housing Estates', color: '#7b1fa2', kindName: 'World Heritage Sites', size: 2e-5 };
const FALKENBERG = { ...BERLIN_ESTATES, name: 'Gartenstadt Falkenberg', size: 5e-7, locationId: 71 };
const berlinEstates = {
  ...meidanEmam, id: BERLIN_ESTATES.id, name: BERLIN_ESTATES.name, subtitle: null, has_parts: true,
  image_url: 'https://upload.wikimedia.org/wikipedia/commons/b/b1/Hufeisensiedlung.jpg',
} as unknown as Experience;
BY_ID.set(berlinEstates.id, berlinEstates);
const FALKENBERG_PICTURE = 'https://upload.wikimedia.org/wikipedia/commons/f/f1/Gartenstadt_Falkenberg.jpg';
const markers: MarkerData[] = [
  // The estates' pins come first, so a card taken from the first pin of the object would be Falkenberg's.
  {
    id: '2001-71', experienceId: berlinEstates.id, experienceIds: [berlinEstates.id], locationId: 71, experience: berlinEstates,
    longitude: 13.5583, latitude: 52.4136, locationName: 'Gartenstadt Falkenberg',
    words: { title: 'Gartenstadt Falkenberg', under: `Part of ${berlinEstates.name}`, isPart: true },
    location: { id: 71, name: 'Gartenstadt Falkenberg', image_url: FALKENBERG_PICTURE } as unknown as ExperienceLocation,
    ground: { shape: 'area', pin: [13.5583, 52.4136], extent: [13.5560, 52.4120, 13.5610, 52.4150], shape_min_zoom: 14 },
  },
  {
    id: '591-null', experienceId: meidanEmam.id, experienceIds: [meidanEmam.id], locationId: null, experience: meidanEmam,
    longitude: PIN[0], latitude: PIN[1], locationName: null, words: { title: meidanEmam.name, under: null, isPart: false },
    ground: { shape: 'area', pin: PIN, extent: [51.6760, 32.6550, 51.6786, 32.6600], shape_min_zoom: 11 },
  },
];

describe("the map's hover of a ground (#2776)", () => {
  const setHoverPreview = vi.fn();
  const setHoveredFromMarker = vi.fn();
  const setHoverData = vi.fn();
  beforeEach(() => vi.clearAllMocks());

  function mount() {
    const fake = fakeMap();
    const mapRef = { getMap: () => fake.map } as unknown as MapRef;
    renderHook(() => useMarkerInteractions({
      mapRef,
      markersRef: { current: markers },
      selectedExperienceId: null,
      getExperienceById: (id: number) => BY_ID.get(id),
      getLocation: () => undefined,
      openPart: () => false,
      toggleSelectedExperience: vi.fn(),
      setHoveredFromMarker,
      setHoverPreview,
      setHoverData,
    }));
    return fake;
  }

  it("shows the pin's card for Meidan Emam at the pointer, marks the square, and rings nothing", () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    expect(setHoveredFromMarker).toHaveBeenLastCalledWith(MEIDAN_EMAM.id, null);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({
      experienceId: MEIDAN_EMAM.id,
      experienceName: 'Meidan Emam, Esfahan',
      subtitle: 'square in Isfahan, Iran',
      kindName: 'World Heritage Sites',
      imageUrl: meidanEmam.image_url,
      longitude: ON_THE_SQUARE[0],
      latitude: ON_THE_SQUARE[1],
    }));
    expect(setHoverPreview.mock.lastCall?.[0]).not.toHaveProperty('placesHere');
    expect(setHoverData).toHaveBeenLastCalledWith(EMPTY_FC);
    expect(fake.map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: true });
  });

  it('takes the card and the mark down when the pointer leaves the square', () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    fake.under({});
    fake.move(6, [51.69, 32.67]);
    expect(setHoverPreview).toHaveBeenLastCalledWith(null);
    expect(setHoveredFromMarker).toHaveBeenLastCalledWith(null, null);
    expect(fake.map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: false });
  });

  it('lists Red Square and the Kremlin and Red Square where the pointer is over both, the square first', () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(KREMLIN), groundFeature(RED_SQUARE)] });
    fake.move(5, IN_RED_SQUARE);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({
      experienceId: RED_SQUARE.id,
      placesHere: [
        expect.objectContaining({ experienceId: RED_SQUARE.id, name: RED_SQUARE.name }),
        expect.objectContaining({ experienceId: KREMLIN.id, name: KREMLIN.name }),
      ],
    }));
  });

  it("names the whole over an outline of its own, never one of its parts that stands on its own", () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(BERLIN_ESTATES)] });
    fake.move(5, [13.4, 52.5]);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({
      experienceId: BERLIN_ESTATES.id, experienceName: BERLIN_ESTATES.name, locationId: null, locationName: null,
    }));
  });

  it("shows an estate's own card over its outline, and marks that estate alone (ADR-0242)", () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(FALKENBERG)] });
    fake.move(5, [13.558, 52.4135]);
    expect(setHoveredFromMarker).toHaveBeenLastCalledWith(BERLIN_ESTATES.id, 71);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({
      experienceId: BERLIN_ESTATES.id,
      locationId: 71,
      locationName: 'Gartenstadt Falkenberg',
      imageUrl: FALKENBERG_PICTURE,
    }));
    expect(fake.map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: 71 }, { hovered: true });
  });

  it("takes the square's mark back when a dot over it takes the hover", () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    const DOT: [number, number] = [51.6790, 32.6573];
    fake.under({ pins: [dotFeature(DOT)], grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.moveOnto(LAYER_HIGHLIGHT_POINT, 8, DOT);
    expect(fake.map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: false });
  });

  it("leaves a pin over the square to answer for itself, the square's mark taken back", () => {
    const fake = mount();
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    fake.move(5, ON_THE_SQUARE);
    fake.under({ pins: [pinFeature(MEIDAN_EMAM.id, PIN)], grounds: [groundFeature(MEIDAN_EMAM)] });
    // The pin's own handlers are registered per layer, and are not what this asks.
    fake.move(7, PIN);
    expect(fake.map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: false });
  });
});

describe('a click where outlines overlap (#2776)', () => {
  it('selects the one place under the pointer, as its pin does', () => {
    const fake = fakeMap();
    const open = vi.fn();
    render(<GroundChooser map={fake.map as unknown as maplibregl.Map} open={open} choose={vi.fn()} />);
    fake.under({ grounds: [groundFeature(MEIDAN_EMAM)] });
    act(() => fake.click(5, ON_THE_SQUARE));
    expect(open).toHaveBeenCalledWith(MEIDAN_EMAM.id, null);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('asks which of Red Square and the Kremlin, and selects the one picked', () => {
    const fake = fakeMap();
    const open = vi.fn();
    const choose = vi.fn();
    render(<GroundChooser map={fake.map as unknown as maplibregl.Map} open={open} choose={choose} />);
    fake.under({ grounds: [groundFeature(KREMLIN), groundFeature(RED_SQUARE)] });
    act(() => fake.click(5, IN_RED_SQUARE));
    const menu = screen.getByRole('menu', { name: 'Places here' });
    const items = screen.getAllByRole('menuitem');
    expect(menu).toBeTruthy();
    expect(items.map(item => item.textContent)).toEqual([
      'Red Square (Moscow)Squares & streets', 'Kremlin and Red Square, MoscowWorld Heritage Sites',
    ]);
    // The first is where the keyboard lands.
    expect(document.activeElement).toBe(items[0]);
    fireEvent.click(items[1]);
    expect(choose).toHaveBeenCalledWith(KREMLIN.id, null);
    expect(open).not.toHaveBeenCalled();
  });

  it('closes on Escape and selects nothing', async () => {
    const fake = fakeMap();
    const choose = vi.fn();
    render(<GroundChooser map={fake.map as unknown as maplibregl.Map} open={vi.fn()} choose={choose} />);
    fake.under({ grounds: [groundFeature(KREMLIN), groundFeature(RED_SQUARE)] });
    act(() => fake.click(5, IN_RED_SQUARE));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull());
    expect(choose).not.toHaveBeenCalled();
  });

  it("opens an estate's own card from its outline, as its pin does (ADR-0242)", () => {
    const fake = fakeMap();
    const open = vi.fn();
    render(<GroundChooser map={fake.map as unknown as maplibregl.Map} open={open} choose={vi.fn()} />);
    fake.under({ grounds: [groundFeature(FALKENBERG)] });
    act(() => fake.click(7, [13.558, 52.4135]));
    expect(open).toHaveBeenCalledWith(BERLIN_ESTATES.id, 71);
  });

  it('leaves a pin over the outline to answer its own click', () => {
    const fake = fakeMap();
    const open = vi.fn();
    render(<GroundChooser map={fake.map as unknown as maplibregl.Map} open={open} choose={vi.fn()} />);
    fake.under({ pins: [pinFeature(14860, [51.6772, 32.6548])], grounds: [groundFeature(MEIDAN_EMAM)] });
    act(() => fake.click(7, [51.6772, 32.6548]));
    expect(open).not.toHaveBeenCalled();
  });
});

describe('the hover card over several outlines', () => {
  const place = (i: number) => ({ experienceId: i, name: `Place ${i}`, kindName: 'Squares & streets', color: '#00897b' });

  it('lists every place, says what a click does, and counts what it leaves out past five', () => {
    render(<GroundPlacesList places={[1, 2, 3, 4, 5, 6, 7].map(place)} />);
    expect(screen.getAllByText(/^Place \d$/).map(el => el.textContent)).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4', 'Place 5']);
    expect(screen.getByText('and 2 more')).toBeTruthy();
    expect(screen.getByText('Click to choose one')).toBeTruthy();
  });

  it('says nothing of more where every place is listed', () => {
    render(<GroundPlacesList places={[1, 2].map(place)} />);
    expect(screen.queryByText(/more$/)).toBeNull();
  });
});
