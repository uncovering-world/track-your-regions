/**
 * The region chip on an open card (ADR-0232 decision 4, ADR-0206 decision 6):
 * a place of several points says how many of them stand in the region, and a
 * work cast more than once says nothing of the kind, since every cast is the
 * work. *Maman* on Spain's list, cast in Bilbao, Ottawa, London and Minato,
 * against the Struve Geodetic Arc's stations.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { HoverProvider } from '../../hooks/useHoverContext';
import { PlacePage } from './PlacePage';
import { partsCode } from './partsCode';

beforeAll(() => partsCode.ask());

// The card's "See it in 2009" flies through the map's context, which these cards are rendered without.
vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
// What the page waits for before its text is another spec's.
vi.mock('../../hooks/useExperienceCardReady', () => ({ useExperienceCardReady: () => true }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));

const place = (id: number, name: string, inRegion: boolean) => ({
  id, name, external_ref: null, ordinal: id, longitude: 0.5, latitude: 40, curated_fields: [], approximate: false,
  image_url: null, wikipedia_url: null, in_region: inRegion, region_path: null,
}) as unknown as ExperienceLocation;

const casts = [place(1, 'Bilbao', true), place(2, 'Ottawa', false), place(3, 'London', false), place(4, 'Minato', false)];

function card(experience: Experience) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HoverProvider>
          <PlacePage
            experience={experience}
            locations={casts}
            locationsResolved
            isLocationVisited={id => id === 1}
            locationRefs={{ current: new Map() }}
            showCheckbox={false}
            onTogglePlace={() => {}}
            onToggleAllLocations={() => {}}
            onLocationVisitedToggle={() => {}}
            onLocationHover={() => {}}
          />
        </HoverProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const whole = (castGroup: boolean, name: string) => ({
  id: castGroup ? 9480 : 9472, name, kind_id: 3, type: 'sculpture', location_count: 4, leaf_count: 4, kinds: [],
  has_parts: true, cast_group: castGroup,
}) as unknown as Experience;

describe('how many of its parts a place has in the region', () => {
  it('says nothing of the casts in the region on a work cast more than once: Maman, never "1 of its 4 places"', () => {
    card(whole(true, 'Maman'));
    expect(screen.queryByText(/in this region$/)).toBeNull();
  });

  it('counts the places in the region on any other place of several', () => {
    card(whole(false, 'Struve Geodetic Arc'));
    expect(screen.getByText('1 of its 4 places is in this region')).toBeTruthy();
  });
});
