/**
 * A kind's start in the Dates section (#3133, ADR-0273): the Genbaku Dome,
 * built in 1915, is set a memorial since 1966 from one button that says so,
 * with the table of its lists before and after; the Valentin pens, a memorial
 * since 2015, are set one since they were built, which takes the start off.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceStanding } from '../../api/curation';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  setExperienceStanding: vi.fn(),
}));

import { setExperienceStanding } from '../../api/curation';
import { KindStarts } from './KindStarts';

const mockedAnswer = vi.mocked(setExperienceStanding);
const MONUMENTS = 6;
const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });

function standing(since: number | null, built: number): PlaceStanding {
  return {
    gone: false, periods: [{ from: on(built), ended: false, until: null, ending: null }], kinds: [],
    source: 'UNESCO World Heritage Sites', item: null, byCurator: false, founded: null, foundingByCurator: false,
    starts: [{
      kindId: MONUMENTS, kindName: 'Monuments & memorials', type: 'memorial', since: since === null ? null : on(since),
      source: since === null ? null : 'Curators', canAnswer: true,
    }],
  };
}

function show(name: string, data: PlaceStanding, kinds: [number, string][] | undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <KindStarts experienceId={5} name={name} standing={data} kindNames={kinds && new Map(kinds)} onAnswered={() => {}} />
    </QueryClientProvider>,
  );
}

function knowFrom(reason: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
}

beforeEach(() => {
  mockedAnswer.mockReset().mockResolvedValue({ experienceId: 5, gone: false });
});

describe("a kind's start in the Dates section (#3133)", () => {
  it('sets the Genbaku Dome a memorial since 1966, showing which list leaves it out before then', async () => {
    show('Hiroshima Peace Memorial (Genbaku Dome)', standing(null, 1915), [[1, 'World Heritage Sites'], [MONUMENTS, 'Monuments & memorials']]);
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
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(5, {
      answer: 'began', kindId: MONUMENTS, began: { year: 1966, month: null, day: null }, reasonCode: 'place-history', expected: { gone: false, began: null },
    }));
  });

  it("takes the Valentin pens' start off as since it was built, against the start the curator saw", async () => {
    show('U-Boot-Bunker Valentin', standing(2015, 1943), [[MONUMENTS, 'Monuments & memorials']]);
    expect(screen.getByRole('definition').textContent).toMatch(/^since 2015 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByText('Change when it became a memorial')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'A memorial since' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Since it was built' }));
    expect(screen.getByText(/It is on no other list\./)).toBeInTheDocument();
    knowFrom(/source's own page says otherwise/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since it was built' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(5, expect.objectContaining({
      answer: 'began', began: null, reasonCode: 'source-page',
      expected: { gone: false, began: { year: 2015, month: null, day: null, span: null, circa: false } },
    })));
  });

  it("lists the Cathedral of Christ the Saviour from its present standing, and says nothing of lists it does not know", () => {
    const data = standing(null, 2000);
    show('Cathedral of Christ the Saviour', {
      ...data, periods: [{ from: on(1883), ended: true, until: on(1931), ending: 'destroyed' }, ...data.periods],
    }, undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2005' } });
    expect(screen.getByText(/^A list read as of a year before 2005 leaves it out of Monuments & memorials\.$/)).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Its lists' })).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['On the listNowWith your date', 'Monuments & memorialsfrom 2000from 2005']);
  });

  it("lists another kind from its own start, keeping a circa start's c.", () => {
    const data = standing(1966, 1915);
    // A museum in the same building since about 1955, a start of its own.
    const museum = { ...data.starts[0], kindId: 2, kindName: 'Art Museums', type: 'art museum', since: { ...on(1955), circa: true } };
    show('Hiroshima Peace Memorial (Genbaku Dome)', { ...data, starts: [...data.starts, museum] }, [[2, 'Art Museums'], [MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Change…' })[0]);
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1970' } });
    const rows = within(screen.getByRole('table', { name: 'Its lists' })).getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['On the listNowWith your date', 'Monuments & memorialsfrom 1966from 1970', 'Art Museumsfrom c. 1955from c. 1955']);
  });

  it('opens a start before the common era on its year and era', () => {
    // An altar a memorial since 100 BC.
    const data = standing(-100, -300);
    show('An altar', data, [[MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByLabelText('Year')).toHaveValue('100');
    expect(screen.getByRole('combobox', { name: 'Era' }).textContent).toBe('BC');
  });

  it('keeps a form open when a save sent from a form the curator left comes back', async () => {
    let answered: (value: { experienceId: number; gone: boolean }) => void = () => {};
    mockedAnswer.mockReset().mockReturnValueOnce(new Promise((resolve) => { answered = resolve; }));
    show('Hiroshima Peace Memorial (Genbaku Dome)', standing(null, 1915), [[MONUMENTS, 'Monuments & memorials']]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1966' } });
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since 1966' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    answered({ experienceId: 5, gone: false });
    // Longer than the dialog's closing transition, which would still show it.
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('offers no change where the curator may not answer for the kind', () => {
    const data = standing(null, 1915);
    show('Hiroshima Peace Memorial (Genbaku Dome)', { ...data, starts: [{ ...data.starts[0], canAnswer: false }] }, [[MONUMENTS, 'Monuments & memorials']]);
    expect(screen.queryByRole('button', { name: 'Change…' })).toBeNull();
  });
});
