/**
 * A famous person's marker in Map mode's list (ADR-0277): its row says that the
 * person is known worldwide, and once its card opens the card says it in the
 * row's place, with what happened there and what the marker says. The plaque at
 * Fordhook in London (node/12853567920), near where Ada Lovelace lived.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { HoverProvider } from '../../hooks/useHoverContext';
import { ExperienceListItem } from './ExperienceListItem';

// The card's year link flies through Map mode's context, which this row is rendered without.
vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));

const ID = 90;
const BADGE = 'Person known worldwide';
const PLAQUE = {
  id: ID, name: 'Ada Lovelace plaque', subtitle: null, kind_id: 11, type: 'memorial', location_count: 1, kinds: [],
  has_parts: false, cast_group: false, image_url: null, image_credit: null, person_known_worldwide: true,
} as unknown as Experience;

const DETAILS = {
  id: ID, external_id: 'node/12853567920', subtitle: null, description: null, description_source: null, description_adapted: false,
  metadata: { inscription: 'Computer Pioneer\nLived & was married at Fordhook near this site in 1835' },
  commemorates: [{ qid: 'Q7259', label: 'Ada Lovelace', article_url: null, role: null, acts: ['lived'] }], depicts: [], makers: [],
  time: { stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] },
  kinds: [], regions: [], lies_within: [], holds_within: [], part_of: null, closure: null, season: null, date_inscribed: null, joined_list: null, area_km2: null,
};

function row(isSelected: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.experience.one(ID), DETAILS);
  client.setQueryData(queryKeys.experience.contents(ID), { treasures: [], total: 0, noLonger: [] });
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <HoverProvider>
          <ExperienceListItem
            experience={PLAQUE}
            locations={[]}
            locationsResolved
            isLocationVisited={() => false}
            visitedStatus="not_visited"
            isSelected={isSelected}
            locationRefs={{ current: new Map() }}
            itemRefs={{ current: new Map() }}
            showCheckbox={false}
            regionId={3077}
            isLoading={false}
            onHover={() => {}}
            onLeave={() => {}}
            onClick={() => {}}
            onLocationVisitedToggle={() => {}}
            onToggleAllLocations={() => {}}
            onTogglePlace={() => {}}
            onLocationHover={() => {}}
          />
        </HoverProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return container.querySelector<HTMLElement>('[data-experience-card]');
}

describe("a famous person's marker in the list", () => {
  it('says on its row that the person is known worldwide', () => {
    expect(row(false)).toBeNull();
    expect(screen.getByText(BADGE)).toBeInTheDocument();
  });

  it('says it once when open, on the card, with what happened there and the inscription', () => {
    const card = row(true);
    expect(card).not.toBeNull();
    expect(screen.getAllByText(BADGE)).toHaveLength(1);
    expect(within(card!).getByText(BADGE)).toBeInTheDocument();
    expect(within(card!).getByText('Ada Lovelace lived here')).toBeInTheDocument();
    expect(within(card!).getByText(/near this site in 1835/).tagName).toBe('BLOCKQUOTE');
    expect(within(card!).getByRole('link', { name: '© OpenStreetMap contributors' })).toBeInTheDocument();
  });
});
