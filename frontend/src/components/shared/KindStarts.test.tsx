/**
 * A kind's start in the Dates section (#3133, ADR-0273): the Genbaku Dome,
 * built in 1915, is set a memorial since 1966 from one button that says so,
 * with the table of its lists before and after; the Valentin pens, a memorial
 * since 2015, are set one since they were built, which takes the start off.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HeldDatedFact } from '../../api/datedFacts';

vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { changeDatedFact, fetchDatedFacts } from '../../api/datedFacts';
import { KindStarts } from './KindStarts';

const mockedChange = vi.mocked(changeDatedFact);
const MONUMENTS = 6;
const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });

const since = (from: ReturnType<typeof on>) => ({ from, ended: false, until: null, ending: null });
/** A day as the form sends it, in a period of a start. */
const said = (year: number) => ({ from: { year, month: null, day: null }, ended: false, until: null });

const MEMORIAL = { kindId: MONUMENTS, kindName: 'Monuments & memorials', type: 'memorial', canAnswer: true };
/** A start in a kind as the read gives it, a memorial's where no other is named; none held for since it was built. */
const start = (from: ReturnType<typeof on> | null, of: HeldDatedFact['of'] = MEMORIAL): HeldDatedFact => ({
  fact: 'began', of, periods: from ? [since(from)] : [], source: from ? 'Curators' : null, readFrom: null, byCurator: from !== null, addable: !from, choices: [],
});

/** The rows of a place whose present standing began in one year. */
async function show(name: string, built: number, starts: HeldDatedFact[], kinds: [number, string][] | undefined) {
  vi.mocked(fetchDatedFacts).mockResolvedValue({ facts: starts });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <KindStarts experienceId={5} name={name} placeBegan={on(built)} kindNames={kinds && new Map(kinds)} onAnswered={() => {}} />
    </QueryClientProvider>,
  );
  await screen.findAllByRole('term');
}

function knowFrom(reason: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
}

beforeEach(() => {
  mockedChange.mockReset().mockResolvedValue({ experienceId: 5 });
});

describe("a kind's start in the Dates section (#3133)", () => {
  it('sets the Genbaku Dome a memorial since 1966, showing which list leaves it out before then', async () => {
    await show('Hiroshima Peace Memorial (Genbaku Dome)', 1915, [start(null)], [[1, 'World Heritage Sites'], [MONUMENTS, 'Monuments & memorials']]);
    expect(screen.getByRole('term').textContent).toBe('In Monuments & memorials');
    expect(screen.getByRole('definition').textContent).toMatch(/^since it was built/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('When it became a memorial')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '1966' } });
    expect(within(dialog).getByText(/A list read as of a year before 1966 leaves it out of Monuments & memorials\. Its other lists stay as they are\./))
      .toBeInTheDocument();
    const rows = within(within(dialog).getByRole('table', { name: 'Its lists' })).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['On the listNowWith your date', 'Monuments & memorialsfrom 1915from 1966', 'World Heritage Sitesfrom 1915from 1915']);
    knowFrom(/history says so/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: a memorial since 1966' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'add', fact: 'began', of: { kindId: MONUMENTS }, period: said(1966), reasonCode: 'place-history',
    }));
  });

  it("takes the Valentin pens' start off as since it was built, against the start the curator saw", async () => {
    await show('U-Boot-Bunker Valentin', 1943, [start(on(2015))], [[MONUMENTS, 'Monuments & memorials']]);
    expect(screen.getByRole('definition').textContent).toMatch(/^since 2015 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByText('Change when it became a memorial')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'A memorial since' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Since it was built' }));
    expect(screen.getByText(/It is on no other list\./)).toBeInTheDocument();
    knowFrom(/source's own page says otherwise/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since it was built' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(5, {
      act: 'remove', fact: 'began', of: { kindId: MONUMENTS }, seen: since(on(2015)), reasonCode: 'source-page',
    }));
  });

  it("lists the Cathedral of Christ the Saviour from its present standing, and says nothing of lists it does not know", async () => {
    await show('Cathedral of Christ the Saviour', 2000, [start(null)], undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2005' } });
    expect(screen.getByText(/^A list read as of a year before 2005 leaves it out of Monuments & memorials\.$/)).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Its lists' })).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['On the listNowWith your date', 'Monuments & memorialsfrom 2000from 2005']);
  });

  it("lists another kind from its own start, keeping a circa start's c.", async () => {
    // A museum in the same building since about 1955, a start of its own.
    const museum = start({ ...on(1955), circa: true }, { kindId: 2, kindName: 'Art Museums', type: 'art museum', canAnswer: true });
    await show('Hiroshima Peace Memorial (Genbaku Dome)', 1915, [start(on(1966)), museum], [[2, 'Art Museums'], [MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Change…' })[0]);
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1970' } });
    const rows = within(screen.getByRole('table', { name: 'Its lists' })).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['On the listNowWith your date', 'Monuments & memorialsfrom 1966from 1970', 'Art Museumsfrom c. 1955from c. 1955']);
  });

  it('opens a start before the common era on its year and era', async () => {
    // An altar a memorial since 100 BC.
    await show('An altar', -300, [start(on(-100))], [[MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByLabelText('Year')).toHaveValue('100');
    expect(screen.getByRole('combobox', { name: 'Era' }).textContent).toBe('BC');
  });

  it('opens no form while a save sent from one the curator left is on its way, so its answer closes none', async () => {
    let answered: (value: { experienceId: number }) => void = () => {};
    mockedChange.mockReset().mockReturnValueOnce(new Promise((resolve) => { answered = resolve; }));
    await show('Hiroshima Peace Memorial (Genbaku Dome)', 1915, [start(null)], [[MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1966' } });
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since 1966' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Change…' })).toBeDisabled();
    answered({ experienceId: 5 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change…' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    // Longer than the dialog's closing transition, which would still show it.
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('offers no change where the curator may not answer for the kind', async () => {
    await show('Hiroshima Peace Memorial (Genbaku Dome)', 1915, [start(null, { ...MEMORIAL, canAnswer: false })], [[MONUMENTS, 'Monuments & memorials']]);
    expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull();
  });
});
