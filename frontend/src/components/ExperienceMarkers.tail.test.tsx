/**
 * What the map draws for an open tail's places (ADR-0172, #2122). The region's
 * batch leaves a crowded-out place out, so a tail's place of its own is one pin
 * at its own point, and a tail's place made of parts, which has no point of its
 * own, is drawn by the points of its card once the reader has opened it — the
 * answer the list's row reads too (`tailPoints`, `useTailLocations`).
 *
 * The map is a stub; the marker source's data is what is read.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../hooks/useHoverContext';
import type { DrawnGround, Experience, RegionExperienceLocation } from '../api/experiences';

const drawn = vi.hoisted(() => ({ sources: {} as Record<string, GeoJSON.FeatureCollection> }));
const state = vi.hoisted(() => ({
  tailPlaces: [] as Experience[],
  tailPoints: {} as Record<number, RegionExperienceLocation[]>,
  tailGrounds: {} as Record<number, DrawnGround>,
}));

vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: undefined }),
  Source: ({ id, data, children }: { id: string; data: GeoJSON.FeatureCollection; children?: ReactNode }) => {
    drawn.sources[id] = data;
    return <div>{children}</div>;
  },
  Layer: () => <div />,
}));
vi.mock('./experienceMarkers/useMarkerInteractions', () => ({ useMarkerInteractions: () => {} }));
vi.mock('../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({ visitedStatusOf: () => 'not_visited' }), usePinVisits: () => ({ isPinTicked: () => false }),
}));
vi.mock('../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({
    experiences: [],
    experiencesLoading: false,
    selectedExperienceId: null,
    toggleSelectedExperience: () => {},
    flyToExperienceId: null,
    flyToPointId: null,
    selectedPointId: null,
    clearFlyTo: () => {},
    getExperienceById: (id: number) => state.tailPlaces.find(place => place.id === id),
    placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' },
    kindNarrowings: new Map(),
    noLonger: { shown: [] },
    tail: { places: new Map([[5, state.tailPlaces]]) },
    tailPoints: state.tailPoints,
    tailGrounds: state.tailGrounds,
  }),
}));
vi.mock('../hooks/useRegionLocations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useRegionLocations')>()),
  useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: {} }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

/**
 * The Prehistoric Pile Dwellings around the Alps as an archaeology tail's place
 * made of parts, with two of its pile-dwelling sites (See in Austria, Riesi in
 * Switzerland), and no coordinate of its own on its row.
 */
const PILE_DWELLINGS = {
  id: 418, name: 'Prehistoric Pile Dwellings around the Alps', kind_name: 'Archaeology', kind_id: 5,
  has_parts: true, longitude: null, latitude: null,
} as Experience;

/**
 * Piazza Navona crowded out of Rome's squares, standing on its outline: its
 * opened card still lists the point a source gave, which it gave up.
 */
const NAVONA = {
  id: 41200, name: 'Piazza Navona', kind_name: 'Squares & streets', kind_id: 9, type: 'square',
  has_parts: false, longitude: 12.4731, latitude: 41.8989,
} as Experience;
const NAVONA_GROUND: DrawnGround = {
  shape: 'area', pin: [12.4731, 41.8989], extent: [12.4727, 41.8970, 12.4735, 41.9006], shape_min_zoom: 12,
  geometry: { type: 'MultiPolygon', coordinates: [[[[12.4727, 41.8970], [12.4735, 41.8970], [12.4735, 41.9006], [12.4727, 41.8970]]]] },
};

/** A place of its own crowded out of Rome's archaeology. */
const OWN_PLACE = {
  id: 13472, name: 'Temple of Saturn', kind_name: 'Archaeology', kind_id: 5,
  has_parts: false, longitude: 12.4841, latitude: 41.8924,
} as Experience;

const part = (id: number, longitude: number, latitude: number) =>
  ({ id, experience_id: PILE_DWELLINGS.id, name: null, longitude, latitude, in_region: true }) as RegionExperienceLocation;

function drawWith(
  tailPlaces: Experience[],
  tailPoints: Record<number, RegionExperienceLocation[]> = {},
  tailGrounds: Record<number, DrawnGround> = {},
) {
  state.tailPlaces = tailPlaces;
  state.tailPoints = tailPoints;
  state.tailGrounds = tailGrounds;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HoverProvider>
        <ExperienceMarkers regionId={1} />
      </HoverProvider>
    </QueryClientProvider>,
  );
  return ['exp-markers', 'exp-turning'].flatMap(source => drawn.sources[source].features).map(feature => (feature.geometry as GeoJSON.Point).coordinates);
}

beforeEach(() => {
  drawn.sources = {};
});

describe("an open tail's places on the map", () => {
  it('draws a place made of parts by the points of its opened card', () => {
    const pins = drawWith([PILE_DWELLINGS], {
      [PILE_DWELLINGS.id]: [part(35267, 13.4493, 47.8039), part(35268, 8.201, 47.317)],
    });
    expect(pins).toEqual([[13.4493, 47.8039], [8.201, 47.317]]);
  });

  it('draws nothing for it at a point of its own while its card was never opened', () => {
    expect(drawWith([PILE_DWELLINGS])).toEqual([]);
  });

  it('draws a place of its own at its own point', () => {
    expect(drawWith([OWN_PLACE])).toEqual([[12.4841, 41.8924]]);
  });

  it('draws an opened square standing on its outline as the outline, at its pin, not at the point it gave up', () => {
    const given = { id: 77001, experience_id: NAVONA.id, name: null, longitude: 12.4729, latitude: 41.8992, in_region: true };
    const pins = drawWith([NAVONA], { [NAVONA.id]: [given as RegionExperienceLocation] }, { [NAVONA.id]: NAVONA_GROUND });
    expect(pins).toEqual([NAVONA_GROUND.pin]);
    // Among the pins MapLibre lays out again as the zoom moves, before its outline is read as well (ADR-0330).
    expect(drawn.sources['exp-turning'].features).toHaveLength(1);
    expect(drawn.sources['exp-ground'].features.map(feature => feature.geometry.type)).toEqual(['MultiPolygon']);
  });
});
