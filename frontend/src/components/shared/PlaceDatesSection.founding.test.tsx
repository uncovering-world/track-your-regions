/**
 * The Dates section shows an institution's founding and lets a curator
 * correct it (#3174). The Gemäldegalerie, founded in 1830 and standing from
 * 1830, reads "Founded 1830" and never also "Built 1830". Its founding read
 * as 1930 is changed to 1830 from one button that says so, and the Uffizi,
 * read as an institution that is not one, has its founding taken off. A
 * founding is added only on an art museum: the Brooklyn Bridge is not founded.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceStanding } from '../../api/curation';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  fetchExperienceStanding: vi.fn(),
  setExperienceStanding: vi.fn(),
}));
vi.mock('../../api/pastPositions', async (original) => ({
  ...await original<typeof import('../../api/pastPositions')>(),
  fetchPastPositions: vi.fn(async () => ({ positions: [], today: null })),
}));
vi.mock('../../api/uses', () => ({ fetchUses: vi.fn(async () => ({ uses: [], source: null, choices: [] })), changeUse: vi.fn() }));
vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(async () => ({ facts: [] })), changeDatedFact: vi.fn() }));

import { fetchExperienceStanding, setExperienceStanding } from '../../api/curation';
import { PlaceDatesSection } from './PlaceDatesSection';

const mockedRead = vi.mocked(fetchExperienceStanding);
const mockedAnswer = vi.mocked(setExperienceStanding);

const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });

function standing(founded: number | null, from: number, foundingByCurator = false): PlaceStanding {
  return {
    gone: false, periods: [{ from: on(from), ended: false, until: null, ending: null }], kinds: [],
    source: 'Art Museums', item: 'Q165631', byCurator: false, founded: founded === null ? null : on(founded),
    foundingByCurator, starts: [],
  };
}

const ART_MUSEUMS = 2;
const BRIDGES = 8;

function show(name: string, kindIds: readonly number[] = [ART_MUSEUMS]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlaceDatesSection experienceId={5} name={name} kindIds={kindIds} onAnswered={() => {}} />
    </QueryClientProvider>,
  );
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
  mockedAnswer.mockReset().mockResolvedValue({ experienceId: 5, gone: false });
});

describe('the founding in the Dates section (#3174)', () => {
  it('reads the Gemäldegalerie as founded 1830, never also built 1830', async () => {
    mockedRead.mockResolvedValue(standing(1830, 1830));
    show('Gemäldegalerie');
    await screen.findByText('Founded');
    expect(lines()).toEqual([['Founded', '1830']]);
    expect(screen.queryByText('Built')).toBeNull();
  });

  it('says when a museum founded earlier came to this building', async () => {
    mockedRead.mockResolvedValue(standing(1830, 1998));
    show('Gemäldegalerie');
    await screen.findByText('Founded');
    expect(lines()).toEqual([['Founded', '1830'], ['In this building since', '1998']]);
  });

  it('changes a misread founding from the one button that names the year, against the founding the curator saw', async () => {
    mockedRead.mockResolvedValue(standing(1930, 1930));
    show('Gemäldegalerie');
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '1830' } });
    knowFrom(/history says so/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: founded 1830' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(5, {
      answer: 'founded', founded: { year: 1830, month: null, day: null }, reasonCode: 'place-history',
      expected: { gone: false, founded: { year: 1930, month: null, day: null, span: null, circa: false } },
    }));
  });

  it('takes a founding off as no founding, which a place with none is not offered', async () => {
    mockedRead.mockResolvedValue(standing(1560, 1560));
    show('Uffizi Gallery');
    fireEvent.click(await screen.findByRole('button', { name: 'Change the founding…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Founded' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'No founding' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: no founding' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(5, expect.objectContaining({ answer: 'founded', founded: null })));
  });

  it('offers no founding to add on a bridge, which is not founded', async () => {
    mockedRead.mockResolvedValue(standing(null, 1883));
    show('Brooklyn Bridge', [BRIDGES]);
    await screen.findByText('Built');
    expect(screen.queryByRole('button', { name: /founding/ })).toBeNull();
  });

  it('lets a founding held on a place outside Art Museums be changed or taken off', async () => {
    mockedRead.mockResolvedValue(standing(1856, 1856));
    show('Archaeological museum', [5]);
    expect(await screen.findByRole('button', { name: 'Change the founding…' })).toBeInTheDocument();
  });

  it('offers a founding a curator took off back on a place outside Art Museums', async () => {
    mockedRead.mockResolvedValue(standing(null, 1856, true));
    show('Archaeological museum', [5]);
    expect(await screen.findByRole('button', { name: 'Add a founding…' })).toBeInTheDocument();
  });

  it('offers a place with no founding to add one, with no choice of none', async () => {
    mockedRead.mockResolvedValue(standing(null, 1560));
    show('Uffizi Gallery');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a founding…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Founded' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Another date…']);
  });
});
