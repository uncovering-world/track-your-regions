/**
 * What the navigation pane's search offers, and what one click does (#592).
 *
 * The rule under test is the one the maintainer settled when the feature was
 * planned: the search answers about the whole catalogue, and a row is a link
 * only where the world view already open places the object. Everything else is
 * still an answer — shown, and saying why it cannot be opened — because a
 * catalogue that holds the Great Barrier Reef must not report "no results" for
 * it.
 *
 * The address is written through the real `useAppAddress` and read back off the
 * router, so what these assert is the URL a visitor would actually land on,
 * slugs included.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';

const { navState, mockSearchExperiences, mockSearchRegions, mockSearchDivisions } = vi.hoisted(() => ({
  navState: {
    selectedWorldView: { id: 5, name: 'Administrative', isDefault: false },
    isCustomWorldView: true,
    setSelectedDivision: vi.fn(),
    setSelectedRegion: vi.fn(),
  },
  mockSearchExperiences: vi.fn(),
  mockSearchRegions: vi.fn(),
  mockSearchDivisions: vi.fn(),
}));

vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => navState }));
vi.mock('../api', () => ({
  searchRegions: mockSearchRegions,
  searchDivisions: mockSearchDivisions,
}));
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return { ...actual, searchExperiences: mockSearchExperiences };
});

import { Search } from './Search';

/** The Rijksmuseum's own chain, as the read returns it: smallest place first. */
const RIJKSMUSEUM = {
  id: 6198,
  name: 'Rijksmuseum',
  description: null,
  type: null,
  kind_id: 2,
  kind_name: 'Art Museums',
  leaf_region_names: ['Noord-Holland'],
  image_url: null,
  longitude: 4.88,
  latitude: 52.36,
  relevance: 1,
  regions: [
    { id: 7100, name: 'Noord-Holland', world_view_id: 5, world_view_name: 'Administrative' },
    { id: 7091, name: 'Netherlands', world_view_id: 5, world_view_name: 'Administrative' },
    { id: 6737, name: 'Europe', world_view_id: 5, world_view_name: 'Administrative' },
  ],
};

/** Placed, but not in the world view the reader is in. */
const ALHAMBRA = {
  ...RIJKSMUSEUM,
  id: 411,
  name: 'Alhambra',
  kind_name: 'World Heritage Sites',
  leaf_region_names: ['Andalucía'],
  regions: [
    { id: 8001, name: 'Andalusia', world_view_id: 2, world_view_name: 'Wikivoyage Regions' },
  ],
};

/** Placed nowhere: the matcher gap (#469, #470), not a gap in the catalogue. */
const GREAT_BARRIER_REEF = {
  ...RIJKSMUSEUM,
  id: 412,
  name: 'Great Barrier Reef',
  kind_name: 'World Heritage Sites',
  leaf_region_names: ['New South Wales'],
  regions: [],
};

function Address() {
  const location = useLocation();
  return <div data-testid="address">{`${location.pathname}${location.search}`}</div>;
}

function renderSearch() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={['/wv/5']}>
      <QueryClientProvider client={client}>
        <Search />
        <Address />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

async function type(text: string) {
  fireEvent.change(screen.getByPlaceholderText('Find a region or a place'), {
    target: { value: text },
  });
}

const address = () => screen.getByTestId('address').textContent;

