/**
 * Whose places the shading of a cut region counts. Europe's list ends early, so the places it leaves
 * out are counted from their points alone, and only while nothing narrows what the map shows.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../hooks/useHoverContext';

const { heat, map } = vi.hoisted(() => ({ heat: { places: -1 }, map: { listsWorks: false } }));
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: undefined }),
  Source: ({ id, data }: { id: string; data?: GeoJSON.FeatureCollection }) => {
    if (id === 'exp-heat') heat.places = data!.features.length;
    return null;
  },
  Layer: () => null,
}));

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
    getExperienceById: () => undefined,
    regionCut: true,
    listsWorks: map.listsWorks,
    placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' },
    kindNarrowings: new Map(),
    noLonger: { shown: [] },
    tail: { places: new Map() },
    tailPoints: {},
    tailGrounds: {},
  }),
}));

const { LOCATIONS, NOTHING } = vi.hoisted(() => ({
  LOCATIONS: { 7: [{ id: 7, longitude: 16.4, latitude: 48.2, in_region: true }] }, NOTHING: {},
}));
vi.mock('../hooks/useRegionLocations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useRegionLocations')>()),
  useRegionLocations: () => ({ locationsByExperience: LOCATIONS, groundsByExperience: NOTHING }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

function placesInTheHeat(listsWorks: boolean): number {
  map.listsWorks = listsWorks;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  render(<QueryClientProvider client={client}><HoverProvider><ExperienceMarkers regionId={1} /></HoverProvider></QueryClientProvider>);
  return heat.places;
}

describe('the shading of a region whose list ends early', () => {
  it('counts the places the list leaves out', () => expect(placesInTheHeat(false)).toBe(1));
  it('counts none of them while the works are listed, whose places alone are drawn', () => expect(placesInTheHeat(true)).toBe(0));
});
