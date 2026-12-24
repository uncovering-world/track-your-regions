/**
 * Discover's region rows read the traveller's visit state as Map mode's list
 * does (#2653, ADR-0219 decision 9): Europe's countries in the Administrative
 * view, after Toscana was ticked and Provence, a region that holds regions of
 * its own, was ticked too. Italy counts through Toscana and reads "Visited".
 * France holds no tick of its own: only the lighter tick on Provence under
 * it, so it reads "Somewhere in France". Denmark reads nothing.
 *
 * Drawn by Discover's page itself, its region list and the hook it reads the
 * visits through (`useVisitedRegions`) over the read's answer, so the spec
 * holds the page's wiring: the panels beside the list are left out.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RegionExperienceCount } from '../../api/experiences';

const { mockFetchStates } = vi.hoisted(() => ({ mockFetchStates: vi.fn() }));
vi.mock('../../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api')>()),
  fetchVisitedRegionsByWorldView: mockFetchStates,
}));
let auth = { isAuthenticated: true, isCurator: false, isAdmin: false, user: { id: 7 } as { id: number } | null };
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

const ADMINISTRATIVE = 5;
const DENMARK = 6854;
const FRANCE = 6884;
const ITALY = 6959;
const PROVENCE = 6893;
const TOSCANA = 6975;

const country = (region_id: number, region_name: string): RegionExperienceCount =>
  ({ region_id, region_name, region_color: null, has_subregions: true, kind_counts: { 1: 3 } });

const COUNTRIES = [country(DENMARK, 'Denmark'), country(FRANCE, 'France'), country(ITALY, 'Italy')];
let tree = COUNTRIES;
vi.mock('../../hooks/useDiscoverExperiences', () => ({
  useDiscoverExperiences: () => ({
    worldViewsHere: [], selectedWorldView: { id: ADMINISTRATIVE, name: 'Administrative' }, changeWorldView: () => {},
    breadcrumbs: [], navigateToRegion: () => {}, navigateToBreadcrumb: () => {},
    regionCounts: tree, countsLoading: false,
    kinds: [{ id: 1, name: 'UNESCO World Heritage Sites', display_priority: 1, experience_count: '3' }],
    activeKinds: [], levelTotals: {}, activeView: null, openExperienceView: () => {}, closeExperienceView: () => {},
    experiences: [], experiencesLoading: false, placeRowOf: (row: unknown) => row, curatesRegion: false,
    experienceSet: new Set(), noLonger: null, selectedExperienceId: null, setSelectedExperienceId: () => {},
    selectedPointId: null, openPoint: () => {}, openPart: () => {}, closePoint: () => {}, dropPoint: () => {},
    selectedExperienceLocations: [], selectedExperienceGround: null, selectedPartGrounds: [],
    selectedLocationsResolved: true, findExperience: () => undefined, tail: null,
  }),
}));
const nav = { isLoading: false, worldViewsFailed: false, retryWorldViews: vi.fn() };
vi.mock('../../hooks/useNavigation', () => ({ useNavigation: () => nav }));
// The panels beside the region list have specs of their own.
vi.mock('./DiscoverExperienceView', () => ({ DiscoverExperienceView: () => null }));
vi.mock('./ExperienceDetailPanel', () => ({ ExperienceDetailPanel: () => null }));
vi.mock('./DiscoverPointCard', () => ({ DiscoverPointCard: () => null }));
vi.mock('./DiscoverWorldViewSelect', () => ({ DiscoverWorldViewSelect: () => null }));
vi.mock('../shared/lazyCurationDialogs', () => ({ LazyAddExperienceDialog: () => null, LazyCurationDialog: () => null }));

import { DiscoverPage } from './DiscoverPage';

const TICK = { marked_at: '2026-12-01T10:00:00.000Z', notes: null };

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

// The list is virtualised and happy-dom has no layout: a height mounts its rows.
const realOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 600; } });
});
afterAll(() => {
  if (realOffsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realOffsetHeight);
});

/** The row that names `name`: its name's line and the line under it. */
const rowOf = (name: string) => screen.getByText(name).parentElement as HTMLElement;

describe("Discover's region rows read the visit state (#2653)", () => {
  beforeEach(() => {
    auth = { isAuthenticated: true, isCurator: false, isAdmin: false, user: { id: 7 } };
    mockFetchStates.mockReset();
    // Toscana ticked counts Italy; Provence ticked, lighter, paints France somewhere and ticks nothing there.
    mockFetchStates.mockResolvedValue([
      { region_id: FRANCE, how: 'somewhere', tick: null },
      { region_id: PROVENCE, how: 'somewhere', tick: TICK },
      { region_id: ITALY, how: 'counted', tick: null },
      { region_id: TOSCANA, how: 'counted', tick: TICK },
    ]);
  });

  it('reads France, ticked only through a region under it, as "Somewhere in France", and Italy as visited', async () => {
    render(<DiscoverPage />, { wrapper });

    await waitFor(() => expect(screen.getByText('Somewhere in France')).toBeInTheDocument());
    expect(mockFetchStates).toHaveBeenCalledWith(ADMINISTRATIVE);
    expect(within(rowOf('France')).getByText('Somewhere in France')).toBeInTheDocument();
    expect(within(rowOf('Italy')).getByText('Visited')).toBeInTheDocument();
    expect(within(rowOf('Denmark')).queryByText(/Visited|Somewhere/)).toBeNull();
  });

  it('says nothing of visits to a visitor signed out', async () => {
    auth = { isAuthenticated: false, isCurator: false, isAdmin: false, user: null };
    render(<DiscoverPage />, { wrapper });

    await waitFor(() => expect(screen.getByText('France')).toBeInTheDocument());
    expect(screen.queryByText(/Visited|Somewhere/)).toBeNull();
    expect(mockFetchStates).not.toHaveBeenCalled();
  });
});

describe('Discover where the list of world views never came (#3548)', () => {
  afterEach(() => { nav.worldViewsFailed = false; tree = COUNTRIES; });

  it('says so in place of the regions, and asks again', () => {
    nav.worldViewsFailed = true;
    tree = [];
    render(<DiscoverPage />, { wrapper });

    expect(screen.getByRole('alert')).toHaveTextContent('The regions did not load');
    expect(screen.queryByText('France')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(nav.retryWorldViews).toHaveBeenCalledTimes(1);
  });

  it('draws the tree a link to its world view read without the list', () => {
    nav.worldViewsFailed = true;
    render(<DiscoverPage />, { wrapper });

    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
