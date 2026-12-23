/**
 * The curate dialog's rows and form of a dated fact (#3353, ADR-0302), one for
 * each of its facts. Ruins (#3135, ADR-0267) and Not in worship (#3254,
 * ADR-0274): the
 * Kaiser-Wilhelm-Gedächtniskirche has stood in ruins since 22 November 1943:
 * the curator adds the ruin with its day and how they know, and the button
 * says what it records. The Church of Our Lady in Dresden's ruin is ended in
 * 2005 by *Change…*, which starts from the days it holds; a ruin that never
 * was one is taken off with its reason. The Old Synagogue in Kraków has not
 * been in worship since 1958: the same row, in its own words, offered only on
 * a place in Places of worship.
 *
 * Uses (#3133): the Mosque-Cathedral of
 * Córdoba gets "a mosque from 786 until 1236" from one button that says so,
 * among the types of its kinds alone; the form says the card's dates do not
 * show a use over before 1900. One that ended on a day not known reads
 * "from 1920" and stays ended. An act names the period as the form opened on it.
 *
 * Stays on the Danger List (#2648), a fact of the World Heritage kind: Cologne
 * Cathedral's, July 2004 to July 2006, is added beside UNESCO's own, and each
 * row names whose word it is.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HeldDatedFact, Period } from '../../api/datedFacts';

import { ApiError } from '../../api/fetchUtils';

vi.mock('../../api/datedFacts', () => ({ fetchDatedFacts: vi.fn(), changeDatedFact: vi.fn() }));

import { changeDatedFact, fetchDatedFacts } from '../../api/datedFacts';
import { DatedFactRows } from './DatedFactRows';
import type { SpanFact } from './datedFactWords';

const mockedFetch = vi.mocked(fetchDatedFacts);
const mockedChange = vi.mocked(changeDatedFact);

const on = (year: number, month: number | null = null, day: number | null = null) =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
/** A day as the form sends it. */
const day = (year: number, month: number | null = null, d: number | null = null) => ({ year, month, day: d });
const period = (from: number, until: number | null, what?: string): Period =>
  ({ from: on(from), ended: until !== null, until: until === null ? null : on(until), ending: null, ...(what ? { what } : {}) });
const DRESDEN = period(1945, null);
const KRAKOW = period(1958, null);

