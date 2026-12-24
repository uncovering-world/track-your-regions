/**
 * Which of a region's two lists the panel shows, and what the page holds while its region loads.
 *
 * A card in the address is open in the places' list, so a link to one lands on the card, and
 * closing that card leaves the places listed: the reader came for the place and now browses the
 * rest. The tab is the reader's own and goes with them from region to region.
 *
 * "A card is in the address" is scoped to the region that card belongs to: a selection made in the
 * app sets the region urgently and writes the address through the router's transition, so there is
 * a commit holding the new region beside the previous region's card.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, act, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import type { Region } from '../types';

const { navState, reader, mockFetchByRegion } = vi.hoisted(() => ({
  navState: {
    selectedRegion: null as Region | null,
    selectedDivision: null as { id: number; name: string } | null,
    worldViews: [{ id: 5, name: 'Administrative', isDefault: false }],
    isLoading: false,
  },
  reader: { isAuthenticated: false, visitsRead: true },
  mockFetchByRegion: vi.fn(),
}));

vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => navState }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => reader }));
vi.mock('../hooks/useVisitedExperiences', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useVisitedExperiences: () => ({ isRead: reader.visitsRead, visitedStatusOf: (id: number) => (id === 1 ? 'visited' : 'not_visited') }),
}));
vi.mock('./RegionVisitButton', () => ({ RegionVisitButton: () => null }));
// The leaves happy-dom cannot run, and what the panel holds, which has its own tests.
vi.mock('./RegionMapVT', () => ({ RegionMapVT: () => <div data-testid="map" /> }));
vi.mock('./RegionNarrowLine', () => ({ OpenRegionAsksWhere: ({ region }: { region: Region }) => <div data-testid="where">{region.name}</div> }));
vi.mock('./MovedVisitCards', () => ({ MovedVisitCards: () => null }));
vi.mock('./RegionList', () => ({ RegionList: () => <div data-testid="regions" /> }));
vi.mock('./works/WorksTab', () => ({ WorksTab: () => <div data-testid="works" /> }));
vi.mock('./PlacesTab', () => ({ PlacesTab: () => <div data-testid="places" /> }));
vi.mock('./PanelBar', () => ({ PanelBar: () => null }));
vi.mock('./Header', () => ({ Header: () => null }));
vi.mock('./BreadcrumbNavigation', () => ({ BreadcrumbNavigation: () => null }));
vi.mock('./HierarchySwitcher', () => ({ HierarchySwitcher: () => null }));
vi.mock('./shared/lazyVisitTrips', () => ({ LazyVisitRemovedLine: () => null, LazyVisitDateLine: ({ at }: { at: string }) => <div data-testid="when">{at}</div> }));
vi.mock('./shared/SiteFooter', () => ({ SiteFooter: () => <footer /> }));
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return { ...actual, fetchExperiencesByRegion: mockFetchByRegion };
});

import { MainDisplay } from './MainDisplay';

const TESTLAND = { id: 9001, name: 'Testland', worldViewId: 5 } as Region;
const ELSEWHERE = { id: 9002, name: 'Elsewhere', worldViewId: 5 } as Region;

function Address() {
  return <output data-testid="address">{useLocation().pathname}</output>;
}

/** The page at an address; `show` draws it again once the test changed what the navigation answers. */
function openAt(entry: string, children?: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={client}><MainDisplay /><Address />{children}</QueryClientProvider>
    </MemoryRouter>
  );
  const { rerender } = render(page());
  return { show: () => act(() => { rerender(page()); }) };
}

const listed = () => (screen.queryByTestId('places') ? 'places' : screen.queryByTestId('regions') && 'regions');
const openTab = (name: RegExp) => act(async () => { fireEvent.click(screen.getByRole('tab', { name })); });

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(to)}>go</button>;
}

describe('a catalogue with no world view yet', () => {
  it('tells how to set it up, over the line that ends every page (#1177)', () => {
    navState.worldViews = [];
    openAt('/');
    navState.worldViews = [{ id: 5, name: 'Administrative', isDefault: false }];
    expect(screen.queryByTestId('map')).toBeNull();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });
});

