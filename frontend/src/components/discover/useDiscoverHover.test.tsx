/**
 * The dot→pin hand-over, which one store made breakable.
 *
 * The selected object's highlight dots overlap other objects' pins in pixels,
 * and MapLibre delivers one mouse move to the pin's `mousemove` first and the
 * dot's `mouseleave` after (`useDiscoverMap`'s registration order). Before the
 * store, the dot's leave only cleared a *location* id that lived apart from the
 * marker hover; unified, an unconditional clear wiped the pin hover the same
 * gesture had just set — and the marker handler's dedupe key kept it from ever
 * being re-set while the pointer stayed on the pin. The guard under test:
 * a dot's leave clears only a hover that still names a place, because a dot's
 * own hover always does and a pin's never does.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as maplibregl from 'maplibre-gl';
import { HoverProvider, useHoverActions } from '../../hooks/useHoverContext';
import { useDiscoverHover } from './useDiscoverHover';
import type { Experience } from '../../api/experiences';
import { SCENE_SOURCES } from '../experienceMarkers/scene';
import { SOURCE_GROUND } from '../experienceMarkers/groundLayers';
import { LAYER_CLUSTERS } from './discoverMapLayers';

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function renderDiscoverHover(experiences: Experience[] = []) {
  const wiring = {
    // No map: every ring path declines to act without one, which is exactly
    // what lets the store logic be tested on its own.
    mapRef: { current: null as maplibregl.Map | null },
    experiences,
    findExperience: () => undefined,
    drawnCoordsRef: { current: () => [] as [number, number][] },
    groundZoomRef: { current: () => undefined },
    groundPlacesRef: { current: (id: number) => [id] },
    selectedExpIdRef: { current: 5 as number | null },
    selectedLocsRef: { current: null },
  };
  return renderHook(() => useDiscoverHover(wiring), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <HoverProvider><GrabActions />{children}</HoverProvider>
    ),
  });
}

describe("useDiscoverHover's ground hover", () => {
  it("names the Berlin estate whose own outline is under the pointer, on the site's card (ADR-0242)", () => {
    const estates = { id: 552, name: 'Berlin Modernism Housing Estates', kind_id: 1, has_parts: true } as Experience;
    const { result } = renderDiscoverHover([estates]);
    act(() => {
      result.current.mapHoverCallbackRef.current(552, [13.4507, 52.4485], [
        { experienceId: 552, locationId: 38553, placeId: 38553, name: 'Großsiedlung Britz', kindName: null, color: '#7b1fa2' },
      ]);
    });
    expect(actions.store.getState()).toMatchObject({ hoveredExperienceId: 552, hoveredLocationId: 38553 });
    expect(actions.store.getState().hoverPreview).toMatchObject({
      experienceId: 552, experienceName: estates.name, locationId: 38553, locationName: 'Großsiedlung Britz',
    });
  });
});

describe("useDiscoverHover's pin hover", () => {
  it("carries the marks of the place's list row to the card (#3309)", () => {
    const secular = { since: { year: 1958, month: null, day: null, span: null, circa: false } };
    const { result } = renderDiscoverHover([{ id: 77, name: 'Old Synagogue', kind_id: 4, secular } as Experience]);
    act(() => { result.current.mapHoverCallbackRef.current(77, [19.9483, 50.0514]); });
    expect(actions.store.getState().hoverPreview).toMatchObject({ experienceId: 77, marks: { secular } });
  });
});

describe("useDiscoverHover's name of a place the open kind names (ADR-0281)", () => {
  it("is the kind's, as its card in the list reads", () => {
    const manor = {
      id: 91, name: 'Woolsthorpe Manor', kind_id: 11,
      kinds: [{ kind_id: 11, place_name: 'Birthplace of Isaac Newton (Woolsthorpe Manor)' }],
    } as unknown as Experience;
    const { result } = renderDiscoverHover([manor]);
    act(() => { result.current.mapHoverCallbackRef.current(91, [-0.6309, 52.8092]); });
    expect(actions.store.getState().hoverPreview).toMatchObject({ experienceName: 'Birthplace of Isaac Newton (Woolsthorpe Manor)' });
  });
});

describe("useDiscoverHover's highlight-dot callback", () => {
  it('names the selected object and the place on a dot hover, and clears its own hover on leave', () => {
    const { result } = renderDiscoverHover();

    act(() => { result.current.highlightHoverCallbackRef.current(42); });
    expect(actions.store.getState()).toMatchObject({
      hoveredExperienceId: 5, hoveredLocationId: 42, hoverSource: 'marker',
    });

    // Leaving the dot to empty map: the hover still names the dot's place,
    // so it is the dot's to take down.
    act(() => { result.current.highlightHoverCallbackRef.current(null); });
    expect(actions.store.getState().hoveredExperienceId).toBeNull();
  });

  it('does not wipe a pin hover the same mouse move has already set', () => {
    const { result } = renderDiscoverHover();

    // The pointer crosses from a dot onto another object's pin: the pin's
    // mousemove runs first and names its object, with no place …
    act(() => { actions.setHoveredFromMarker(10); });
    // … and the dot's leave runs after, in the same DOM move.
    act(() => { result.current.highlightHoverCallbackRef.current(null); });

    // The hover belongs to the pin now; clearing it here would also stick,
    // because the marker handler's dedupe key already holds this pin.
    expect(actions.store.getState()).toMatchObject({
      hoveredExperienceId: 10, hoverSource: 'marker',
    });
  });
});

describe("a Discover card's hover over a place standing on its outline (#2772)", () => {
  // Meidan Emam, its outline from zoom 11: a card hovered at zoom 16 marks the
  // square's outline and leaves no ring at its pin.
  const MEIDAN_EMAM = { id: 591, name: 'Meidan Emam, Esfahan', kind_id: 1, kind_name: 'World Heritage Sites' } as Experience;
  const PIN: [number, number] = [51.6773, 32.6575];

  function mapAt() {
    const hover = { setData: vi.fn() };
    const map = {
      // The hover's source, and every other the map holds, the ground's among them.
      getSource: vi.fn((id: string) => (id === SCENE_SOURCES.hover ? hover : {})),
      setFeatureState: vi.fn(),
      queryRenderedFeatures: vi.fn(() => []),
      getBounds: () => ({ getWest: () => 51.66, getSouth: () => 32.64, getEast: () => 51.69, getNorth: () => 32.67 }),
    };
    return { map, hover };
  }

  function mount(map: unknown, untilZoom: number | undefined) {
    return renderHook(() => useDiscoverHover({
      mapRef: { current: map as maplibregl.Map },
      experiences: [MEIDAN_EMAM],
      findExperience: (id: number) => (id === MEIDAN_EMAM.id ? MEIDAN_EMAM : undefined),
      drawnCoordsRef: { current: () => [PIN] },
      groundZoomRef: { current: () => untilZoom },
      groundPlacesRef: { current: (id: number) => [id] },
      selectedExpIdRef: { current: null },
      selectedLocsRef: { current: null },
    }), { wrapper: ({ children }: { children: ReactNode }) => <HoverProvider>{children}</HoverProvider> });
  }

  it('marks the outline, and rings the pin only until the outline is drawn', () => {
    const { map, hover } = mapAt();
    const { result } = mount(map, 11);
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    expect(map.setFeatureState).toHaveBeenCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: true });
    const ring = hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection;
    expect(ring.features.map(f => f.properties)).toEqual([{ untilZoom: 11 }]);

    act(() => result.current.onCardMouseLeave());
    expect(map.setFeatureState).toHaveBeenLastCalledWith({ source: SOURCE_GROUND, id: MEIDAN_EMAM.id }, { hovered: false });
  });

  it('rings the drawn pin only until the outline is drawn, so a zoom past it leaves no ring', () => {
    const { map, hover } = mapAt();
    map.queryRenderedFeatures.mockReturnValue([
      { properties: { experienceId: MEIDAN_EMAM.id }, geometry: { type: 'Point', coordinates: PIN } },
    ] as never);
    const { result } = mount(map, 11);
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    const rings = hover.setData.mock.calls
      .map(([data]) => (data as GeoJSON.FeatureCollection).features.map(f => f.properties))
      .filter(written => written.length > 0);
    expect(rings).toEqual([[{ untilZoom: 11 }]]);
  });

  it('draws a card still hovered once more when its outline arrives under it', () => {
    const { map, hover } = mapAt();
    const zoom = { current: (): number | undefined => undefined };
    const { result, rerender } = renderHook(({ grounds }: { grounds: object }) => useDiscoverHover({
      mapRef: { current: map as unknown as maplibregl.Map },
      experiences: [MEIDAN_EMAM],
      findExperience: (id: number) => (id === MEIDAN_EMAM.id ? MEIDAN_EMAM : undefined),
      drawnCoordsRef: { current: () => [PIN] },
      groundZoomRef: zoom,
      groundPlacesRef: { current: (id: number) => [id] },
      selectedExpIdRef: { current: null },
      selectedLocsRef: { current: null },
      grounds,
    }), { initialProps: { grounds: {} }, wrapper: ({ children }: { children: ReactNode }) => <HoverProvider>{children}</HoverProvider> });
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    expect((hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection).features.map(f => f.properties)).toEqual([{}]);
    // The view reads the square's outline while the card is still hovered.
    zoom.current = () => 11;
    rerender({ grounds: { [MEIDAN_EMAM.id]: 'outline' } });
    expect((hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection).features.map(f => f.properties)).toEqual([{ untilZoom: 11 }]);
  });

  it('keeps the cluster read of the first draw from painting over the redraw an arriving outline made', async () => {
    const { map, hover } = mapAt();
    // At first the square's pin is inside a bubble, whose members answer later.
    let answerLeaves: (leaves: unknown[]) => void = () => {};
    const markers = { getClusterLeaves: vi.fn(() => new Promise(resolve => { answerLeaves = resolve; })) };
    const sources: Record<string, unknown> = { [SCENE_SOURCES.hover]: hover, [SCENE_SOURCES.markers]: markers };
    map.getSource.mockImplementation((id: string) => sources[id] ?? {});
    const bubble = { properties: { cluster_id: 7, point_count: 2 }, geometry: { type: 'Point', coordinates: [51.67, 32.65] } };
    const pin = { properties: { experienceId: MEIDAN_EMAM.id }, geometry: { type: 'Point', coordinates: PIN } };
    let pins: unknown[] = [];
    map.queryRenderedFeatures.mockImplementation(((query: { layers: string[] }) =>
      (query.layers.includes(LAYER_CLUSTERS) ? [bubble] : pins)) as never);
    const zoom = { current: (): number | undefined => undefined };
    const { result, rerender } = renderHook(({ grounds }: { grounds: object }) => useDiscoverHover({
      mapRef: { current: map as unknown as maplibregl.Map },
      experiences: [MEIDAN_EMAM],
      findExperience: (id: number) => (id === MEIDAN_EMAM.id ? MEIDAN_EMAM : undefined),
      drawnCoordsRef: { current: () => [PIN] },
      groundZoomRef: zoom,
      groundPlacesRef: { current: (id: number) => [id] },
      selectedExpIdRef: { current: null },
      selectedLocsRef: { current: null },
      grounds,
    }), { initialProps: { grounds: {} }, wrapper: ({ children }: { children: ReactNode }) => <HoverProvider>{children}</HoverProvider> });
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    // The outline arrives, and the pin now stands on its own: the redraw rings it and returns.
    pins = [pin];
    zoom.current = () => 11;
    rerender({ grounds: { [MEIDAN_EMAM.id]: 'outline' } });
    const redrawn = hover.setData.mock.lastCall?.[0];
    await act(async () => { answerLeaves([{ properties: { experienceId: MEIDAN_EMAM.id } }]); });
    expect(hover.setData.mock.lastCall?.[0]).toBe(redrawn);
    expect((redrawn as GeoJSON.FeatureCollection).features.map(f => f.properties)).toEqual([{ untilZoom: 11 }]);
  });

  it('rings the pin of a place whose outline is not drawn at every zoom', () => {
    const { map, hover } = mapAt();
    const { result } = mount(map, undefined);
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    const ring = hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection;
    expect(ring.features.map(f => f.properties)).toEqual([{}]);
  });
});

describe("a Discover panel row's hover over a part standing on its outline (ADR-0242)", () => {
  // Britz, one of the Berlin estates, its outline from zoom 14: its row in the
  // open card's place list marks the outline and rings its pin until then.
  const BRITZ = { id: 38553, lng: 13.45, lat: 52.45, name: 'Großsiedlung Britz (Hufeisensiedlung)' };
  const ground = {
    shape: 'area' as const, pin: [13.4507, 52.4485] as [number, number], extent: [13.4466, 52.4459, 13.4544, 52.4513] as [number, number, number, number],
    shape_min_zoom: 14, geometry: { type: 'MultiPolygon' as const, coordinates: [] },
  };

  it('marks the part\'s outline, and rings its pin only until the outline is drawn', () => {
    const hover = { setData: vi.fn() };
    const map = { getSource: vi.fn((id: string) => (id === SCENE_SOURCES.hover ? hover : {})), setFeatureState: vi.fn() };
    renderHook(() => useDiscoverHover({
      mapRef: { current: map as unknown as maplibregl.Map },
      experiences: [],
      findExperience: () => undefined,
      drawnCoordsRef: { current: () => [] },
      groundZoomRef: { current: () => undefined },
      groundPlacesRef: { current: (id: number) => [id] },
      selectedExpIdRef: { current: 552 },
      selectedLocsRef: { current: [BRITZ] },
      partGroundRef: { current: (id: number | undefined) => (id === BRITZ.id ? ground : undefined) },
    }), { wrapper: ({ children }: { children: ReactNode }) => <HoverProvider><GrabActions />{children}</HoverProvider> });
    act(() => actions.setHoveredFromList(552, BRITZ.id));
    expect(map.setFeatureState).toHaveBeenCalledWith({ source: SOURCE_GROUND, id: BRITZ.id }, { hovered: true });
    const ring = hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection;
    expect(ring.features.map(f => f.properties)).toEqual([{ untilZoom: 14 }]);
  });
});