/** The rows of one fact of a place, over what the read gives of it. */
function draw(held: Omit<HeldDatedFact, 'readFrom' | 'byCurator'> & { fact: SpanFact }, name: string, regionId?: number) {
  mockedFetch.mockResolvedValue({ facts: [{ ...held, readFrom: null, byCurator: false }] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DatedFactRows fact={held.fact} experienceId={3135} name={name} regionId={regionId} onAnswered={vi.fn()} />
    </QueryClientProvider>,
  );
}

async function show(periods: Period[], fact: SpanFact = 'ruined', addable = true) {
  draw({ fact, periods, source: fact === 'ruined' ? 'Curators' : 'Places of worship', addable, choices: [] }, 'A church', 7);
  if (addable) await screen.findByRole('button', { name: fact === 'ruined' ? 'It stood in ruins…' : 'It was not in worship…' });
  if (periods.length > 0) expect(await screen.findAllByRole('button', { name: 'Change…' })).toHaveLength(periods.length);
}

/** Picks the option of the pop-up list labelled `label`. */
function choose(label: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

const type = (label: string, value: string, index = 0) =>
  fireEvent.change(screen.getAllByRole('textbox', { name: label })[index], { target: { value } });

describe('the rows of a ruin and of a span not in worship', () => {
  beforeEach(() => {
    mockedChange.mockReset();
    mockedChange.mockResolvedValue({ experienceId: 3135 });
  });

  it('adds a ruin that still stands as one, from its day, and says so on the button', async () => {
    await show([]);
    fireEvent.click(screen.getByRole('button', { name: 'It stood in ruins…' }));
    type('Year', '1943');
    choose('Month', 'November');
    type('Day', '22');
    choose('How do you know?', /history says so/);
    // The day reads in the reader's locale: "22 Nov 1943", "Nov 22, 1943".
    fireEvent.click(screen.getByRole('button', { name: /^Save: in ruins since .*1943$/ }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'add', fact: 'ruined', period: { from: day(1943, 11, 22), ended: false, until: null }, reasonCode: 'place-history', regionId: 7,
    }));
  });

  it('ends a ruin from the days it holds', async () => {
    await show([DRESDEN]);
    expect(screen.getByText('since 1945 (Curators)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('textbox', { name: 'Year' })).toHaveProperty('value', '1945');
    expect(screen.getByText(/Shortening it leaves the place standing in those years/)).toBeTruthy();
    choose('In ruins until', 'Another date…');
    type('Year', '2005', 1);
    choose('How do you know?', /Rebuilt/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: in ruins from 1945 until 2005' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'change', fact: 'ruined', seen: DRESDEN, period: { from: day(1945), ended: true, until: day(2005) },
      reasonCode: 'rebuilt', regionId: 7,
    }));
  });

  it('lists two ruins of days not known as two rows, each its own', async () => {
    const warned = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unknown: Period = { from: null, ended: true, until: null, ending: null };
    await show([unknown, { ...unknown }]);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('closes the form when the ruin it changes is no longer there, and keeps it open on a refusal of its dates', async () => {
    await show([DRESDEN]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    choose('How do you know?', /Rebuilt/);
    mockedChange.mockRejectedValueOnce(new ApiError('That ruin ends before it starts. Choose other dates', 400, 'That ruin ends before it starts. Choose other dates', undefined));
    fireEvent.click(screen.getByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(screen.getByText(/That ruin ends before it starts/)).toBeTruthy());
    expect(screen.getByRole('dialog')).toBeTruthy();
    mockedChange.mockRejectedValueOnce(new ApiError('That ruin is no longer there. Reload to see it', 409, 'That ruin is no longer there. Reload to see it', undefined));
    fireEvent.click(screen.getByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('takes off a ruin that never was one, with its reason', async () => {
    await show([DRESDEN]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    // A gap the ruin closed stays closed, and the curator is told before choosing.
    expect(within(screen.getByRole('menu')).getByText('Why? The place stays standing in its years')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'It was never a ruin' }));
    expect(mockedChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'remove', fact: 'ruined', seen: DRESDEN, reasonCode: 'never-ruined', regionId: 7,
    }));
  });

  it('says a place of worship was not in worship, in its own words, and the button says what it records', async () => {
    await show([], 'secular');
    fireEvent.click(screen.getByRole('button', { name: 'It was not in worship…' }));
    expect(screen.getByText('It stays in Places of worship. Its card and its rows say it is not in worship.')).toBeTruthy();
    type('Year', '1939');
    choose('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship since 1939' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'add', fact: 'secular', period: { from: day(1939), ended: false, until: null }, reasonCode: 'place-history', regionId: 7,
    }));
  });

  it('changes and takes off the Old Synagogue\'s span not in worship, its reason its own', async () => {
    await show([KRAKOW], 'secular');
    expect(screen.getByText('Not in worship')).toBeTruthy();
    expect(screen.getByText('since 1958 (Places of worship)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('dialog', { name: 'Change when it was not in worship' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(within(screen.getByRole('menu')).getByText('Why? It stays in Places of worship either way')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Services are held there' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'remove', fact: 'secular', seen: KRAKOW, reasonCode: 'services-held', regionId: 7,
    }));
  });

  it('offers no span not in worship on a place outside Places of worship, and lists one it holds', async () => {
    await show([], 'secular', false);
    await waitFor(() => expect(mockedFetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'It was not in worship…' })).toBeNull();
    await show([KRAKOW], 'secular', false);
    expect(screen.getByText('since 1958 (Places of worship)')).toBeTruthy();
  });
});

describe('the rows of a use (#3133)', () => {
  const CHOICES = [{ value: 'church', label: 'Church' }, { value: 'cathedral', label: 'Cathedral' }, { value: 'mosque', label: 'Mosque' }];
  const showUses = (periods: Period[], choices = CHOICES) => draw({
    fact: 'used', periods, source: periods.length > 0 ? 'Curators' : null, addable: choices.length > 0, choices,
  }, 'Mosque-Cathedral of Córdoba');

  beforeEach(() => {
    mockedFetch.mockReset();
    mockedChange.mockReset().mockResolvedValue({ experienceId: 3135 });
  });

  it('adds a mosque from 786 until 1236 among the types of its kinds, and says readers do not see a use over before 1900', async () => {
    showUses([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'What it was' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Church', 'Cathedral', 'Mosque']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Mosque' }));
    const [from, until] = within(dialog).getAllByLabelText('Year');
    fireEvent.change(from, { target: { value: '786' } });
    fireEvent.change(until, { target: { value: '1236' } });
    expect(within(dialog).getByText(/The card's dates show uses held since 1900, so readers do not see this one\./)).toBeInTheDocument();
    choose('How do you know?', /history says so/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: a mosque from 786 until 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'add', fact: 'used', period: { what: 'mosque', from: day(786), ended: true, until: day(1236) }, reasonCode: 'place-history',
    }));
  });

  it('adds a cathedral still in use, which the card shows', async () => {
    showUses([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    choose('What it was', 'Cathedral');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '1236' } });
    choose('Until', 'Still in use');
    expect(screen.getByText(/Readers see it in the card's dates\. Its lists do not change\./)).toBeInTheDocument();
    choose('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a cathedral since 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, expect.objectContaining({
      act: 'add', period: { what: 'cathedral', from: day(1236), ended: false, until: null },
    })));
  });

  it('says readers do not see a church from 1850 that ended on a day not known, as the dates line reads it', async () => {
    showUses([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a use…' }));
    choose('What it was', 'Church');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '1850' } });
    choose('Until', 'Ended, date not known');
    expect(screen.getByText(/The card's dates show uses held since 1900, so readers do not see this one\./)).toBeInTheDocument();
  });

  it('keeps a held use whose type no kind of the place offers now in the menu its form opens with', async () => {
    // A place now on no list that offers a use: its held use is still dated by its own name.
    showUses([period(1931, 1987, 'museum')], []);
    expect(screen.queryByRole('button', { name: 'Add a use…' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('combobox', { name: 'What it was' })).toHaveTextContent('Museum');
  });

  it('lists each use with its dates and whose word it is, and changes one as the form opened on it', async () => {
    const mosque = period(786, 1236, 'mosque');
    showUses([mosque]);
    expect(await screen.findByRole('term')).toHaveTextContent('A mosque');
    expect(screen.getByRole('definition').textContent).toMatch(/^from AD 786 until 1236 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Change the use');
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '785' } });
    choose('How do you know?', /website says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a mosque from 785 until 1236' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, expect.objectContaining({
      act: 'change', seen: mosque, period: { what: 'mosque', from: day(785), ended: true, until: day(1236) },
    })));
  });

  it('words a use that ended on a day not known as the card does, and keeps it ended through a change', async () => {
    showUses([{ ...period(1920, null, 'church'), ended: true }]);
    expect((await screen.findByRole('definition')).textContent).toMatch(/^from 1920 \(Curators\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('combobox', { name: 'Until' })).toHaveTextContent('Ended, date not known');
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1921' } });
    choose('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a church from 1921' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, expect.objectContaining({
      act: 'change', period: { what: 'church', from: day(1921), ended: true, until: null },
    })));
  });

  it('offers no use to add on a place whose kinds name no types', async () => {
    showUses([], []);
    await waitFor(() => expect(mockedFetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Add a use…' })).toBeNull();
  });
});