describe('the navigation pane search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navState.selectedWorldView = { id: 5, name: 'Administrative', isDefault: false };
    navState.isCustomWorldView = true;
    mockSearchRegions.mockResolvedValue([]);
    mockSearchDivisions.mockResolvedValue([]);
    mockSearchExperiences.mockResolvedValue({ query: '', results: [], total: 0 });
  });

  it('opens a result at the smallest region of the world view the reader is in', async () => {
    mockSearchExperiences.mockResolvedValue({
      query: 'rijks', results: [RIJKSMUSEUM], total: 1,
    });
    renderSearch();
    await type('rijks');

    const row = await screen.findByRole('option', { name: /Rijksmuseum/ });
    fireEvent.click(row);

    // Noord-Holland, not Europe: the object hangs on the whole chain, and the
    // smallest of them is the one that frames it rather than the continent.
    expect(address()).toBe('/wv/5/r/7100-noord-holland/e/6198-rijksmuseum');
  });

  it('says where a result is by its region, never by a country name (#1579)', async () => {
    mockSearchExperiences.mockResolvedValue({ query: 'rijks', results: [RIJKSMUSEUM], total: 1 });
    renderSearch();
    await type('rijks');

    expect(await screen.findByText('Art Museums in Noord-Holland')).toBeTruthy();
    expect(screen.queryByText(/Netherlands/)).toBeNull();
  });

  it('shows an object this world view does not place, without offering a link to it', async () => {
    mockSearchExperiences.mockResolvedValue({ query: 'alh', results: [ALHAMBRA], total: 1 });
    renderSearch();
    await type('alh');

    expect(await screen.findByText(/not in this world view/)).toBeTruthy();
    // The search never moves anyone between world views: the lens is the
    // reader's choice, and a result is not a reason to change it.
    expect(screen.getByRole('option', { name: /Alhambra/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows an object no world view places at all, and says that is what happened', async () => {
    mockSearchExperiences.mockResolvedValue({
      query: 'great', results: [GREAT_BARRIER_REEF], total: 1,
    });
    renderSearch();
    await type('great');

    expect(await screen.findByText(/not on a map yet/)).toBeTruthy();
    expect(screen.getByRole('option', { name: /Great Barrier Reef/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('answers about regions and experiences at once, each under its own heading', async () => {
    mockSearchRegions.mockResolvedValue([
      { id: 7091, name: 'Netherlands', path: 'Europe > Netherlands' },
    ]);
    mockSearchExperiences.mockResolvedValue({
      query: 'nether', results: [RIJKSMUSEUM], total: 1,
    });
    renderSearch();
    await type('nether');

    expect(await screen.findByText('Regions')).toBeTruthy();
    expect(screen.getByText('Places')).toBeTruthy();
  });

  it('puts a place that bears the typed name above regions only spelt like it, and the arrows follow (#3882)', async () => {
    mockSearchRegions.mockResolvedValue([{ id: 7001, name: 'Al Qahirah', path: 'Africa > Egypt > Al Qahirah' }]);
    mockSearchExperiences.mockResolvedValue({ query: 'al-hirah', results: [{ ...RIJKSMUSEUM, id: 9, name: 'Al-Hirah', bears_name: true }], total: 1 });
    renderSearch();
    await type('al-hirah');

    const rows = await screen.findAllByRole('option');
    expect(rows.map(row => row.textContent)).toEqual([expect.stringContaining('Al-Hirah'), expect.stringContaining('Al Qahirah')]);
    expect(screen.getAllByRole('group').map(group => group.getAttribute('aria-labelledby') && document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(['Places', 'Regions with a similar name']);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Al-Hirah');
  });

  it('shows the list once both answers are there, so no row moves under the pointer', async () => {
    let answer!: (value: unknown) => void;
    mockSearchRegions.mockResolvedValue([{ id: 7091, name: 'Netherlands', path: 'Europe > Netherlands' }]);
    mockSearchExperiences.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderSearch();
    await type('nether');
    await screen.findByRole('progressbar');
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('option')).toBeNull();

    await act(async () => { answer({ query: 'nether', results: [RIJKSMUSEUM], total: 1 }); });
    expect(await screen.findAllByRole('option')).toHaveLength(2);
  });

  it('says nothing found only when neither half found anything', async () => {
    renderSearch();
    await type('zzzz');

    expect(await screen.findByText('No results found')).toBeTruthy();
  });

  it('asks nothing of the API for a single character', async () => {
    renderSearch();
    await type('r');

    // Waited past the debounce deliberately. The assertion is that nothing was
    // sent, and at t=0 nothing has been sent whatever the minimum length is —
    // `useDebouncedValue` publishes at 300 ms, so asserting before that would
    // pass with `MIN_QUERY` removed altogether. Inside `act` because the
    // debounce publishing is a state update.
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 400));
    });
    expect(mockSearchExperiences).not.toHaveBeenCalled();
    expect(mockSearchRegions).not.toHaveBeenCalled();
  });

  it('leaves the reader where they are while the default world view is open', async () => {
    // The default world view owns no regions — its map is the administrative
    // tree — so an address under it names no region and nothing is openable.
    navState.selectedWorldView = { id: 1, name: 'GADM', isDefault: true };
    navState.isCustomWorldView = false;
    mockSearchExperiences.mockResolvedValue({
      query: 'rijks', results: [RIJKSMUSEUM], total: 1,
    });
    renderSearch();
    await type('rijks');

    expect(await screen.findByText(/not in this world view/)).toBeTruthy();
    expect(screen.getByRole('option', { name: /Rijksmuseum/ })).toHaveAttribute('aria-disabled', 'true');
    // Still told apart from a same-named place: by the smallest region a world view gives it (#1579).
    expect(screen.getByText('Art Museums in Noord-Holland')).toBeTruthy();
  });

  describe('from the keyboard (#3851)', () => {
    const box = () => screen.getByRole('combobox', { name: 'Find a region or a place' });
    const press = (key: string) => fireEvent.keyDown(box(), { key });
    const markedRow = () => screen.queryByRole('option', { selected: true })?.textContent ?? null;

    async function search() {
      mockSearchRegions.mockResolvedValue([{ id: 7091, name: 'Netherlands', path: 'Europe > Netherlands' }]);
      mockSearchExperiences.mockResolvedValue({ query: 'ne', results: [GREAT_BARRIER_REEF, RIJKSMUSEUM], total: 2 });
      renderSearch();
      await type('ne');
      await screen.findByText('3 results');
    }

    it('moves a mark over regions and places together, round the ends, and leaves the focus in the box', async () => {
      await search();
      expect(markedRow()).toBeNull();
      press('ArrowDown');
      expect(markedRow()).toContain('Netherlands');
      expect(box()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { selected: true }).id);
      press('ArrowDown');
      press('ArrowDown');
      expect(markedRow()).toContain('Rijksmuseum');
      press('ArrowDown');
      expect(markedRow()).toContain('Netherlands');
      press('ArrowUp');
      expect(markedRow()).toContain('Rijksmuseum');
    });

    it('opens the marked place on Enter, and empties the box', async () => {
      await search();
      press('ArrowUp');
      press('Enter');
      expect(address()).toBe('/wv/5/r/7100-noord-holland/e/6198-rijksmuseum');
      expect(box()).toHaveValue('');
      expect(screen.queryByRole('listbox')).toBeNull();
      // Nothing is on screen to close, so the key is left to whoever else waits for it. fireEvent is false where it was taken.
      expect(press('Escape')).toBe(true);
    });

    it('stops on a place that opens nowhere, for its reason, and Enter does nothing there', async () => {
      await search();
      press('ArrowDown');
      press('ArrowDown');
      expect(markedRow()).toContain('not on a map yet');
      press('Enter');
      expect(address()).toBe('/wv/5');
      expect(screen.getByRole('listbox')).toBeTruthy();
    });

    it('does nothing on Enter while no row is marked', async () => {
      await search();
      press('Enter');
      expect(address()).toBe('/wv/5');
    });

    it('closes on Escape with the words left, and an arrow opens it again', async () => {
      await search();
      press('Escape');
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(box()).toHaveValue('ne');
      expect(box()).toHaveAttribute('aria-expanded', 'false');
      press('ArrowDown');
      expect(markedRow()).toContain('Netherlands');
    });

    it('closes on a press elsewhere and when the focus goes on, not when a phone puts its keyboard away', async () => {
      await search();
      fireEvent.blur(box(), { relatedTarget: null });
      expect(screen.getByRole('listbox')).toBeTruthy();
      fireEvent.pointerDown(screen.getByTestId('address'));
      expect(screen.queryByRole('listbox')).toBeNull();
      fireEvent.click(box());
      fireEvent.blur(box(), { relatedTarget: document.body });
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('says where a region lies without repeating its name', async () => {
      await search();
      expect(screen.getByText('Europe')).toBeTruthy();
      expect(screen.queryByText('Europe > Netherlands')).toBeNull();
    });
  });
});
