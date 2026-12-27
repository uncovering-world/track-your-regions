/**
 * A place's identifiers in its curation dialog (#1896): what each row says,
 * where it links, and what a curator's click sends.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceIdentifier } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';

vi.mock('../../api/curation', () => ({
  fetchPlaceIdentifiers: vi.fn(),
  settlePlaceIdentifier: vi.fn(),
  fetchPartItems: vi.fn(),
  previewPartItem: vi.fn(),
  setPartItem: vi.fn(),
  releasePartItem: vi.fn(),
}));
import { fetchPartItems, fetchPlaceIdentifiers, settlePlaceIdentifier } from '../../api/curation';
import { PlaceIdentifiers, identifierHref } from './PlaceIdentifiers';

const BELEM_PART = 40369;
const SHOWN = { name: 'Jerónimos Monastery', imageUrl: null, imageCredit: null, subtitle: null, wikipediaUrl: null, website: null };

const row = (over: Partial<PlaceIdentifier> = {}): PlaceIdentifier => ({
  scheme: 'wikidata', value: 'Q215003', identifies: false, claimsIdentity: true, basis: ['component-item'],
  verdict: null, note: null, others: [{ id: 40590, name: 'Belém Tower', identifies: false }], ...over,
});

function renderWith(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(fetchPlaceIdentifiers).mockReset();
  vi.mocked(settlePlaceIdentifier).mockReset();
  vi.mocked(fetchPartItems).mockReset().mockResolvedValue({ experienceId: BELEM_PART, keeps: [], records: [] });
});

describe('PlaceIdentifiers', () => {
  it('links an identifier to the page that names it', () => {
    expect(identifierHref('wikidata', 'Q215003')).toBe('https://www.wikidata.org/wiki/Q215003');
    // A component's reference opens its site's page: the Centre has no page per component.
    expect(identifierHref('whc', '263-001')).toBe('https://whc.unesco.org/en/list/263');
    expect(identifierHref('osm', 'way/123')).toBe('https://www.openstreetmap.org/way/123');
    expect(identifierHref('osm', 'nope')).toBeNull();
  });

  it('says who else claims a value, and that two places that are one thing are merged', async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({ experienceId: BELEM_PART, identifiers: [row()] });
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);

    expect(await screen.findByText('also claimed by another place')).toBeInTheDocument();
    expect(screen.getByText(/Also held by Belém Tower \(#40590\)/)).toBeInTheDocument();
    expect(screen.getByText(/merged, not corrected here/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Q215003' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q215003');
  });

  it("sends the curator's word with its note", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ identifies: true, others: [] })],
    });
    vi.mocked(settlePlaceIdentifier).mockResolvedValue({
      experienceId: BELEM_PART, scheme: 'wikidata', value: 'Q215003', verdict: 'removed', identifies: false,
    });
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);
    await screen.findByText('identifies this place');

    // No word stands yet, so there is nothing to take back.
    expect(screen.queryByText('Let the sources decide')).toBeNull();
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Names the square, not the tower' } });
    fireEvent.click(screen.getByText('Take it off this place'));

    await waitFor(() => expect(settlePlaceIdentifier).toHaveBeenCalledWith(BELEM_PART, {
      scheme: 'wikidata', value: 'Q215003', verdict: 'removed', note: 'Names the square, not the tower',
    }));
    // The part's records are read again: a word on its item settles the editor's warning (#1944).
    await waitFor(() => expect(fetchPartItems).toHaveBeenCalledTimes(2));
  });

  it("leaves naming or taking off a part's own item to the editor above, and keeps the word that it only refers", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ identifies: true, others: [] })],
    });
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: BELEM_PART, keeps: [],
      records: [{ recordId: 7, siteId: 263, siteName: 'Monastery of the Hieronymites', ref: '263-001', item: 'Q215003', chosen: false, holds: [], otherChoice: null }],
    });
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);

    expect(await screen.findByText('This part’s item. Give it another or take it off above, where its picture follows.')).toBeInTheDocument();
    expect(screen.queryByText('Take it off this place')).toBeNull();
    // Parts far apart sharing one item rightly: the catalogue check is settled by this word.
    expect(screen.getByText('It only refers to this place')).toBeInTheDocument();
    expect(screen.getByText('Take it off this part')).toBeInTheDocument();
  });

  it("keeps the take-off word away from a part's item once a curator said it only refers", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ identifies: false, verdict: 'refers', basis: ['component-item', 'curator'], others: [] })],
    });
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: BELEM_PART, keeps: [],
      records: [{ recordId: 7, siteId: 263, siteName: 'Monastery of the Hieronymites', ref: '263-001', item: 'Q215003', chosen: false, holds: [], otherChoice: null }],
    });
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);

    expect(await screen.findByText('Let the sources decide')).toBeInTheDocument();
    expect(screen.queryByText('Take it off this place')).toBeNull();
  });

  it("keeps the take-off word away while a part's records are read again after a change", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ value: 'Q2', identifies: true, others: [] })],
    });
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: BELEM_PART, keeps: [],
      records: [{ recordId: 7, siteId: 263, siteName: 'Monastery of the Hieronymites', ref: '263-001', item: 'Q1', chosen: true, holds: [], otherChoice: null }],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} /></QueryClientProvider>);
    // Q2 is not the part's record's item, so it is a place's identifier like any other.
    expect(await screen.findByText('Take it off this place')).toBeInTheDocument();

    // The records are read again, as after the editor named Q2: until they answer, Q2 may be the part's item.
    vi.mocked(fetchPartItems).mockReturnValue(new Promise(() => {}));
    void client.invalidateQueries({ queryKey: queryKeys.experience.partItems(BELEM_PART) });
    await waitFor(() => expect(screen.queryByText('Take it off this place')).toBeNull());
  });

  it("offers to read the place again where its own read failed, as the part's item cannot be changed without it", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ identifies: true, others: [] })],
    });
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: BELEM_PART, keeps: [],
      records: [{ recordId: 7, siteId: 263, siteName: 'Monastery of the Hieronymites', ref: '263-001', item: 'Q215003', chosen: false, holds: [], otherChoice: null }],
    });
    const retryShown = vi.fn();
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={null} retryShown={retryShown} />);

    expect(await screen.findByText(/This place could not be read, so its part.s item cannot be changed here\./)).toBeInTheDocument();
    expect(screen.queryByText('Take it off this place')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retryShown).toHaveBeenCalled();
  });

  it("offers no word that would leave a part's picture while its records are still read", async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART, identifiers: [row({ identifies: true, others: [] })],
    });
    vi.mocked(fetchPartItems).mockReturnValue(new Promise(() => {}));
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);

    expect(await screen.findByText('It only refers to this place')).toBeInTheDocument();
    expect(screen.queryByText('Take it off this place')).toBeNull();
  });

  it('offers the way back once a word stands, and the add form only when asked', async () => {
    vi.mocked(fetchPlaceIdentifiers).mockResolvedValue({
      experienceId: BELEM_PART,
      identifiers: [row({ verdict: 'removed', identifies: false, claimsIdentity: false, basis: [], others: [] })],
    });
    renderWith(<PlaceIdentifiers experienceId={BELEM_PART} shown={SHOWN} />);

    expect(await screen.findByText('taken off')).toBeInTheDocument();
    expect(screen.getByText('Let the sources decide')).toBeInTheDocument();
    // The scheme select stands beside the dialog's own only once a curator asks for it.
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByText('Name an identifier the sources missed'));
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });
});
