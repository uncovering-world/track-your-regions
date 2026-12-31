/**
 * The page of a site opened from a list as of a past year (#3775): Works of
 * Antoni Gaudí as of 1995, three of its seven places, before the Church of
 * Colònia Güell and three more joined it in 2005.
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

const CASA_MILA = 6509;
const CHURCH = 6510;

vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
vi.mock('../../hooks/useExperienceCardReady', () => ({ useExperienceCardReady: () => true }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 1 } }) }));
// They saw Casa Milà and the church, two of today's seven.
vi.mock('../../hooks/useVisitedExperiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useVisitedExperiences')>()),
  useVisitedExperiences: () => ({
    visitedStatusOf: (id: number) => ([6504, CASA_MILA, CHURCH].includes(id) ? 'visited' : 'not_visited'),
    progressOf: () => ({ visited: 2, total: 7 }), isWholeTicked: () => false, countedFromOf: () => undefined,
  }),
}));

const part = (id: number, name: string) => ({
  id, experience_id: 6504, name, external_ref: null, longitude: 2.16, latitude: 41.39, approximate: null, in_region: true, image_url: null, image_credit: null,
}) as ExperienceLocation;
const THREE = [part(6505, 'Park Güell'), part(6508, 'Palacio Güell'), part(CASA_MILA, 'Casa Milà')];

const site = (more: object) => ({
  id: 6504, name: 'Works of Antoni Gaudí', kind_id: 1, type: 'cultural', kinds: [], has_parts: true, cast_group: false, ...more,
}) as unknown as Experience;

function page(experience: Experience, locations: ExperienceLocation[]) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HoverProvider>
          <PlacePage
            experience={experience}
            locations={locations}
            locationsResolved
            isLocationVisited={id => id === CASA_MILA || id === CHURCH}
            locationRefs={{ current: new Map() }}
            showCheckbox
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

describe('a site as of a year some of its places had not joined it', () => {
  it('counts the places it held, and marks none of today\'s all at once', () => {
    page(site({ location_count: 3, leaf_count: 3, later_parts: [6506, 6507, CHURCH, 6511], later_counted: [6506, 6507, CHURCH, 6511] }), THREE);
    expect(screen.getByText(/1 of 3/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Mark|Unmark) all in region/ })).toBeNull();
  });

  it('counts and marks all of them today', () => {
    page(site({ location_count: 4, leaf_count: 7 }), [...THREE, part(CHURCH, 'Church of Colònia Güell')]);
    expect(screen.getByText(/2 of 7/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mark all in region/ })).toBeInTheDocument();
  });
});
