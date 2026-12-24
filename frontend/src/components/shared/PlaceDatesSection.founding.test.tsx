/**
 * The Dates section shows an institution's founding and lets a curator
 * correct it (#3174). The Gemäldegalerie, founded in 1830 and standing from
 * 1830, reads "Founded 1830" and never also "Built 1830". Its founding read
 * as 1930 is changed to 1830 from one button that says so, and the Uffizi,
 * read as an institution that is not one, has its founding taken off. A
 * founding is added only where the read says so: the Brooklyn Bridge is not founded.
 * A date is a founding or an opening, and a building's start a building or an
 * opening, as a curator says in one choice (#3355): Galleria Borghese opened in 1902.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/pastPositions', async (original) => ({
  ...await original<typeof import('../../api/pastPositions')>(),
  fetchPastPositions: vi.fn(async () => ({ positions: [], today: null })),
}));
vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { changeDatedFact, fetchDatedFacts, type PlaceDatedFacts } from '../../api/datedFacts';
import { ApiError } from '../../api/fetchUtils';
import { PlaceDatesSection } from './PlaceDatesSection';

const mockedFacts = vi.mocked(fetchDatedFacts);
const mockedChange = vi.mocked(changeDatedFact);

const on = (year: number, opening = false) =>
  ({ year, month: null, day: null, span: null, circa: false, property: opening ? 'P1619' : 'P571', statement: null, opening });

const since = (year: number, opening = false) => ({ from: on(year, opening), ended: false, until: null, ending: null });

/** The read of a place standing from one year, founded in another or in none, where a founding may be added or not. */
const facts = (from: number, founded: number | null, addable = false): PlaceDatedFacts => {
  const read = { source: 'Art Museums', readFrom: { source: 'Art Museums', item: 'Q165631' }, byCurator: false, choices: [] };
  return { facts: [
    { ...read, fact: 'founded', periods: founded === null ? [] : [since(founded)], ...(founded === null ? { source: null, readFrom: null } : {}), addable },
    { ...read, fact: 'stood', periods: [since(from)], addable: false },
  ] };
};

/** The section, over what the read of the place's dated facts gives. */
function draw(name: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlaceDatesSection experienceId={5} name={name} onAnswered={() => {}} />
    </QueryClientProvider>,
  );
}

/** The section on a place standing from one year, founded in another or in none, where one may be added or not. */
function show(name: string, from: number, founded: number | null, addable = false) {
  mockedFacts.mockReset().mockResolvedValue(facts(from, founded, addable));
  draw(name);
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

/** Pick one of a pop-up list's answers. */
function pick(list: string, answer: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: list }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: answer }));
}

beforeEach(() => {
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
    mockedFacts.mockClear();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: founded 1830' }));

    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'change', fact: 'founded', seen: since(1930), period: { from: { year: 1830, month: null, day: null }, ended: false, until: null, opening: false },
      reasonCode: 'place-history',
    }));
    // The standing it started moves with it, and the one read holds both.
    await waitFor(() => expect(mockedFacts).toHaveBeenCalled());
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

  it('shows whether a date is a founding or an opening, and saves the word alone as a change (#3355)', async () => {
    const read = facts(1902, 1902);
    read.facts[0].periods = [since(1902, true)];
    read.facts[1].periods = [since(1902, true)];
    mockedFacts.mockReset().mockResolvedValue(read);
    draw('Galleria Borghese');
    const change = await screen.findByRole('button', { name: 'Change the founding…' });
    expect(lines()).toEqual([['Opened', '1902']]);
    fireEvent.click(change);
    expect(screen.getByRole('combobox', { name: 'What happened then' })).toHaveTextContent('Opened');
    pick('What happened then', 'Founded');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: founded 1902' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'change', fact: 'founded', seen: since(1902, true), period: { from: { year: 1902, month: null, day: null }, ended: false, until: null, opening: false },
      reasonCode: 'place-history',
    }));
  });

  it('asks no word of a founding known to its century, until a day it could open on is typed (#3355)', async () => {
    const read = facts(1560, 1500);
    read.facts[0].periods = [{ ...since(1500, true), from: { ...on(1500), property: 'P1619', span: 'century' } }];
    mockedFacts.mockReset().mockResolvedValue(read);
    draw('Uffizi Gallery');
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    expect(screen.queryByRole('combobox', { name: 'What happened then' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1581' } });
    expect(screen.queryByRole('combobox', { name: 'What happened then' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1769' } });
    pick('What happened then', 'Opened');
    expect(screen.getByRole('button', { name: 'Save: opened 1769' })).toBeInTheDocument();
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
    draw('Gemäldegalerie');
    const unread = 'Could not read all of its dates.';
    expect(await screen.findAllByText(unread)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /founding|stands/ })).toBeNull();

    mockedFacts.mockResolvedValue(facts(1930, 1930));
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

describe("whether a building's start is an opening (#3355)", () => {
  /** The section on a place that is no institution, over its standing. */
  const standing = (name: string, periods: PlaceDatedFacts['facts'][number]['periods']) => {
    const read = facts(1900, null);
    read.facts[1].periods = periods;
    mockedFacts.mockReset().mockResolvedValue(read);
    draw(name);
  };

  it('says the Eiffel Tower was built then, from the one form, its end left as it is', async () => {
    standing('Eiffel Tower', [since(1889, true)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the start of 1889' }));
    expect(within(screen.getByRole('dialog')).getByText('1889')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'What happened then' })).toHaveTextContent('Opened');
    knowFrom(/history says so/);
    // The word it has already is nothing to save.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    pick('What happened then', 'Built');
    fireEvent.click(screen.getByRole('button', { name: 'Save: built 1889' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'change', fact: 'stood', seen: since(1889, true), period: { ended: false, until: null, ending: null, opening: false }, reasonCode: 'place-history',
    }));
  });

  it('words an earlier period too, as rebuilt or reopened, and none known to its century', async () => {
    const [first, again] = [{ ...since(1883), ended: true, until: on(1931), ending: 'destroyed' as const }, since(2000)];
    standing('Cathedral of Christ the Saviour', [first, again]);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the start of 2000' }));
    pick('What happened then', 'Reopened');
    expect(screen.getByRole('button', { name: 'Save: reopened 2000' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change the start of 1883', hidden: true }));
    pick('What happened then', 'Opened');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: opened 1883' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, expect.objectContaining({
      seen: first, period: { ended: true, until: { year: 1931, month: null, day: null }, ending: 'destroyed', opening: true },
    })));
  });

  it.each([['known to its century', 'Takht-e Soleyman', 400, 'century'], ['before 1700', 'Tughrul Tower', 1140, null]] as const)('offers no word for a start %s', async (_, name, year, span) => {
    standing(name, [{ ...since(year), from: { ...on(year), property: 'P1619', span } }]);
    await screen.findByText('Built');
    expect(screen.queryByRole('button', { name: /Change the start/ })).toBeNull();
  });
});
