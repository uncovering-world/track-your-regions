/**
 * The Dates section shows an institution's founding and lets a curator
 * correct it (#3174). The Gemäldegalerie, founded in 1830 and standing from
 * 1830, reads "Founded 1830" and never also "Built 1830". Its founding read
 * as 1930 is changed to 1830 from one button that says so, and the Uffizi,
 * read as an institution that is not one, has its founding taken off. A
 * founding is added only where the read says so: the Brooklyn Bridge is not founded.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceStanding } from '../../api/curation';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  fetchExperienceStanding: vi.fn(),
}));
vi.mock('../../api/pastPositions', async (original) => ({
  ...await original<typeof import('../../api/pastPositions')>(),
  fetchPastPositions: vi.fn(async () => ({ positions: [], today: null })),
}));
vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { fetchExperienceStanding } from '../../api/curation';
import { changeDatedFact, fetchDatedFacts, type PlaceDatedFacts } from '../../api/datedFacts';
import { ApiError } from '../../api/fetchUtils';
import { PlaceDatesSection } from './PlaceDatesSection';

const mockedRead = vi.mocked(fetchExperienceStanding);
const mockedFacts = vi.mocked(fetchDatedFacts);
const mockedChange = vi.mocked(changeDatedFact);

const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });

const since = (year: number) => ({ from: on(year), ended: false, until: null, ending: null });

/** The read of a place founded in a year or in none, where one may be added or not. */
const facts = (founded: number | null, addable = false): PlaceDatedFacts => ({
  facts: [{ fact: 'founded', periods: founded === null ? [] : [since(founded)], source: founded === null ? null : 'Art Museums', readFrom: null, byCurator: false, addable, choices: [] }],
});

/** The section on a place standing from one year, over what the read of its dated facts gives. */
function draw(name: string, from: number) {
  mockedRead.mockResolvedValue({ gone: false, periods: [since(from)], kinds: [], source: 'Art Museums', item: 'Q165631', byCurator: false } satisfies PlaceStanding);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlaceDatesSection experienceId={5} name={name} onAnswered={() => {}} />
    </QueryClientProvider>,
  );
}

/** The section on a place standing from one year, founded in another or in none, where one may be added or not. */
function show(name: string, from: number, founded: number | null, addable = false) {
  mockedFacts.mockResolvedValue(facts(founded, addable));
  draw(name, from);
}

/** The section's lines as label and date, in order. */
const lines = () => {
  const terms = screen.getAllByRole('term').map((term) => term.textContent);
  const values = screen.getAllByRole('definition').map((value) => value.textContent);
  return terms.map((term, index) => [term, values[index]]);
};

function knowFrom(reason: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
}

beforeEach(() => {
  mockedRead.mockReset();
  mockedChange.mockReset().mockResolvedValue({ experienceId: 5 });
});

describe('the founding in the Dates section (#3174)', () => {
  it('reads the Gemäldegalerie as founded 1830, never also built 1830', async () => {
    show('Gemäldegalerie', 1830, 1830);
    await screen.findByText('Founded');
    expect(lines()).toEqual([['Founded', '1830']]);
    expect(screen.queryByText('Built')).toBeNull();
  });

  it('says when a museum founded earlier came to this building', async () => {
    show('Gemäldegalerie', 1998, 1830);
    await screen.findByText('Founded');
    expect(lines()).toEqual([['Founded', '1830'], ['In this building since', '1998']]);
  });

  it('changes a misread founding from the one button that names the year, against the founding the curator saw', async () => {
    show('Gemäldegalerie', 1930, 1930);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '1830' } });
    knowFrom(/history says so/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: founded 1830' }));

    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'change', fact: 'founded', seen: since(1930), period: { from: { year: 1830, month: null, day: null }, ended: false, until: null },
      reasonCode: 'place-history',
    }));
    // The standing it started moves with it, so both are read again.
    await waitFor(() => expect([mockedRead.mock.calls.length, mockedFacts.mock.calls.length > 1]).toEqual([2, true]));
  });

  it('takes a founding off as no founding, which a place with none is not offered', async () => {
    show('Uffizi Gallery', 1560, 1560);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Founded' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'No founding' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: no founding' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'remove', fact: 'founded', seen: since(1560), reasonCode: 'place-history',
    }));
  });

  it('offers no founding to add on a bridge, which is not founded', async () => {
    show('Brooklyn Bridge', 1883, null);
    await screen.findByText('Built');
    expect(screen.queryByRole('button', { name: /founding/ })).toBeNull();
  });

  it('lets a founding held where none may be added be changed or taken off', async () => {
    show('Archaeological museum', 1856, 1856);
    expect(await screen.findByRole('button', { name: 'Change the founding…' })).toBeInTheDocument();
  });

  it('offers a place with no founding to add one, with no choice of none', async () => {
    show('Uffizi Gallery', 1560, null, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a founding…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Founded' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Another date…']);
  });

  it('says a founding changed meanwhile is no longer there, and closes the form on it', async () => {
    show('Gemäldegalerie', 1930, 1930);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    knowFrom(/history says so/);
    const gone = 'That founding is no longer there. Reload to see it';
    mockedChange.mockRejectedValueOnce(new ApiError(gone, 409, gone, undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Save: founded 1930' }));
    expect(await screen.findByText(`Could not change it: ${gone}`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says once that its dates were not read, draws none to correct until they are, and keeps an open form through a failed read', async () => {
    mockedFacts.mockRejectedValue(new Error('offline'));
    draw('Gemäldegalerie', 1930);
    const unread = 'Could not read all of its dates.';
    expect(await screen.findAllByText(unread)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Change the founding…' })).toBeNull();

    mockedFacts.mockResolvedValue(facts(1930));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    expect(screen.queryByText(unread)).toBeNull();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1830' } });
    knowFrom(/history says so/);
    mockedChange.mockRejectedValueOnce(new ApiError('Choose another date', 400, 'Choose another date', undefined));
    mockedFacts.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Save: founded 1830' }));
    expect(await screen.findAllByText(unread)).toHaveLength(1);
    expect(screen.getByLabelText('Year')).toHaveValue('1830');
    expect(screen.getByRole('button', { name: 'Save: founded 1830' })).toBeEnabled();
  });
});