describe('the rows of a stay on the Danger List (#2648)', () => {
  const UNESCO = 'UNESCO World Heritage Sites';
  const heritage = (canAnswer = true) => ({ kindId: 1, kindName: 'World Heritage Sites', type: 'cultural', canAnswer });
  const OPEN = { ...period(2013, null), source: UNESCO };
  const COLOGNE = { ...period(2004, null), from: on(2004, 7), ended: true, until: on(2006, 7), source: 'Curators' };
  const showStays = (periods: Period[], canAnswer = true) => draw({
    fact: 'endangered', of: heritage(canAnswer), periods, source: periods.length > 0 ? 'Curators' : null, addable: true, choices: [],
  }, 'Cologne Cathedral', 7);

  beforeEach(() => mockedChange.mockReset().mockResolvedValue({ experienceId: 3135 }));

  it('says none is recorded, not that the site was never on it, and adds Cologne\'s 2004 to 2006', async () => {
    showStays([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a stay on the Danger List…' }));
    expect(screen.getByRole('definition', { hidden: true })).toHaveTextContent('None recorded');
    type('Year', '2004');
    fireEvent.mouseDown(screen.getAllByRole('combobox', { name: 'Month' })[0]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'July' }));
    type('Year', '2006', 1);
    expect(screen.getByText(/so readers do not see this one/)).toBeInTheDocument();
    choose('How do you know?', 'UNESCO’s own page says otherwise');
    fireEvent.click(screen.getByRole('button', { name: /^Save: on the Danger List from .*2004 until 2006$/ }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, {
      act: 'add', fact: 'endangered', of: { kindId: 1 }, period: { from: day(2004, 7), ended: true, until: day(2006) },
      reasonCode: 'source-page', regionId: 7,
    }));
  });

  it('names each stay\'s own source: a curator\'s beside UNESCO\'s leaves UNESCO\'s as it is', async () => {
    showStays([COLOGNE, OPEN]);
    const [cologne, open] = await screen.findAllByRole('definition');
    expect(cologne).toHaveTextContent(/2004 until .*2006 \(Curators\)/);
    expect(open).toHaveTextContent(`since 2013 (${UNESCO})`);
  });

  it('ends UNESCO\'s open stay on a day nobody states, and takes one off with its reason', async () => {
    showStays([OPEN]);
    fireEvent.click(await screen.findByRole('button', { name: 'Change…' }));
    expect(screen.getByText('Readers see "In Danger" on its card, and since when.')).toBeInTheDocument();
    choose('On the list until', 'Ended, date not known');
    choose('How do you know?', 'UNESCO’s data can’t be used as written');
    fireEvent.click(screen.getByRole('button', { name: 'Save: on the Danger List from 2013' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, expect.objectContaining({
      act: 'change', seen: OPEN, period: { from: day(2013), ended: true, until: null },
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'UNESCO’s own page says otherwise' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, expect.objectContaining({ act: 'remove', seen: OPEN, reasonCode: 'source-page' })));
  });

  it('lists the stays, and offers no act, where the curator does not answer for UNESCO\'s source', async () => {
    showStays([OPEN], false);
    expect(await screen.findByRole('definition')).toHaveTextContent('since 2013');
    expect(screen.queryAllByRole('button')).toEqual([]);
  });
});
