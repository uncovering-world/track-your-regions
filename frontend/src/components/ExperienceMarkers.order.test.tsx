/**
 * What is painted over what, pinned.
 *
 * MapLibre draws in the order layers are **added**, and react-map-gl adds them
 * in the order they are rendered — so the extent's fill and outline sit under
 * every pin only because its `<Source>` is mounted first in
 * `ExperienceMarkers`. Nothing in the type system says so, and moving a JSX
 * block is the easiest edit in the file: an outline over a pin hides the thing
 * the reader clicked, and a wash over the markers dims them.
 *
 * Pinned as render order rather than with a `beforeId` on each layer because
 * mount order is what this component already relies on for all five of its
 * sources, and `beforeId` would name one layer from another — a second place to
 * keep in step, for a rule the first one states.
 *
 * The map itself is stubbed: nothing here is about WebGL, it is about which
 * element comes first.
 */

import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HoverProvider } from '../hooks/useHoverContext';
import { SCENE_MARKER_ORDER, SCENE_OVERLAY_ORDER } from './experienceMarkers/scene';
import { GROUND_ORDER } from './experienceMarkers/groundLayers';

vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: undefined }),
  Source: ({ id, children }: { id: string; children?: ReactNode }) => (
    <div data-source={id}>{children}</div>
  ),
  Layer: ({ id }: { id: string }) => <div data-layer={id} />,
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
    placeFilter: { kindId: null, notSeen: false, onlyNew: false, name: '' },
    kindNarrowings: new Map(),
    noLonger: { shown: [] },
    tail: { places: new Map() },
    tailPoints: {},
    tailGrounds: {},
  }),
}));

vi.mock('../hooks/useRegionLocations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useRegionLocations')>()),
  useRegionLocations: () => ({ locationsByExperience: {}, groundsByExperience: {} }),
}));

import { ExperienceMarkers } from './ExperienceMarkers';

function draw() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <HoverProvider>
        <ExperienceMarkers regionId={1} />
      </HoverProvider>
    </QueryClientProvider>,
  );
  const order = (attribute: string) => [...container.querySelectorAll(`[${attribute}]`)]
    .map(element => element.getAttribute(attribute));
  return { sources: order('data-source'), layers: order('data-layer') };
}

describe('the order Map mode mounts its sources in', () => {
  it('puts the extent first, so every pin and badge paints over it', () => {
    const { sources } = draw();
    expect(sources[0]).toBe('exp-extent');
    expect(sources).toEqual(['exp-extent', 'exp-ground', 'exp-heat', 'exp-markers', 'exp-highlight', 'exp-hover']);
  });

  it('puts an area\'s outline and a line under every pin, so a place on a square\'s edge keeps its pin (#2652)', () => {
    const { layers } = draw();
    const at = (id: string) => layers.indexOf(id);
    for (const ground of GROUND_ORDER.map(l => l.id)) {
      expect(at(ground)).toBeGreaterThanOrEqual(0);
      for (const above of ['exp-markers-points', 'exp-highlight-point', 'exp-hover-ring']) {
        expect(at(ground)).toBeLessThan(at(above));
      }
    }
  });

  it('puts the layers of the extent under the markers, the highlight and the hover ring', () => {
    const { layers } = draw();
    const at = (id: string) => layers.indexOf(id);
    expect(at('exp-extent-fill')).toBeGreaterThanOrEqual(0);
    for (const above of ['exp-markers-points', 'exp-highlight-point', 'exp-hover-ring']) {
      expect(at('exp-extent-fill')).toBeLessThan(at(above));
      expect(at('exp-extent-line')).toBeLessThan(at(above));
    }
    // And the outline over its own tone and between its pale lines, or either would sit on it.
    expect(at('exp-extent-fill')).toBeLessThan(at('exp-extent-casing'));
    expect(at('exp-extent-casing')).toBeLessThan(at('exp-extent-line'));
  });
});

describe('the scene layers Map mode mounts', () => {
  it('are the pins, then the selection, then the hover — the order Discover adds them in', () => {
    // `discover/discoverMapLayers.test.ts` holds Discover to the same two
    // lists, so the maps cannot paint one over the other differently.
    const { layers } = draw();
    const scene = [...SCENE_MARKER_ORDER, ...SCENE_OVERLAY_ORDER].map(l => l.id);
    expect(layers.filter(id => id != null && scene.includes(id))).toEqual(scene);
  });
});
