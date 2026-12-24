/**
 * How Map mode marks a selected place standing on its own outline (#2763):
 * Meidan Emam, Naqsh-e Jahan Square in Isfahan, is a pin below zoom 11 and its
 * outline from it. Its selection is a ring at its pin while the pin is drawn,
 * and its outline drawn stronger from there, with no ring over its name. Its
 * outline is read for the view (ADR-0241): until it arrives the square is its
 * pin at every zoom, and ringed there.
 *
 * The map is a stub; the sources' data is what is read.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../hooks/useHoverContext';
import type { Experience, GroundShape, PlaceGround } from '../api/experiences';

const drawn = vi.hoisted(() => ({ sources: {} as Record<string, GeoJSON.FeatureCollection> }));
const state = vi.hoisted(() => ({ selectedExperienceId: null as number | null, shapes: {} as Record<number, unknown> }));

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
    experiences: [MEIDAN_EMAM, SHAH_MOSQUE],
    experiencesLoading: false,
    selectedExperienceId: state.selectedExperienceId,
    toggleSelectedExperience: () => {},
    flyToExperienceId: null,
    flyToPointId: null,
    selectedPointId: null,
    clearFlyTo: () => {},
    getExperienceById: (id: number) => [MEIDAN_EMAM, SHAH_MOSQUE].find(place => place.id === id),
    placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' },
    kindNarrowings: new Map(),
    noLonger: { shown: [] },
    tail: { places: new Map() },
    tailPoints: {},
    tailGrounds: {},
  }),
}));
vi.mock('../hooks/useGroundsInView', () => ({ useGroundsInView: () => state.shapes }));
vi.mock('../hooks/useRegionLocations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useRegionLocations')>()),
  useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: { [MEIDAN_EMAM.id]: SQUARE_GROUND } }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

const MEIDAN_EMAM = {
  id: 591, name: 'Meidan Emam, Esfahan', kind_name: 'World Heritage Sites', kind_id: 1, type: 'cultural',
  has_parts: false, longitude: 51.6776, latitude: 32.6574,
} as Experience;
/** The Shah Mosque, on the square's southern edge, a point with no ground of its own. */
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

function drawWithSelected(selectedExperienceId: number | null, shapes: Record<number, GroundShape> = { [MEIDAN_EMAM.id]: SQUARE_SHAPE }) {
  state.selectedExperienceId = selectedExperienceId;
  state.shapes = shapes;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HoverProvider>
        <ExperienceMarkers regionId={5456} />
      </HoverProvider>
    </QueryClientProvider>,
  );
  return {
    highlight: drawn.sources['exp-highlight'].features.map(feature => feature.properties),
    ground: drawn.sources['exp-ground'].features.map(feature => feature.properties?.selected),
  };
}

beforeEach(() => {
  drawn.sources = {};
});

describe('a selected square standing on its outline', () => {
  it('is ringed at its pin only until its outline is drawn, and marked on its outline', () => {
    const { highlight, ground } = drawWithSelected(MEIDAN_EMAM.id);
    expect(highlight).toEqual([{ locationId: null, name: null, untilZoom: 11 }]);
    expect(ground).toEqual([true]);
  });

  it('leaves its outline plain while another place is selected, whose ring stays at every zoom', () => {
    const { highlight, ground } = drawWithSelected(SHAH_MOSQUE.id);
    expect(highlight).toEqual([{ locationId: null, name: null }]);
    expect(ground).toEqual([false]);
  });

  it('is ringed at its pin at every zoom while its outline is on the way, and draws no outline (ADR-0241)', () => {
    const { highlight, ground } = drawWithSelected(MEIDAN_EMAM.id, {});
    expect(highlight).toEqual([{ locationId: null, name: null }]);
    expect(ground).toEqual([]);
  });
});
