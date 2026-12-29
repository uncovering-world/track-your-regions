/**
 * A row hovered in the region's list marks its place where the map draws it
 * (#2772): Meidan Emam, Naqsh-e Jahan Square in Isfahan, is a pin below zoom
 * 11 and its outline from it. Its row's hover rings the pin only while the pin
 * is drawn, and marks the outline, so no ring stands at the square's centre at
 * zoom 16. The Shah Mosque, a point with no ground, keeps its ring at every
 * zoom.
 *
 * The map is a stub that keeps what is written to it; the hover is driven
 * through the store as the list writes it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider, useHoverActions } from '../hooks/useHoverContext';
import type { Experience, GroundShape, PlaceGround } from '../api/experiences';

const map = vi.hoisted(() => {
  const hover = { setData: vi.fn() };
  const calls = { setFeatureState: [] as unknown[][] };
  const target: Record<string, unknown> = {
    getSource: (id: string) => (id === 'exp-hover' ? hover : { setData: () => {} }),
    setFeatureState: (...args: unknown[]) => { calls.setFeatureState.push(args); },
    getCanvas: () => ({ style: {} }),
  };
  // Every other call a component makes of the map answers nothing.
  const instance = new Proxy(target, { get: (t, key: string) => t[key] ?? (() => undefined) });
  return { hover, calls, instance };
});

vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: { getMap: () => map.instance } }),
  Source: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Layer: () => <div />,
}));
vi.mock('./experienceMarkers/useMarkerInteractions', () => ({ useMarkerInteractions: () => {} }));
vi.mock('./experienceMarkers/GroundCredit', () => ({ GroundCredit: () => null }));
vi.mock('../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({ visitedStatusOf: () => 'not_visited' }), usePinVisits: () => ({ isPinTicked: () => false }),
}));
// Held from render to render as the provider holds it, so that nothing but the list changes with the list.
const held = vi.hoisted(() => ({
  experiencesLoading: false,
  selectedExperienceId: null,
  toggleSelectedExperience: () => {},
  setSelectedExperienceId: () => {},
  flyToExperienceId: null,
  flyToPointId: null,
  selectedPointId: null,
  clearFlyTo: () => {},
  getExperienceById: (id: number): unknown => [MEIDAN_EMAM, SHAH_MOSQUE].find(place => place.id === id),
  placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' },
  kindNarrowings: new Map(),
  noLonger: { shown: [] },
  tail: { places: new Map() },
  tailPoints: {},
  tailGrounds: {},
}));
vi.mock('../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ ...held, experiences: listed }),
}));
vi.mock('../hooks/useGroundsInView', () => ({ useGroundsInView: () => SHAPES }));
vi.mock('../hooks/useRegionLocations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useRegionLocations')>()),
  useRegionLocations: () => ({ locationsByExperience: PARTS, groundsByExperience: GROUNDS }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

const MEIDAN_EMAM = {
  id: 591, name: 'Meidan Emam, Esfahan', kind_name: 'World Heritage Sites', kind_id: 1, type: 'cultural',
  has_parts: false, longitude: 51.6776, latitude: 32.6574,
} as Experience;
const SHAH_MOSQUE = {
  id: 14860, name: 'Shah Mosque', kind_name: 'Places of worship', kind_id: 4, type: 'mosque',
  has_parts: false, longitude: 51.6772, latitude: 32.6548,
} as Experience;
const SQUARE_GROUND: PlaceGround = {
  shape: 'area', pin: [51.6773, 32.6575], extent: [51.6760, 32.6550, 51.6786, 32.6600], shape_min_zoom: 11,
};
const SQUARE_SHAPE: GroundShape = {
  type: 'MultiPolygon',
  coordinates: [[[[51.6760, 32.6550], [51.6786, 32.6550], [51.6786, 32.6600], [51.6760, 32.6600], [51.6760, 32.6550]]]],
};

// One object each, as the reads hold them: a render brings no new outline.
const SHAPES = { [MEIDAN_EMAM.id]: SQUARE_SHAPE };
const GROUNDS = { [MEIDAN_EMAM.id]: SQUARE_GROUND };
let listed = [MEIDAN_EMAM, SHAH_MOSQUE];

/** The square's list row unfolded: a part of it with its own name. */
const PARTS = { 591: [{ id: 700, experience_id: 591, name: 'Ali Qapu', external_ref: null, longitude: 51.6767, latitude: 32.6573, in_region: true }] };

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <HoverProvider>
        <GrabActions />
        <ExperienceMarkers regionId={5456} />
      </HoverProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(tree());
  return () => rerender(tree());
}

const lastRing = () => (map.hover.setData.mock.lastCall?.[0] as GeoJSON.FeatureCollection).features.map(f => f.properties);

beforeEach(() => {
  listed = [MEIDAN_EMAM, SHAH_MOSQUE];
  map.hover.setData.mockClear();
  map.calls.setFeatureState = [];
});

describe("a row's hover on the map (#2772)", () => {
  it('rings the square\'s pin only until its outline is drawn, and marks the outline', () => {
    mount();
    act(() => actions.setHoveredFromList(MEIDAN_EMAM.id));
    expect(lastRing()).toEqual([{ untilZoom: 11 }]);
    expect(map.calls.setFeatureState).toContainEqual([{ source: 'exp-ground', id: MEIDAN_EMAM.id }, { hovered: true }]);

    act(() => actions.setHoveredFromList(null));
    expect(map.calls.setFeatureState.at(-1)).toEqual([{ source: 'exp-ground', id: MEIDAN_EMAM.id }, { hovered: false }]);
  });

  it("heads the card of a part's row with the part, as its dot does (#3684)", () => {
    mount();
    act(() => actions.setHoveredFromList(MEIDAN_EMAM.id, 700));
    expect(actions.store.getState().hoverPreview?.words).toEqual({ title: 'Ali Qapu', under: 'Part of Meidan Emam, Esfahan', isPart: true });
  });

  it('rings a place whose row the pointer reached before its dot was drawn', () => {
    listed = [MEIDAN_EMAM];
    const draw = mount();
    act(() => actions.setHoveredFromList(SHAH_MOSQUE.id));
    expect(lastRing()).toEqual([]);
    listed = [MEIDAN_EMAM, SHAH_MOSQUE];
    draw();
    expect(lastRing()).toEqual([{}]);
  });

  it('rings the Shah Mosque at every zoom, and marks no outline', () => {
    mount();
    act(() => actions.setHoveredFromList(SHAH_MOSQUE.id));
    expect(lastRing()).toEqual([{}]);
    expect(map.calls.setFeatureState.filter(([, state]) => (state as { hovered: boolean }).hovered)).toEqual([]);
  });
});
