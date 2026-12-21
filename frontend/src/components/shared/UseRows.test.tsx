/**
 * A place's uses in the Dates section (#3133): the Mosque-Cathedral of
 * Córdoba gets "a mosque from 786 until 1236" from one button that says so,
 * among the types of its kinds alone; the form says the card's dates do not
 * show a use over before 1900. A use is changed and taken off by its key,
 * and one that ended on a day not known reads "from 1920" and stays ended.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceUses } from '../../api/uses';

vi.mock('../../api/uses', () => ({ fetchUses: vi.fn(), changeUse: vi.fn() }));

import { changeUse, fetchUses } from '../../api/uses';
import { UseRows } from './UseRows';

const mockedRead = vi.mocked(fetchUses);
const mockedChange = vi.mocked(changeUse);
const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const CHOICES = [{ value: 'church', label: 'Church' }, { value: 'cathedral', label: 'Cathedral' }, { value: 'mosque', label: 'Mosque' }];

function show(data: PlaceUses) {
  mockedRead.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UseRows experienceId={5} name="Mosque-Cathedral of Córdoba" onAnswered={() => {}} />
    </QueryClientProvider>,
  );
}

function pick(label: string, option: string | RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

beforeEach(() => {
  mockedRead.mockReset();
  mockedChange.mockReset().mockResolvedValue({ experienceId: 5 });
});

describe("a place's uses in the Dates section (#3133)", () => {
  it('adds a mosque from 786 until 1236 among the types of its kinds, and says readers do not see a use over before 1900', async () => {
    show({ uses: [], source: null, choices: CHOICES });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'What it was' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Church', 'Cathedral', 'Mosque']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Mosque' }));
    const [from, until] = within(dialog).getAllByLabelText('Year');
    fireEvent.change(from, { target: { value: '786' } });
    fireEvent.change(until, { target: { value: '1236' } });
    expect(within(dialog).getByText(/The card's dates show uses held since 1900, so readers do not see this one\./)).toBeInTheDocument();
    pick('How do you know?', /history says so/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: a mosque from 786 until 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'add', what: 'mosque', from: { year: 786, month: null, day: null }, until: { year: 1236, month: null, day: null }, ended: true, reasonCode: 'place-history',
    }));
  });

  it('adds a cathedral still in use, which the card shows', async () => {
    show({ uses: [], source: null, choices: CHOICES });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    pick('What it was', 'Cathedral');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '1236' } });
    pick('Until', 'Still in use');
    expect(screen.getByText(/Readers see it in the card's dates\. Its lists do not change\./)).toBeInTheDocument();
    pick('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a cathedral since 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, expect.objectContaining({ act: 'add', what: 'cathedral', until: null, ended: false })));
  });

  it('says readers do not see a church from 1850 that ended on a day not known, as the dates line reads it', async () => {
    show({ uses: [], source: null, choices: CHOICES });
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    pick('What it was', 'Church');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '1850' } });
    pick('Until', 'Ended, date not known');
    expect(screen.getByText(/The card's dates show uses held since 1900, so readers do not see this one\./)).toBeInTheDocument();
  });

  it('keeps a held use whose type no kind of the place offers now in the menu its form opens with', async () => {
    show({
      uses: [{ use: 'museum|ended|1931...|1987...', what: 'museum', period: { from: on(1931), ended: true, until: on(1987), ending: null } }],
      // A place now on no list that offers a use: its held use is still dated by its own name.
      source: 'Curators', choices: [],
    });
    expect(screen.queryByRole('button', { name: 'Add a use…' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('combobox', { name: 'What it was' })).toHaveTextContent('Museum');
  });

  it('lists each use with its dates and whose word it is, and changes or takes one off by its key', async () => {
    show({
      uses: [{ use: 'mosque|ended|786...|1236...', what: 'mosque', period: { from: on(786), ended: true, until: on(1236), ending: null } }],
      source: 'Curators', choices: CHOICES,
    });
    expect(await screen.findByRole('term')).toHaveTextContent('A mosque');
    expect(screen.getByRole('definition').textContent).toMatch(/^from AD 786 until 1236 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Change the use');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '785' } });
    pick('How do you know?', /website says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a mosque from 785 until 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, expect.objectContaining({
      act: 'change', use: 'mosque|ended|786...|1236...', what: 'mosque', from: { year: 785, month: null, day: null },
    })));
  });

  it('words a use that ended on a day not known as the card does, and keeps it ended through a change', async () => {
    show({
      uses: [{ use: 'church|ended|1920...|', what: 'church', period: { from: on(1920), ended: true, until: null, ending: null } }],
      source: 'Curators', choices: CHOICES,
    });
    expect((await screen.findByRole('definition')).textContent).toMatch(/^from 1920 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('combobox', { name: 'Until' })).toHaveTextContent('Ended, date not known');
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1921' } });
    pick('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a church from 1921' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, expect.objectContaining({
      act: 'change', from: { year: 1921, month: null, day: null }, until: null, ended: true,
    })));
  });

  it('offers no use to add on a place whose kinds name no types', async () => {
    show({ uses: [], source: null, choices: [] });
    await waitFor(() => expect(mockedRead).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Add a use…' })).toBeNull();
  });
});
