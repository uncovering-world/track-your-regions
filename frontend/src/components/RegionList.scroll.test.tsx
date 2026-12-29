/**
 * What scrolling the region list costs: a row on screen is drawn once, and a scroll draws only the
 * rows that come. On a phone every row drawn again for each movement of a finger is the frame it misses.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const EUROPE = { id: 1, worldViewId: 5, name: 'Europe', description: null, parentRegionId: null, color: null, hasSubregions: true, tickable: true };
const COUNTRIES = Array.from({ length: 60 }, (_, at) => ({ ...EUROPE, id: 100 + at, name: `Country ${at}`, parentRegionId: 1 }));

const settled = { setSelectedDivision: () => {}, setSelectedRegion: () => {} };
vi.mock('../hooks/useNavigation', () => ({
  useNavigation: () => ({
    ...settled, selectedWorldView: { id: 5, name: 'Administrative', isDefault: false }, selectedDivision: null, isCustomWorldView: true,
    selectedRegion: EUROPE, rootRegions: [], rootRegionsLoading: false,
  }),
}));
vi.mock('../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api')>()), fetchSubregions: async () => COUNTRIES }));
// As the real ones answer: an answer and a function of their own for every render.
const ITALY = COUNTRIES[2].id;
const toggleVisited = vi.fn();
// The visits as a render read them: none yet at the first, and a set of their own later.
let visitsRead = 'none yet';
vi.mock('../hooks/useVisitedRegions', () => ({
  useVisitedRegions: () => {
    const read = visitsRead;
    return {
      isVisited: () => false, howOf: () => null, insideOf: (id: number) => (id === ITALY ? { names: NAMES, of: 20 } : null), waits: () => false,
      toggleVisited: (id: number) => toggleVisited(id, read), narrowTo: () => {}, canToggle: true,
    };
  },
}));
const NAMES = ['Toscana'];
vi.mock('../hooks/usePlaceSides', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/usePlaceSides')>()), usePlaceSides: () => ({ askedOn: () => [], answerSides: () => {} }),
}));
vi.mock('../hooks/useVisitedExperiences', () => ({ useVisitWritePending: () => false }));
vi.mock('../hooks/useKindCounts', () => ({ useKindCounts: () => null }));
const drawn = vi.hoisted(() => new Map<string, number>());
vi.mock('./shared/lazyVisitTrips', () => ({
  LazyVisitDateLine: ({ at }: { at: string }) => { drawn.set(at, (drawn.get(at) ?? 0) + 1); return null; }, LazyTripsSection: () => null,
}));

import { RegionHoverProvider } from '../hooks/useRegionHover';
import { RegionList } from './RegionList';

const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.tagName === 'LI' ? 48 : 480; } });
});
afterAll(() => { if (real) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', real); });

it('draws the rows that come and none of those already there, and still ticks by the latest answer', async () => {
  render(<QueryClientProvider client={new QueryClient()}><RegionHoverProvider><RegionList /></RegionHoverProvider></QueryClientProvider>);
  await screen.findByText('Country 0');
  const before = new Map(drawn);
  const list = screen.getByRole('list').parentElement!;
  visitsRead = 'loaded';
  act(() => {
    list.scrollTop = 48 * 4;
    fireEvent.scroll(list);
  });
  expect(screen.getByText('Country 22')).toBeInTheDocument();
  expect(drawn.size).toBeGreaterThan(before.size);
  expect([...before].filter(([row, times]) => drawn.get(row) !== times)).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: /here: Country 5$/ }));
  expect(toggleVisited).toHaveBeenCalledWith(COUNTRIES[5].id, 'loaded');
});

it('marks the row pointed at the way the measuring runner looks for it (`frontend/perf/useScenarios.mjs`)', async () => {
  const { container } = render(<QueryClientProvider client={new QueryClient()}><RegionHoverProvider><RegionList /></RegionHoverProvider></QueryClientProvider>);
  fireEvent.mouseOver(await screen.findByText('Country 3'));
  expect(container.querySelector('[data-region-index="3"] [data-lit]')).not.toBeNull();
  expect(container.querySelectorAll('[data-lit]')).toHaveLength(1);
});
