/**
 * A part's Wikidata item corrected on its own card (#1944), on the case that
 * asked for it: the Praetorium of Cologne (1631-076), whose reference led to
 * the Roman colony (Q23048) and showed a church's photograph, given its own
 * item (Q111511952) instead.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({
  fetchPartItems: vi.fn(),
  previewPartItem: vi.fn(),
  setPartItem: vi.fn(),
  releasePartItem: vi.fn(),
}));
import { fetchPartItems, previewPartItem, releasePartItem, setPartItem } from '../../api/curation';
import { PartItemEditor } from './PartItemEditor';

const PRAETORIUM = 38596;
const RECORD = 118333;
const COLONY_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Kapitol%20K%C3%B6ln%20front1.jpg';
const SHOWN = {
  name: 'Köln-Praetorium',
  imageUrl: COLONY_PICTURE,
  imageCredit: { author: 'A photographer', license: 'CC BY-SA 4.0', needsCredit: true } as never,
  subtitle: 'Roman colony, today Cologne in Germany',
  wikipediaUrl: 'https://en.wikipedia.org/wiki/Colonia_Claudia_Ara_Agrippinensium',
  website: 'https://colony.example/',
};
const record = (over = {}) => ({
  recordId: RECORD, siteId: 1631, siteName: 'Frontiers of the Roman Empire – The Lower German Limes', ref: '1631-076',
  item: 'Q23048', chosen: false, holds: [], otherChoice: null, ...over,
});

function renderEditor() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PartItemEditor experienceId={PRAETORIUM} shown={SHOWN} /></QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(fetchPartItems).mockReset().mockResolvedValue({ experienceId: PRAETORIUM, keeps: [], records: [record()] });
  vi.mocked(previewPartItem).mockReset();
  vi.mocked(setPartItem).mockReset();
  vi.mocked(releasePartItem).mockReset();
});

describe('PartItemEditor', () => {
  it("warns where the part's item holds another part of its site, and not where it holds none", async () => {
    renderEditor();
    expect(await screen.findByText('Wikidata item')).toBeInTheDocument();
    expect(screen.queryByText(/holds another part of this site/)).toBeNull();
    cleanup();
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: PRAETORIUM, keeps: [], records: [record({ holds: [{ ref: '1631-077', name: 'Köln-Deutz' }] })],
    });
    renderEditor();
    expect(await screen.findByText('This item holds another part of this site, Köln-Deutz (1631-077). It may name more than this part.'))
      .toBeInTheDocument();
  });

  it('draws nothing for a place that is no part', async () => {
    vi.mocked(fetchPartItems).mockResolvedValue({ experienceId: PRAETORIUM, keeps: [], records: [] });
    renderEditor();
    await waitFor(() => expect(fetchPartItems).toHaveBeenCalled());
    expect(screen.queryByText('Wikidata item')).toBeNull();
  });

  it('says a failed read of the part’s items and reads them again on Try again', async () => {
    vi.mocked(fetchPartItems).mockRejectedValueOnce(new Error('Server unavailable'));
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Wikidata item')).toBeInTheDocument();
    expect(screen.queryByText(/Could not read this part’s items/)).toBeNull();
  });

  it('gives the part another item, showing now and after, and saves it against the item shown', async () => {
    vi.mocked(previewPartItem).mockResolvedValue({
      item: 'Q111511952', label: 'Praetorium', description: null,
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Praetorium%20K%C3%B6ln-7138.jpg',
      imageCredit: { author: 'Another photographer', license: 'CC BY-SA 4.0', needsCredit: true } as never,
      articleUrl: null, websiteUrl: 'https://praetorium.example/', metres: 85, heldBy: null,
    });
    vi.mocked(setPartItem).mockResolvedValue({ recordId: RECORD, item: 'Q111511952', was: 'Q23048', fields: ['image_url', 'subtitle', 'metadata.wikipediaUrl', 'metadata.website'] });
    renderEditor();

    fireEvent.click(await screen.findByText('Give this part another item'));
    expect(screen.getByRole('heading', { name: 'Which Wikidata item is this part?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Wikidata item'), { target: { value: 'q111511952' } });

    expect(await screen.findByText('85 m from the part’s point on the World Heritage List')).toBeInTheDocument();
    expect(previewPartItem).toHaveBeenCalledWith(PRAETORIUM, RECORD, 'Q111511952');
    // The old item's subtitle and article do not stay beside the new item's picture.
    const table = screen.getByRole('table');
    expect(within(table).getByText('Roman colony, today Cologne in Germany')).toBeInTheDocument();
    // The item's description is read in English only; its article in any language, so none is none in any.
    expect(within(table).getByText('none in English')).toBeInTheDocument();
    const articleRow = within(table).getByText('Wikipedia').closest('tr') as HTMLElement;
    expect(within(articleRow).getAllByRole('cell')[2]).toHaveTextContent(/^none$/);
    const siteRow = within(table).getByText('Official website').closest('tr') as HTMLElement;
    expect(within(siteRow).getAllByRole('cell').slice(1).map(cell => cell.textContent)).toEqual(['https://colony.example/', 'https://praetorium.example/']);
    expect(screen.getByText('Kept as your choice: the next run does not put Q23048 back.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save: this part is Q111511952' }));
    await waitFor(() => expect(setPartItem).toHaveBeenCalledWith(PRAETORIUM, RECORD, { item: 'Q111511952', shown: 'Q23048' }));
  });

  it('refuses an item another place already is, naming it', async () => {
    vi.mocked(previewPartItem).mockResolvedValue({
      item: 'Q4176', label: 'Cologne Cathedral', description: 'cathedral in Cologne, Germany',
      imageUrl: null, imageCredit: null, articleUrl: null, websiteUrl: null, metres: 120, heldBy: { id: 501, name: 'Cologne Cathedral' },
    });
    renderEditor();

    fireEvent.click(await screen.findByText('Give this part another item'));
    fireEvent.change(screen.getByLabelText('Wikidata item'), { target: { value: 'Q4176' } });
    expect(await screen.findByText(/Q4176 is already Cologne Cathedral/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save: this part is Q4176' })).toBeDisabled();
  });

  it('keeps a field a curator edited or the part’s own kind filled, and says which in the after column', async () => {
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: PRAETORIUM,
      keeps: [{ field: 'subtitle', because: 'curator' }, { field: 'image_url', because: 'kind' }, { field: 'metadata.website', because: 'curator' }],
      records: [record()],
    });
    renderEditor();

    fireEvent.click(await screen.findByText('Take it off this part'));
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('stays')).toHaveLength(3);
    expect(within(table).getAllByText('Edited by a curator')).toHaveLength(2);
    expect(within(table).getByText('Kept: this place has a kind of its own')).toBeInTheDocument();
  });

  it('clears a refusal once the curator opens another step', async () => {
    vi.mocked(setPartItem).mockRejectedValue(new Error('This part now holds a different item than the one shown — reload to see it'));
    renderEditor();
    fireEvent.click(await screen.findByText('Take it off this part'));
    fireEvent.click(screen.getByRole('button', { name: 'Save: take Q23048 off' }));
    expect(await screen.findByText(/holds a different item/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/holds a different item/)).toBeNull();
  });

  it('takes the item off, and hands a curator’s choice back to the run', async () => {
    vi.mocked(setPartItem).mockResolvedValue({ recordId: RECORD, item: null, was: 'Q23048', fields: ['image_url'] });
    renderEditor();
    fireEvent.click(await screen.findByText('Take it off this part'));
    expect(screen.getByRole('heading', { name: 'Take Q23048 off this part?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save: take Q23048 off' }));
    await waitFor(() => expect(setPartItem).toHaveBeenCalledWith(PRAETORIUM, RECORD, { item: null, shown: 'Q23048' }));
  });

  it('offers the way back only on a curator’s choice', async () => {
    vi.mocked(fetchPartItems).mockResolvedValue({ experienceId: PRAETORIUM, keeps: [], records: [record({ item: null, chosen: true })] });
    vi.mocked(releasePartItem).mockResolvedValue({ recordId: RECORD, item: null, was: null, fields: [] });
    renderEditor();

    expect(await screen.findByText('Give this part an item')).toBeInTheDocument();
    expect(screen.queryByText('Take it off this part')).toBeNull();
    fireEvent.click(screen.getByText('Let the run decide again'));
    fireEvent.click(screen.getByRole('button', { name: 'Save: let the run decide' }));
    await waitFor(() => expect(releasePartItem).toHaveBeenCalledWith(PRAETORIUM, RECORD, null));
  });

  it('says the part takes the item chosen in another site on a release while that choice stands', async () => {
    vi.mocked(fetchPartItems).mockResolvedValue({
      experienceId: PRAETORIUM, keeps: [],
      records: [record({ chosen: true, otherChoice: { siteName: 'Frontiers of the Roman Empire – The Danube Limes', item: 'Q2001' } })],
    });
    renderEditor();
    fireEvent.click(await screen.findByText('Let the run decide again'));
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('Q2001’s, chosen in Frontiers of the Roman Empire – The Danube Limes')).toHaveLength(4);
    expect(screen.getByText(/The part shows what a curator chose for it in Frontiers of the Roman Empire – The Danube Limes/)).toBeInTheDocument();
  });
});
