/** A curator adds a work to the place their dialog is open on (#3741). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addWork, fetchWorkItemFacts, searchWorksToAdd } from '../../api/addWork';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { AddWork } from './AddWork';

vi.mock('../../api/addWork', () => ({ addWork: vi.fn(), fetchWorkItemFacts: vi.fn(), searchWorksToAdd: vi.fn() }));
vi.mock('../../hooks/useDebouncedValue', () => ({ useDebouncedValue: vi.fn(<T,>(value: T) => value) }));

const CAIRO = 77;
const NEFERTITI = { treasureId: 5, name: 'Head of Nefertiti', type: 'bust', makers: ['Thutmose'], item: 'Q1', shownAt: ['Neues Museum'], here: false };
const FACTS = {
  item: 'Q2', name: 'Rahotep and Nofret', type: 'statue', makers: [], attributedMakers: [], made: null, imageUrl: null, imageCredit: null,
};

function open(words: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  render(
    <QueryClientProvider client={client}>
      <AddWork placeId={CAIRO} placeName="Egyptian Museum" regionId={3} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add a work' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Work' }), { target: { value: words } });
  return client;
}
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  vi.mocked(addWork).mockReset().mockResolvedValue({ treasureId: 9, name: 'Rahotep and Nofret' });
  vi.mocked(fetchWorkItemFacts).mockReset().mockResolvedValue(FACTS);
  vi.mocked(searchWorksToAdd).mockReset().mockResolvedValue({
    held: [NEFERTITI, { ...NEFERTITI, treasureId: 6, name: 'Narmer Palette', type: 'palette', here: true }],
    items: [{ item: 'Q2', label: 'Rahotep and Nofret', description: 'statues in Cairo', notWork: null }],
  });
});

describe('AddWork', () => {
  it('adds a work the catalogue holds as it is, and says where it is shown now', async () => {
    open('ne');
    expect(await screen.findByText('bust by Thutmose · at Neues Museum')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add here: Narmer Palette' })).toBeNull();
    await press('Add here: Head of Nefertiti');
    await waitFor(() => expect(addWork).toHaveBeenCalledWith(CAIRO, { treasureId: 5 }));
    expect(await screen.findByText(/is on this place.s page now/)).toHaveTextContent('Head of Nefertiti');
  });

  it("sends a work from Wikidata with only what the curator changed", async () => {
    open('rahotep');
    await press('Choose: Rahotep and Nofret, statues in Cairo');
    fireEvent.change(await screen.findByDisplayValue('Rahotep and Nofret'), { target: { value: 'Statues of Rahotep and Nofret' } });
    await press('Add to Egyptian Museum');
    await waitFor(() => expect(addWork).toHaveBeenCalledWith(CAIRO, { item: 'Q2', name: 'Statues of Rahotep and Nofret' }));
  });

  it('sends the item alone where nothing was changed', async () => {
    open('rahotep');
    await press('Choose: Rahotep and Nofret, statues in Cairo');
    await press('Add to Egyptian Museum');
    await waitFor(() => expect(addWork).toHaveBeenCalledWith(CAIRO, { item: 'Q2' }));
  });

  it('types a work in under the words searched for, and needs a title', async () => {
    open('A stone nobody knows');
    await press('Type it in');
    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Add to Egyptian Museum' })).toBeDisabled();
    fireEvent.change(title, { target: { value: 'A stone' } });
    await press('Add to Egyptian Museum');
    await waitFor(() => expect(addWork).toHaveBeenCalledWith(CAIRO, { name: 'A stone' }));
  });

  it.each([['living', 'A person or an animal, not a work'], ['namesakes', 'A list of namesakes, not a work'],
    ['body', 'A museum, a company or a band, not a work']] as const)('says why an entry named by a link cannot be added, and offers no button: %s', async (notWork, words) => {
    vi.mocked(searchWorksToAdd).mockResolvedValue({ held: [], items: [{ item: 'Q746710', label: 'Prince Rahotep', description: 'prince of Ancient Egypt', notWork }] });
    open('Q746710');
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Choose/ })).toBeNull();
  });

  it('takes the words as they stand, not as they were last searched for', async () => {
    vi.mocked(useDebouncedValue).mockReturnValue('Stone');
    open('Stone figure');
    await press('Type it in');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Stone figure');
    vi.mocked(useDebouncedValue).mockImplementation((value) => value);
  });

  it('says that Wikidata did not answer, and keeps the form when the server refuses', async () => {
    vi.mocked(searchWorksToAdd).mockResolvedValue({ held: [], items: null });
    vi.mocked(addWork).mockRejectedValue(new Error('This work is already here'));
    open('a stone');
    expect(await screen.findByText(/Wikidata did not answer/)).toBeInTheDocument();
    await press('Type it in');
    await press('Add to Egyptian Museum');
    expect(await screen.findByText(/already here/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('a stone');
    await press('Back');
    expect(screen.queryByText(/already here/)).toBeNull();
  });

  it('hands the focus on at every step, and goes back to what was found', async () => {
    open('rahotep');
    expect(await screen.findByText('3 found.')).toHaveAttribute('role', 'status');
    await press('Choose: Rahotep and Nofret, statues in Cairo');
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveFocus();
    await press('Back');
    expect(screen.getByRole('textbox', { name: 'Work' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Work' })).toHaveValue('rahotep');
    await press('Add here: Head of Nefertiti');
    expect(await screen.findByRole('button', { name: 'Add another work' })).toHaveFocus();
    await press('Add another work');
    expect(screen.getByRole('textbox', { name: 'Work' })).toHaveValue('');
  });

  it('claims nothing the curator left alone when Wikidata is read again behind the form', async () => {
    const client = open('rahotep');
    await press('Choose: Rahotep and Nofret, statues in Cairo');
    await screen.findByRole('textbox', { name: 'Title' });
    vi.mocked(fetchWorkItemFacts).mockResolvedValue({ ...FACTS, name: 'Statues of Rahotep' });
    await act(() => client.refetchQueries({ queryKey: ['work-to-add', CAIRO, 'item', 'Q2'] }));
    await press('Add to Egyptian Museum');
    await waitFor(() => expect(addWork).toHaveBeenCalledWith(CAIRO, { item: 'Q2' }));
  });

  it('asks again for the same words once a work is added', async () => {
    open('ne');
    await press('Add here: Head of Nefertiti');
    await press('Add another work');
    fireEvent.change(screen.getByRole('textbox', { name: 'Work' }), { target: { value: 'ne' } });
    await waitFor(() => expect(searchWorksToAdd).toHaveBeenCalledTimes(2));
  });
});
