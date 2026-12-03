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

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function renderDiscoverHover() {
  const wiring = {
    // No map: every ring path declines to act without one, which is exactly
    // what lets the store logic be tested on its own.
    mapRef: { current: null as maplibregl.Map | null },
    experiences: [],
    findExperience: () => undefined,
    drawnCoordsRef: { current: () => [] as [number, number][] },
    groundZoomRef: { current: () => undefined },
    selectedExpIdRef: { current: 5 as number | null },
    selectedLocsRef: { current: null },
  };
  return renderHook(() => useDiscoverHover(wiring), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <HoverProvider><GrabActions />{children}</HoverProvider>
    ),
  });
}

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

  it('rings the pin of a place whose outline is not drawn at every zoom', () => {
    const { map, hover } = mapAt();
    const { result } = mount(map, undefined);
    act(() => result.current.onCardMouseEnter(MEIDAN_EMAM.id));
    const ring = hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection;
    expect(ring.features.map(f => f.properties)).toEqual([{}]);
  });
});
