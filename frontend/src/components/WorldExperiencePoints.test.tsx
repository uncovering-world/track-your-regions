import { beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LAYER_WORLD_DOT_ROOM } from './experienceMarkers/DotRoom';
import { worldHeatmapLayer, worldMarkerLayer } from './experienceMarkers/worldPointLayers';
import { WorldExperiencePoints } from './WorldExperiencePoints';

const drawn = vi.hoisted(() => new Set<string>());
const answer = vi.hoisted(() => ({ detail: 'markers' }));
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: { getMap: () => ({
    hasImage: () => true, on: () => undefined, off: () => undefined, getZoom: () => 6,
    getBounds: () => ({ getWest: () => 0, getSouth: () => 40, getEast: () => 10, getNorth: () => 50 }),
  }) } }),
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  Layer: ({ id }: { id: string }) => { drawn.add(id); return null; },
}));
vi.mock('@tanstack/react-query', async (real) => ({
  ...await real<object>(), useQueryClient: () => ({}), useQuery: () => ({ data: { detail: answer.detail, truncated: false } }),
}));
vi.mock('../api/worldPoints', () => ({
  fetchWorldPoints: vi.fn(),
  worldPointsCollection: () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [2, 48] } }] }),
}));
vi.mock('./experienceMarkers/useWorldPointInteractions', () => ({ useWorldPointInteractions: () => undefined }));
vi.mock('../hooks/useVisitedExperiences', () => ({ usePinVisits: () => ({ isPinTicked: () => false }) }));
vi.mock('../hooks/useHoverContext', () => ({ useHoverActions: () => ({ setHoverPreview: () => undefined }) }));
vi.mock('../hooks/useAppAddress', () => ({ useAppAddress: () => ({ go: () => undefined }) }));
vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedWorldView: null, isCustomWorldView: false }) }));

beforeEach(() => drawn.clear());

it('keeps room among the names of towns for the dots it draws, and none while an overview is all it holds', () => {
  answer.detail = 'overview';
  const { unmount } = render(<WorldExperiencePoints kindId={null} kindNameOf={() => null} />);
  expect([worldHeatmapLayer.id, worldMarkerLayer.id, LAYER_WORLD_DOT_ROOM].map(id => drawn.has(id!))).toEqual([true, false, false]);
  unmount();
  answer.detail = 'markers';
  render(<WorldExperiencePoints kindId={null} kindNameOf={() => null} />);
  expect([worldMarkerLayer.id, LAYER_WORLD_DOT_ROOM].map(id => drawn.has(id!))).toEqual([true, true]);
});
