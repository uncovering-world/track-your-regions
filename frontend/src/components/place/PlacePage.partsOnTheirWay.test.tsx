/** The code of the list of parts comes apart from the page (#3718): what the page does while it comes, and without it. */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { HoverProvider } from '../../hooks/useHoverContext';
import { PlacePage } from './PlacePage';

const parts = vi.hoisted(() => ({ load: () => Promise.resolve() as Promise<unknown> }));
vi.mock('../../utils/codeAhead', async (importOriginal) => {
  const { codeAhead } = await importOriginal<typeof import('../../utils/codeAhead')>();
  return { codeAhead: (load: () => Promise<object>) => codeAhead(() => parts.load().then(load)) };
});

// The card's "See it in 2009" flies through the map's context, which these cards are rendered without.
vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
// Of all the page waits for, only the row's own wait, the seventh argument, is this spec's.
vi.mock('../../hooks/useExperienceCardReady', () => ({ useExperienceCardReady: (...asked: unknown[]) => !asked[6] }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));

const place = (id: number, name: string, inRegion: boolean) => ({
  id, name, external_ref: null, ordinal: id, longitude: 0.5, latitude: 40, curated_fields: [], approximate: false,
  image_url: null, wikipedia_url: null, in_region: inRegion, region_path: null,
}) as unknown as ExperienceLocation;

const casts = [place(1, 'Bilbao', true), place(2, 'Ottawa', false), place(3, 'London', false), place(4, 'Minato', false)];

const arc = { id: 9472, name: 'Struve Geodetic Arc', kind_id: 3, type: 'cultural', location_count: 4, leaf_count: 4, kinds: [], has_parts: true } as unknown as Experience;

function card(experience: Experience = arc) {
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

describe('the page of a place whose list of parts is not here yet', () => {
  it('stands whole but for the list where the list could not be fetched', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    parts.load = () => Promise.reject(new Error('gone'));
    card();
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Struve Geodetic Arc' })).toBeInTheDocument();
    expect(screen.queryByTestId('place-on-its-way')).not.toBeInTheDocument();
    expect(screen.queryByText('Ottawa')).not.toBeInTheDocument();
  });

  it('waits for the list with its text, and draws both together', async () => {
    let arrive = () => {};
    parts.load = () => new Promise<void>(resolve => { arrive = resolve; });
    card();
    expect(screen.getByTestId('place-on-its-way')).toBeInTheDocument();
    arrive();
    expect(await screen.findByText('Bilbao')).toBeInTheDocument();
    expect(screen.queryByTestId('place-on-its-way')).not.toBeInTheDocument();
  });
});
