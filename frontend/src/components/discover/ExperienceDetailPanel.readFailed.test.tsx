/**
 * Discover's panel says a read it waited on that failed, with a way to ask
 * again, rather than drawing a place with nothing to say (#657): its paragraph
 * is the place's own read's, and its list of places the object's own read of
 * them. The Prehistoric Pile Dwellings around the Alps, opened over Switzerland.
 * A place read from an OpenStreetMap object carries the map's credit from the
 * same read, as Map mode's card does, and a famous person's marker says there
 * what happened and what it says. A curator's panel is a reader's with the
 * Curate button on it: a place's parts are set in the dialog that opens (#2618).
 */

import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fetchExperience, fetchExperienceLocations, type Experience } from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { HoverProvider } from '../../hooks/useHoverContext';
import { ExperienceDetailPanel } from './ExperienceDetailPanel';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));
vi.mock('../../hooks/useAppAddress', () => ({ useAppAddress: () => ({ address: { regionId: SWITZERLAND } }) }));
vi.mock('../../hooks/useRegionLocations', () => ({ useRegionLocations: () => ({ locationsByExperience: {} }) }));
vi.mock('../../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({
    visitedStatusOf: () => 'not_visited', isWholeTicked: () => false, progressOf: () => undefined,
    countedFromOf: () => null, markVisited: vi.fn(), unmarkVisited: vi.fn(),
  }),
  useVisitWritePending: () => false,
  usePinVisits: () => ({
    isPinTicked: () => false, tickPin: vi.fn(), untickPin: vi.fn(), markAllPlaces: vi.fn(), unmarkAllPlaces: vi.fn(),
  }),
  useViewedTreasures: () => ({ viewedIds: new Set(), markViewed: vi.fn(), unmarkViewed: vi.fn() }),
}));
vi.mock('../../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/experiences')>()),
  fetchExperience: vi.fn(),
  fetchExperienceLocations: vi.fn(),
}));
const mockedDetails = vi.mocked(fetchExperience);
const mockedPlaces = vi.mocked(fetchExperienceLocations);

const SWITZERLAND = 2433;
const SITE = 1363;
const PARAGRAPH = 'Remains of prehistoric pile-dwelling settlements in and around the Alps.';
const DETAILS_FAILED = "This place's details did not load, so its description, dates and links are missing here.";
const PLACES_FAILED = "This place's locations did not load, so they are not listed here.";

const SITE_ROW = {
  id: SITE, name: 'Prehistoric Pile Dwellings around the Alps', subtitle: null, kind_id: 1, type: 'cultural',
  location_count: 2, leaf_count: 2, kinds: [], has_parts: true, cast_group: false, image_url: null, image_credit: null,
  treasure_count: 0, finds_count: 0,
} as unknown as Experience;

const DETAILS = {
  id: SITE, subtitle: null, description: PARAGRAPH, description_source: null, description_adapted: false,
  metadata: null, time: { stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] }, commemorates: [], depicts: [], makers: [],
  kinds: [], regions: [], lies_within: [], holds_within: [], part_of: null, closure: null, season: null, part_closures: [], part_seasons: [],
  date_inscribed: null, joined_list: null, area_km2: null,
};

const place = (id: number, name: string) => ({
  id, experience_id: SITE, name, external_ref: null, longitude: 8.6, latitude: 47.4, approximate: null,
  in_region: true, image_url: null, image_credit: null, curated_fields: [], wikipedia_url: null,
  region_path: 'Europe > Switzerland > Zürich', description: null, wikidata_item: null, is_part: true,
  unread: false, refused: false,
});
const PLACES = { experienceId: SITE, locations: [place(101, 'Zürich-Enge Alpenquai'), place(103, 'Zürich-Mozartstrasse')] };

