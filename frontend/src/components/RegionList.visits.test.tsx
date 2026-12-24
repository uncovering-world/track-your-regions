/**
 * The region list reads the traveller's visit state (#2653, mocks V1 and V2):
 * Europe in the Administrative view after Toscana and France were ticked.
 * Italy is counted from Toscana and reads "Visited"; France was ticked as a
 * whole and reads "Somewhere in France", its row asking where in France with
 * the regions under it; the list's count says "Visited 2 of 3 · 1 not yet
 * placed".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RegionVisitHow } from '@tyr/shared/visits';

const EUROPE = { id: 6737, worldViewId: 5, name: 'Europe', description: null, parentRegionId: null, color: null, hasSubregions: true, tickable: true };
const region = (id: number, name: string, parentRegionId: number, hasSubregions = false) =>
  ({ id, worldViewId: 5, name, description: null, parentRegionId, color: null, hasSubregions, tickable: true });
const FRANCE = region(6884, 'France', EUROPE.id, true);
const ITALY = region(6959, 'Italy', EUROPE.id, true);
const DENMARK = region(6854, 'Denmark', EUROPE.id, true);
const PROVENCE = region(6893, "Provence-Alpes-Côte d'Azur", FRANCE.id);
const CORSE = region(6888, 'Corse', FRANCE.id);

vi.mock('../hooks/useNavigation', () => ({
  useNavigation: () => ({
    selectedWorldView: { id: 5, name: 'Administrative', isDefault: false },
    selectedDivision: null,
    setSelectedDivision: vi.fn(),
    isCustomWorldView: true,
    selectedRegion: EUROPE,
    setSelectedRegion: vi.fn(),
    rootRegions: [],
    rootRegionsLoading: false,
  }),
}));

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchSubregions: vi.fn(async (id: number) => (id === EUROPE.id ? [DENMARK, FRANCE, ITALY] : [PROVENCE, CORSE])),
}));

const narrowTo = vi.fn();
let states = new Map<number, RegionVisitHow>();
let ticked = new Set<number>();
let inside = new Map<number, { names: string[]; of: number }>();
vi.mock('../hooks/useVisitedRegions', () => ({
  useVisitedRegions: () => ({
    isVisited: (id: number) => ticked.has(id),
    howOf: (id: number) => states.get(id) ?? null,
    insideOf: (id: number) => inside.get(id) ?? null,
    waits: (id: number) => ticked.has(id) && states.get(id) === 'somewhere',
    toggleVisited: vi.fn(),
    narrowTo,
    canToggle: true,
  }),
}));
// The Great Belt Bridge lies in Sjælland and Syddanmark, so Denmark's row asks which side (#2892).
const answerSides = vi.fn();
let askedOnDenmark = false;
const GREAT_BELT = {
  experienceId: 41001, name: 'Great Belt Bridge', askedOn: [DENMARK.id],
  sides: [{ id: 6861, name: 'Sjælland', ticked: false }, { id: 6862, name: 'Syddanmark', ticked: false }],
};
vi.mock('../hooks/usePlaceSides', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/usePlaceSides')>()),
  usePlaceSides: () => ({
    askedOn: (id: number) => (askedOnDenmark && id === DENMARK.id ? [GREAT_BELT] : []),
    answerSides,
  }),
}));
vi.mock('../hooks/useVisitedExperiences', () => ({ useVisitWritePending: () => false }));
// The date line and the trips are the offer's own, specced beside it.
vi.mock('./shared/lazyVisitTrips', () => ({ LazyVisitDateLine: () => null, LazyTripsSection: () => null }));

// Two kinds; Europe's countries hold 5, 61 and 0 of the second.
const countsAsked = vi.fn();
vi.mock('../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/experiences')>()),
  fetchExperienceKinds: vi.fn(async () => [{ id: 1, name: 'World Heritage Sites' }, { id: 5, name: 'Archaeology' }]),
  fetchExperienceRegionCounts: async (...asked: unknown[]) => {
    countsAsked(...asked);
    return [
      { region_id: DENMARK.id, kind_counts: { 1: 5, 5: 40 } }, { region_id: ITALY.id, kind_counts: { 1: 1061 } }, { region_id: FRANCE.id, kind_counts: {} },
    ];
  },
}));

import { RegionList } from './RegionList';
import { OpenRegionAsksWhere } from './RegionNarrowLine';
import { RegionHoverProvider } from '../hooks/useRegionHover';

// The list is virtualised and happy-dom has no layout: a height mounts its rows.
const realOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return 600; } });
});
afterAll(() => {
  if (realOffsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realOffsetHeight);
});

const wrapperAt = (address: string) => function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <MemoryRouter initialEntries={[address]}>
      <QueryClientProvider client={client}><RegionHoverProvider>{children}</RegionHoverProvider></QueryClientProvider>
    </MemoryRouter>
  );
};
const wrapper = wrapperAt('/wv/5/r/6737-europe');

describe('the region list counts the kind on the map', () => {
  beforeEach(() => { countsAsked.mockReset(); states = new Map(); ticked = new Set(); });

  it('says how many World Heritage Sites each region holds, none included', async () => {
    render(<RegionList />, { wrapper: wrapperAt('/wv/5/r/6737-europe?kind=1') });
    await waitFor(() => expect(screen.getByText('1,061')).toBeInTheDocument());
    const counts = screen.getAllByRole('button').map(row => row.textContent).filter(text => text?.includes('World Heritage Sites'));
    expect(counts).toEqual(['Denmark5 World Heritage Sites', 'France0 World Heritage Sites', 'Italy1,061 World Heritage Sites']);
    expect(countsAsked).toHaveBeenCalledWith(5, EUROPE.id);
  });

  it('asks for no counts while every kind is shown', async () => {
    render(<RegionList />, { wrapper });
    await waitFor(() => expect(screen.getByText('Italy')).toBeInTheDocument());
    expect(countsAsked).not.toHaveBeenCalled();
  });
});

describe('the region list reads the visit state (#2653)', () => {
  beforeEach(() => {
    narrowTo.mockReset();
    answerSides.mockReset();
    askedOnDenmark = false;
    // Toscana ticked counts Italy; France ticked as a whole.
    states = new Map<number, RegionVisitHow>([[ITALY.id, 'counted'], [FRANCE.id, 'somewhere']]);
    ticked = new Set([FRANCE.id]);
    inside = new Map();
  });

  it('says on each row where the traveller was, and counts the level in one line', async () => {
    render(<RegionList />, { wrapper });

    await waitFor(() => expect(screen.getByText('Italy')).toBeInTheDocument());
    expect(screen.getByText('Visited')).toBeInTheDocument();
    expect(screen.getByText('Somewhere in France')).toBeInTheDocument();
    expect(screen.getByText('Visited 2 of 3 · 1 not yet placed')).toBeInTheDocument();
  });

  it('names the visited parts of a region under it, with how many it holds, and asks for no tick there', async () => {
    inside = new Map([[ITALY.id, { names: ['Toscana', 'Umbria'], of: 20 }]]);
    render(<RegionList />, { wrapper });

    const italy = (await screen.findByText('Italy')).closest<HTMLElement>('[data-region-index]')!;
    expect(within(italy).getByText('Toscana, Umbria')).toBeInTheDocument();
    expect(italy).toHaveTextContent('2 of 20 visited');
    expect(within(italy).queryByRole('button', { name: /^I was here/ })).toBeNull();
    // Each tick names its region, and stands beside the button that opens the region, not in it.
    const tick = screen.getByRole('button', { name: 'I was here: France' });
    expect(tick).toHaveAttribute('aria-pressed', 'true');
    expect(tick.parentElement!.closest('button, [role="button"]')).toBeNull();
  });

  it('asks where in France, offers the regions under it, and ticks the one picked under France', async () => {
    render(<RegionList />, { wrapper });

    await waitFor(() => expect(screen.getByText('Where in France were you?')).toBeInTheDocument());
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a region' }));
    const list = screen.getByRole('menu', { name: 'Where in France were you?' });
    expect(within(list).getAllByRole('menuitem').map(item => item.textContent)).toEqual(["Provence-Alpes-Côte d'Azur", 'Corse']);
    fireEvent.click(within(list).getByRole('menuitem', { name: 'Corse' }));
    expect(narrowTo).toHaveBeenCalledWith(FRANCE.id, CORSE.id);
  });

  it('leaves the question to Provence once it is ticked in a view that goes deeper', async () => {
    // Provence holds regions of its own here, so its tick is lighter too: France
    // is answered, and Provence's row is the one that asks.
    states.set(PROVENCE.id, 'somewhere');
    ticked.add(PROVENCE.id);
    render(<RegionList />, { wrapper });

    await waitFor(() => expect(screen.getByText('Somewhere in France')).toBeInTheDocument());
    // The line waits for France's regions before it decides; give it the time to.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText('Where in France were you?')).not.toBeInTheDocument();
  });

  it('asks nothing once a region under the tick counts it', async () => {
    states.set(FRANCE.id, 'counted');
    render(<RegionList />, { wrapper });

    await waitFor(() => expect(screen.getByText('France')).toBeInTheDocument());
    expect(screen.queryByText('Where in France were you?')).not.toBeInTheDocument();
    expect(screen.getByText('Visited 2 of 3')).toBeInTheDocument();
  });

  it('asks the same under the name of the region that is open, and only while its tick waits', async () => {
    const { rerender } = render(<OpenRegionAsksWhere region={FRANCE} />, { wrapper });
    await waitFor(() => expect(screen.getByText('Where in France were you?')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Choose a region' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Corse' }));
    expect(narrowTo).toHaveBeenCalledWith(FRANCE.id, CORSE.id);

    rerender(<OpenRegionAsksWhere region={ITALY} />);
    expect(screen.queryByText(/Where in/)).not.toBeInTheDocument();
  });

  it('asks on Denmark\'s row which side of the Great Belt Bridge, and ticks the side picked (#2892)', async () => {
    askedOnDenmark = true;
    render(<RegionList />, { wrapper });

    await waitFor(() => expect(screen.getByText('Great Belt Bridge: Sjælland or Syddanmark?')).toBeInTheDocument());
    const asks = within(screen.getByText('Great Belt Bridge: Sjælland or Syddanmark?').parentElement!);
    fireEvent.click(asks.getByRole('button', { name: 'Choose a region' }));
    const list = screen.getByRole('menu', { name: 'Great Belt Bridge: Sjælland or Syddanmark?' });
    expect(within(list).getAllByRole('menuitemcheckbox').map(item => item.textContent)).toEqual(['Sjælland', 'Syddanmark']);
    fireEvent.click(within(list).getByRole('menuitemcheckbox', { name: 'Syddanmark' }));
    expect(answerSides).toHaveBeenCalledWith(GREAT_BELT.experienceId, [6862]);
  });
});
