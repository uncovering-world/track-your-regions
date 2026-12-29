/**
 * Which picture opens the page of a famous person's place (#3836): the face where the place is
 * called by the person, its own photo otherwise. Mozart's house of death in Vienna, whose photo
 * is of the plaque, against Schönbrunn Palace.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Experience } from '../../api/experiences';
import { experienceDetailsQuery } from '../../api/experienceCardQueries';
import { HoverProvider } from '../../hooks/useHoverContext';
import { PlacePage } from './PlacePage';

vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
vi.mock('../../hooks/useExperienceCardReady', () => ({ useExperienceCardReady: () => true }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));

const file = (name: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}`;
const credit = (author: string) => ({ author, license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null, attributionRequired: true });
const person = (qid: string, label: string) => ({
  qid, label, acts: ['died'], near: false, article_url: null, portrait: { image_url: file(`${qid}.jpg`), image_credit: credit(`Painter of ${label}`) },
});
const MOZART = person('Q254', 'Mozart');

function open(name: string, commemorates: unknown[], image: string | null = file('Plaque.jpg')) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(experienceDetailsQuery(23060).queryKey, {
    id: 23060, commemorates, subtitle: null, description: null, description_source: null, description_adapted: false,
    metadata: null, time: { stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] }, depicts: [], replaced_by: [], replaces: [], gone: false, makers: [],
    kinds: [], regions: [], lies_within: [], holds_within: [], part_of: null, closure: null, season: null, part_closures: [], part_seasons: [],
    date_inscribed: null, joined_list: null, area_km2: null,
  } as never);
  return render(
    <MemoryRouter><QueryClientProvider client={client}><HoverProvider>
      <PlacePage
        experience={{ id: 23060, name, kind_id: 11, image_url: image, image_credit: credit('Photographer'), location_count: 1 } as unknown as Experience}
        locations={[]} locationsResolved isLocationVisited={() => false} locationRefs={{ current: new Map() }} showCheckbox={false}
        onTogglePlace={() => {}} onToggleAllLocations={() => {}} onLocationVisitedToggle={() => {}} onLocationHover={() => {}}
      />
    </HoverProvider></QueryClientProvider></MemoryRouter>,
  );
}
const portraitsOf = (container: HTMLElement) => [...container.querySelectorAll('img')].filter(img => img.src.includes('Q254'));

describe('the picture that opens a famous person\'s place', () => {
  it('is their portrait, once, with the plaque beside it and a credit under each', () => {
    const { container } = open('Mozart: died here', [MOZART]);
    expect(screen.getByAltText('Portrait of Mozart')).toBeInTheDocument();
    expect(portraitsOf(container)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Enlarge the photo of the place' })).toBeInTheDocument();
    expect(screen.getByText(/Painter of Mozart/)).toBeInTheDocument();
    expect(screen.getByText(/Photographer/)).toBeInTheDocument();
  });

  it('leaves everybody their small portrait where the place names several, and says whose the large one is', () => {
    const { container } = open('Mozart: died here; Haydn: died here', [MOZART, person('Q7349', 'Haydn')]);
    expect(portraitsOf(container)).toHaveLength(2);
    expect(screen.getByText('Mozart, one of 2 people here')).toBeInTheDocument();
  });

  it('is the photo again, once the portrait does not load', () => {
    open('Mozart: died here', [MOZART]);
    fireEvent.error(screen.getByAltText('Portrait of Mozart'));
    expect(screen.queryByAltText('Portrait of Mozart')).toBeNull();
    expect(screen.getByAltText('Mozart: died here')).toBeInTheDocument();
  });

  it('is the photo of a place with a name of its own', () => {
    const { container } = open('Schönbrunn Palace', [MOZART]);
    expect(screen.queryByAltText('Portrait of Mozart')).toBeNull();
    expect(portraitsOf(container)).toHaveLength(1);
  });
});