function panel(client: QueryClient, { experience = SITE_ROW, onCurate }: { experience?: Experience; onCurate?: () => void } = {}) {
  client.setQueryData(queryKeys.experience.contents(SITE), { treasures: [], total: 0, noLonger: [] });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <HoverProvider>
          <ExperienceDetailPanel experience={experience} onClose={() => {}} onCurate={onCurate} />
        </HoverProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

async function tryAgainOn(words: string): Promise<void> {
  const note = (await screen.findByText(words)).closest('[role="alert"]') as HTMLElement;
  fireEvent.click(within(note).getByRole('button', { name: 'Try again' }));
}

describe("Discover's panel when an own read fails (#657)", () => {
  it('says the details did not load, and writes the paragraph once Try again reads it', async () => {
    mockedDetails.mockReset();
    mockedDetails.mockRejectedValueOnce(new Error('502'));
    mockedDetails.mockResolvedValue(DETAILS as never);
    const client = newClient();
    client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
    panel(client);

    await tryAgainOn(DETAILS_FAILED);

    expect(await screen.findByText(PARAGRAPH)).toBeInTheDocument();
    expect(screen.queryByText(DETAILS_FAILED)).not.toBeInTheDocument();
  });

  it('says the places did not load, and lists them once Try again reads them', async () => {
    mockedPlaces.mockReset();
    mockedPlaces.mockRejectedValueOnce(new Error('502'));
    mockedPlaces.mockResolvedValue(PLACES as never);
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), DETAILS);
    panel(client);

    await tryAgainOn(PLACES_FAILED);

    expect(await screen.findByText('Locations (2)')).toBeInTheDocument();
    expect(screen.queryByText(PLACES_FAILED)).not.toBeInTheDocument();
  });

  it('says nothing failed where both reads answered', async () => {
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), DETAILS);
    client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
    panel(client);
    expect(await screen.findByText('Locations (2)')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/did not load/)).not.toBeInTheDocument());
  });
});

describe("a curator's panel (#2618)", () => {
  it('lists the places of a site and offers Curate, and no control that edits its parts', async () => {
    const onCurate = vi.fn();
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), DETAILS);
    client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
    panel(client, { onCurate });
    expect(await screen.findByText('Locations (2)')).toBeInTheDocument();
    expect(client.getQueryState(queryKeys.curation.placeParts(SITE))).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Curate' }));
    expect(onCurate).toHaveBeenCalledOnce();
  });
});

describe('when the place joined the World Heritage List, on the panel (#3560)', () => {
  it.each([
    ['Inscribed: 2011', { date_inscribed: '2011' }],
    ['Joined the World Heritage List in 2024, after the site', { joined_list: { year: 2024, with_site: false } }],
  ])('reads "%s"', (words, details) => {
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, ...details });
    client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
    panel(client);
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});

describe('what the panel owes OpenStreetMap (ADR-0059, ADR-0277)', () => {
  const credits = (details: object) => {
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, ...details });
    client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
    panel(client);
    return screen.queryAllByRole('link', { name: '© OpenStreetMap contributors' });
  };

  it('credits a place that is itself an object of the map, once, with an extent line or without', () => {
    expect(credits({ external_id: 'node/12853567920' })).toHaveLength(1);
    cleanup();
    expect(credits({ external_id: 'node/12853567920', area_km2: 0.056761 })).toHaveLength(1);
    expect(screen.getByText(/Extent 5.7 ha/)).toBeInTheDocument();
  });

  it('credits nothing on a place read from elsewhere', () => {
    expect(credits({ external_id: '1363' })).toEqual([]);
  });
});

describe("Discover's panel on a famous person's marker (ADR-0277)", () => {
  it('says who is known worldwide, what happened there and what the marker says', () => {
    const client = newClient();
    client.setQueryData(queryKeys.experience.one(SITE), {
      ...DETAILS, description: null, external_id: 'node/12853567920', metadata: { inscription: 'Pioneer of Computing' },
      commemorates: [{ qid: 'Q7259', label: 'Ada Lovelace', article_url: null, role: null, acts: ['lived'] }],
    });
    panel(client, { experience: { ...SITE_ROW, kind_id: 11, name: 'Ada Lovelace: lived here', has_parts: false, location_count: 1, person_known_worldwide: true } as Experience });
    expect(screen.getByText('Person known worldwide')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace lived here')).toBeInTheDocument();
    expect(screen.getByText('Pioneer of Computing').tagName).toBe('BLOCKQUOTE');
    expect(screen.queryByText(/Commemorates/)).not.toBeInTheDocument();
  });
});
