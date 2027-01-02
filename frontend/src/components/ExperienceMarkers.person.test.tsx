/**
 * One person's places on the map (#3462): their pins are in a source of their own, and the map flies to
 * all of them once a press, when every one is at hand and the map is at rest.
 */

import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../hooks/useHoverContext';
import type { Experience } from '../api/experiences';

const screenOf = vi.hoisted(() => ({
  selected: null as number | null, settled: true, shown: null as object | null, moving: false, waiting: null as (() => void) | null, framed: [] as unknown[], data: {} as Record<string, GeoJSON.FeatureCollection>,
}));
const map = vi.hoisted(() => ({
  hasImage: () => true, getZoom: () => 5, project: () => ({ x: 0, y: 0 }), getPadding: () => ({ bottom: 0 }), getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
  cameraForBounds: (bounds: unknown) => { screenOf.framed.push(bounds); return { center: [0, 0], zoom: 6 }; },
  getCenter: () => ({ lng: 0, lat: 0 }), flyTo: () => {}, easeTo: () => {}, stop: () => {}, isMoving: () => screenOf.moving,
  once: (_: string, go: () => void) => { screenOf.waiting = go; }, getSource: () => undefined, getLayer: () => undefined, on: () => {}, off: () => {}, addControl: () => {}, removeControl: () => {},
}));
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: { getMap: () => map } }),
  Source: ({ id, data, children }: { id: string; data: GeoJSON.FeatureCollection; children?: ReactNode }) => { screenOf.data[id] = data; return <div>{children}</div>; },
  Layer: () => null,
}));
vi.mock('./experienceMarkers/useMarkerInteractions', () => ({ useMarkerInteractions: () => {} }));
vi.mock('./experienceMarkers/useExtentLayer', () => ({ useExtentLayer: () => ({ extentDataRef: { current: null } }) }));
vi.mock('../hooks/useVisitedExperiences', () => ({ useVisitedExperiences: () => ({ visitedStatusOf: () => 'not_visited' }), usePinVisits: () => ({ isPinTicked: (id: number) => id === 2 }) }));
vi.mock('../hooks/useGroundsInView', () => ({ useGroundsInView: () => ({}) }));
vi.mock('../hooks/useRegionLocations', async importOriginal => ({
  ...(await importOriginal<object>()), useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: {}, locationsSettled: screenOf.settled }),
}));
vi.mock('../hooks/useShownPerson', () => ({ useShownPerson: () => ({ shown: screenOf.shown }) }));

/** Two of Lenin's in Europe, at its two ends, and a house of somebody else's. */
const PLACES = [[1, 'Paris', 2.33, 48.83], [2, 'Ufa', 55.97, 54.73], [3, 'Vienna', 16.37, 48.21]].map(([id, name, longitude, latitude]) => (
  { id, name, kind_name: 'Museums', kind_id: 2, longitude, latitude } as unknown as Experience));
vi.mock('../hooks/useExperienceContext', async importOriginal => ({
  ...(await importOriginal<object>()),
  useExperienceContext: () => ({
    experiences: PLACES, experiencesLoading: false, selectedExperienceId: screenOf.selected, toggleSelectedExperience: () => {}, flyToExperienceId: null, flyToPointId: null, selectedPointId: null, clearFlyTo: () => {},
    getExperienceById: (id: number) => PLACES.find(place => place.id === id), placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' }, kindNarrowings: new Map(), noLonger: { shown: [] }, tail: { places: new Map() }, tailPoints: {}, tailGrounds: {},
  }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

const lenin = (press: object, isWhole = true) => ({ qid: 'Q1394', name: 'Vladimir Lenin', placeIds: new Set([1, 2]), press, isWhole });
function open() {
  const client = new QueryClient();
  const page = () => <QueryClientProvider client={client}><HoverProvider><ExperienceMarkers regionId={1} isMapLoaded /></HoverProvider></QueryClientProvider>;
  const { rerender } = render(page());
  return { becomes: async (over: Partial<typeof screenOf>) => { Object.assign(screenOf, over); rerender(page()); await tick(); } };
}
const tick = () => new Promise(resolve => { setTimeout(resolve, 5); });
const idsIn = (source: string) => screenOf.data[source].features.map(({ properties }) => properties?.experienceId as number).sort();
beforeEach(() => { Object.assign(screenOf, { selected: null, settled: true, shown: null, moving: false, waiting: null, framed: [], data: {} }); });

describe("one person's places on the map", () => {
  it('are taken out of the other pins into a source of their own, a visited one still visited', async () => {
    const { becomes } = open();
    expect([idsIn('exp-markers'), idsIn('exp-chosen')]).toEqual([[1, 2, 3], []]);
    const ufa = screenOf.data['exp-markers'].features.find(({ properties }) => properties?.experienceId === 2);
    await becomes({ shown: lenin({}) });
    expect([idsIn('exp-markers'), idsIn('exp-chosen')]).toEqual([[3], [1, 2]]);
    expect(screenOf.data['exp-chosen'].features.find(({ properties }) => properties?.experienceId === 2)!.properties?.color).toBe(ufa?.properties?.color);
    expect(ufa?.properties?.color).not.toBe(screenOf.data['exp-markers'].features[0].properties?.color);
    await becomes({ selected: 1 });
    expect(idsIn('exp-chosen')).toEqual([2]);
  });

  it('are flown to once a press, all of them, and the end moves nothing', async () => {
    const { becomes } = open();
    const press = {};
    await becomes({ shown: lenin(press) });
    expect(screenOf.framed).toEqual([[[2.33, 48.83], [55.97, 54.73]]]);
    await becomes({ shown: lenin(press), selected: 1 });
    await becomes({ shown: null, selected: null });
    expect(screenOf.framed).toHaveLength(1);
    await becomes({ shown: lenin({}) });
    expect(screenOf.framed).toHaveLength(2);
  });

  it('wait for the last of them, for the points and for a move under way', async () => {
    const { becomes } = open();
    const press = {};
    await becomes({ shown: lenin(press, false) });
    await becomes({ shown: lenin(press), settled: false });
    expect(screenOf.framed).toEqual([]);
    await becomes({ settled: true, moving: true });
    expect(screenOf.framed).toEqual([]);
    screenOf.waiting?.();
    expect(screenOf.framed).toHaveLength(1);
  });
});