describe("the panel's two lists", () => {
  beforeEach(() => {
    mockFetchByRegion.mockReset();
    mockFetchByRegion.mockResolvedValue({ experiences: [], total: 0, noLonger: [] });
    navState.selectedRegion = null;
    navState.selectedDivision = null;
    navState.isLoading = false;
    reader.isAuthenticated = false;
  });

  it('lists the regions of a region with no card in its address, and the places when asked', async () => {
    navState.selectedRegion = TESTLAND;
    openAt('/wv/5/r/9001-testland');
    expect(listed()).toBe('regions');
    await openTab(/Places/);
    expect(listed()).toBe('places');
  });

  it('lists the places when the address names a card of the region on screen', () => {
    navState.selectedRegion = TESTLAND;
    openAt('/wv/5/r/9001-testland/e/1-somewhere');
    expect(listed()).toBe('places');
  });

  it('lists the places when a link names one kind of them, and the regions when asked', async () => {
    const { show } = openAt('/wv/5/r/9001-testland?kind=1');
    navState.selectedRegion = TESTLAND;
    show();
    expect(listed()).toBe('places');
    await openTab(/Regions/);
    expect(listed()).toBe('regions');
  });

  it('lists the places of the kind in the address when the reader comes back to a region that is still open', () => {
    navState.selectedRegion = TESTLAND;
    openAt('/wv/5/r/9001-testland?kind=1');
    expect(listed()).toBe('places');
  });

  it('takes no kind chosen in another region for one to open on', () => {
    navState.selectedRegion = ELSEWHERE;
    openAt('/wv/5/r/9001-testland?kind=1');
    expect(listed()).toBe('regions');
  });

  it('opens a region that holds no regions on its places, and lists the regions again a level up', () => {
    navState.selectedRegion = { ...TESTLAND, hasSubregions: false };
    const { show } = openAt('/wv/5/r/9001-testland');
    expect(listed()).toBe('places');
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Places', 'Works']);
    navState.selectedRegion = { ...ELSEWHERE, hasSubregions: true };
    show();
    expect(listed()).toBe('regions');
  });

  it('takes no card of another region for one of its own', () => {
    navState.selectedRegion = ELSEWHERE;
    openAt('/wv/5/r/9001-testland/e/1-somewhere');
    expect(listed()).toBe('regions');
  });

  it('keeps listing the places when the reader moves on to another region', async () => {
    navState.selectedRegion = TESTLAND;
    const { show } = openAt('/wv/5/r/9001-testland');
    await openTab(/Places/);
    navState.selectedRegion = ELSEWHERE;
    show();
    expect(listed()).toBe('places');
  });

  it('goes back to the works when a place opened from them is closed', async () => {
    navState.selectedRegion = TESTLAND;
    openAt('/wv/5/r/9001-testland', <GoTo to="/wv/5/r/9001-testland/e/1-somewhere" />);
    await openTab(/Works/);
    await act(async () => { fireEvent.click(screen.getByText('go')); });
    expect(screen.getByTestId('works')).toBeInTheDocument();
  });

  it('lists the regions again once the reader is back at the whole world', async () => {
    navState.selectedRegion = TESTLAND;
    const { show } = openAt('/wv/5');
    await openTab(/Places/);
    navState.selectedRegion = null;
    show();
    expect(listed()).toBe('regions');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('holds the place of a region on its way, and shows no list of the whole world meanwhile (#1639)', () => {
    const { show } = openAt('/wv/5/r/9001-testland/e/1-somewhere');
    expect(screen.getByTestId('region-on-its-way')).toBeInTheDocument();
    expect(listed()).toBeNull();
    navState.selectedRegion = TESTLAND;
    show();
    expect(screen.queryByTestId('region-on-its-way')).toBeNull();
    expect(listed()).toBe('places');
  });

  it('heads the whole world with the product and what it is for, and with My map once signed in', () => {
    openAt('/wv/5');
    expect(screen.getByRole('heading', { name: 'Track Your Regions' })).toBeInTheDocument();
    expect(screen.getByText(/^Mark where you have been/)).toBeInTheDocument();
    cleanup();
    reader.isAuthenticated = true;
    openAt('/wv/5');
    expect(screen.getByRole('heading', { name: 'My map' })).toBeInTheDocument();
    reader.isAuthenticated = false;
  });

  it('names nobody while the session is on its way, so a traveller\'s map never opens as a stranger\'s', () => {
    navState.isLoading = true;
    const { show } = openAt('/wv/5');
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.queryByText(/^Mark where you have been/)).toBeNull();
    navState.isLoading = false;
    show();
    expect(screen.getByRole('heading', { name: 'Track Your Regions' })).toBeInTheDocument();
  });

  it("offers the whole world when a link's region never arrives and the address drops it (#1639)", async () => {
    function Degrade() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate('/wv/5', { replace: true })}>degrade</button>;
    }
    const { show } = openAt('/wv/5/r/9001-testland/e/1-somewhere', <Degrade />);
    await act(async () => { screen.getByRole('button', { name: 'degrade' }).click(); });
    expect(listed()).toBe('regions');
    expect(screen.getByRole('heading', { name: 'Track Your Regions' })).toBeInTheDocument();
    // The card went with the region: the next one opens on its regions, as from the world's page.
    navState.selectedRegion = ELSEWHERE;
    show();
    expect(listed()).toBe('regions');
  });

  it.each([
    ['counts what the traveller saw of the whole list', 3, true, 'You saw 1 of 3 places'],
    ['claims no count before the visits are read', 3, false, null],
    ["claims no count over a list that was cut, as Europe's is", 8625, true, null],
  ])('%s', async (_what, total, visitsRead, words) => {
    reader.isAuthenticated = true;
    reader.visitsRead = visitsRead;
    navState.selectedRegion = TESTLAND;
    const places = [1, 2, 3].map(id => ({ id, name: `Place ${id}`, kind_id: 1, kind_name: 'World Heritage Sites', kinds: [], is_rejected: false }));
    mockFetchByRegion.mockResolvedValue({ experiences: places, total, noLonger: [] });
    openAt('/wv/5/r/9001-testland');
    expect(await screen.findByRole('tab', { name: `Places (${total.toLocaleString()})` })).toBeInTheDocument();
    expect(screen.queryByText(/^You saw/)?.textContent ?? null).toBe(words);
  });

  it('asks when the traveller was in the region under its name, whichever list is open', () => {
    navState.selectedRegion = TESTLAND;
    openAt('/wv/5/r/9001-testland');
    expect(screen.getByTestId('when')).toHaveTextContent('region:9001');
    expect(screen.getByTestId('where')).toHaveTextContent('Testland');
  });

  it("ends the panel with the site's own pages, which every page shows (#1177)", () => {
    openAt('/wv/5');
    expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  });

  it('names the open division of the base layer', () => {
    navState.selectedDivision = { id: 7, name: 'Testshire' };
    openAt('/wv/5');
    expect(screen.getByRole('heading', { name: 'Testshire' })).toBeInTheDocument();
  });
});
