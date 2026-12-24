/**
 * The held-dates card (#2649) records an answer only from its one button
 * (#2673). The Kakhovka Dam's source ends it on 6 June 2023, destroyed: the
 * curator picks "Yes, gone", the day and how they know, and "Save: gone since
 * 6 June 2023" sends it. The Odeon of Herodes Atticus asks what was left from
 * 267 to 1953, whose "yes, its ruin stood" keeps the place standing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { HeldPeriod } from '../../api/curation';
import type { Period, PeriodDate } from '../shared/periodWords';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerHeldPeriod: vi.fn(),
}));

import { answerHeldPeriod } from '../../api/curation';
import { HeldPeriodCard } from './HeldPeriodCard';
import { keyOfUse } from '@tyr/shared/lifetime';

const mockedAnswer = vi.mocked(answerHeldPeriod);

const on = (year: number, month: number | null = null, day: number | null = null): PeriodDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const open = (from: PeriodDate | null): Period => ({ from, ended: false, until: null, ending: null });
const ended = (from: PeriodDate | null, until: PeriodDate | null, ending: Period['ending'] = null): Period =>
  ({ from, ended: true, until, ending });

function heldItem(
  id: number, name: string,
  held: Omit<HeldPeriod, 'recordId' | 'askedAt' | 'source' | 'today' | 'placeStood'> & Partial<Pick<HeldPeriod, 'today' | 'placeStood'>>,
): ReviewQueueItem {
  return {
    id, external_id: 'Q1', name, kind_id: 8, kind_name: 'Bridges & engineering marvels', kind_type: null,
    missing_since: null, source_membership: 'present', gone: false, kind: 'held-periods', proposed: null,
    held_period: { recordId: id * 10, askedAt: '2026-11-20T00:00:00Z', source: 'Wikidata', today: null, placeStood: [], ...held },
  } as unknown as ReviewQueueItem;
}

const KAKHOVKA = heldItem(301, 'Kakhovka Dam', {
  ofMembership: false, says: 'stood', current: [open(on(1956))], proposed: [ended(on(1956), on(2023, 6, 6), 'destroyed')],
});
const ODEON = heldItem(302, 'Odeon of Herodes Atticus', {
  ofMembership: false, says: 'stood', current: [open(on(161))], proposed: [ended(on(161), on(267)), open(on(1953))],
});

/** Shows the card over one item; what it returns shows it over another in its place, the card staying mounted. */
function show(item: ReviewQueueItem): (next: ReviewQueueItem) => void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const card = (shown: ReviewQueueItem) => (
    <QueryClientProvider client={client}>
      <HeldPeriodCard items={[shown]} onDone={() => {}} />
    </QueryClientProvider>
  );
  const { rerender } = render(card(item));
  return (next) => rerender(card(next));
}

function knowFrom(reason: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
}

beforeEach(() => {
  mockedAnswer.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof answerHeldPeriod>>);
});

describe('a place a source calls gone', () => {
  it('records nothing until its one button, and asks the day only of a yes', () => {
    show(KAKHOVKA);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.queryByLabelText('Gone since')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, gone' }));
    expect(screen.getByLabelText('Gone since')).toBeInTheDocument();
    knowFrom(/News or a notice/);
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('sends the yes with the reason the button names, the source\'s day kept as it stands', async () => {
    show(KAKHOVKA);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, gone' }));
    knowFrom(/News or a notice/);
    fireEvent.click(screen.getByRole('button', { name: /^Save: gone since (6 June|June 6,|Jun 6,|6 Jun) 2023$/ }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(301, expect.objectContaining({
      recordId: 3010, answer: 'yes', reasonCode: 'official-notice',
    })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('until');
  });

  it('sends the note beside the words typed under Other, rather than one of them (#3112)', async () => {
    show(KAKHOVKA);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, gone' }));
    knowFrom(/^Other/);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('A few words'), { target: { value: 'seen on a street photo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Calle Plaza, 2024' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(301, expect.objectContaining({
      answer: 'yes', reasonCode: 'other', note: 'seen on a street photo — Calle Plaza, 2024',
    })));
  });

  it('sends the no with its own reasons', async () => {
    show(KAKHOVKA);
    fireEvent.click(screen.getByRole('button', { name: 'No, it stands' }));
    expect(screen.queryByLabelText('Gone since')).toBeNull();
    knowFrom(/Rebuilt since/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: it stands' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(301, expect.objectContaining({ answer: 'no', reasonCode: 'rebuilt' })));
  });
});

describe('a place a source calls destroyed beside its ruins (#3135, ADR-0267 decision 4)', () => {
  const COLOSSUS = heldItem(304, 'Colossus of Rhodes', {
    ofMembership: false, says: 'stood', current: [open(on(-284))], proposed: [ended(on(-284), on(-226), 'destroyed')],
  });

  it('offers "it stands, in ruins since" its end as a third answer, which is the no that writes the ruin', async () => {
    show(COLOSSUS);
    expect(screen.getByRole('button', { name: 'Yes, gone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No, it stands' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'It stands, in ruins since 226 BC' }));
    expect(screen.queryByLabelText('Gone since')).toBeNull();
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: in ruins since 226 BC' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(304, expect.objectContaining({
      answer: 'no', reasonCode: 'place-history', inRuinsSince: true,
    })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('ruinStood');
  });

  it('sends a plain "it stands" without the ruin', async () => {
    show(COLOSSUS);
    fireEvent.click(screen.getByRole('button', { name: 'No, it stands' }));
    knowFrom(/Rebuilt since/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: it stands' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(304, expect.not.objectContaining({ inRuinsSince: expect.anything() })));
  });

  it('reads a source\'s ruins as rows of their own: St. Nicholas Church, in ruins since 1943', () => {
    show(heldItem(305, 'St. Nicholas Church, Hamburg', {
      ofMembership: false, says: 'ruined', current: [], proposed: [open(on(1943))],
    }));
    const row = screen.getByRole('row', { name: /In ruins/ });
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['In ruins', 'None', 'since 1943']);
  });
});

describe('an institution\'s founding a source reads otherwise (#3105)', () => {
  it('asks whether the Gemäldegalerie\'s dates change, and sets the founding beside it as founded, not built', () => {
    show(heldItem(303, 'Gemäldegalerie', {
      ofMembership: false, says: 'founded', current: [open(on(1830))], proposed: [open(on(1998))],
    }));
    expect(screen.getByRole('heading', { name: 'Do the dates of Gemäldegalerie change?' })).toBeTruthy();
    const row = screen.getByRole('row', { name: /Founded/ });
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Founded', '1830', '1998']);
    expect(screen.queryByRole('row', { name: /Built/ })).toBeNull();
  });

  it('sets an opening and a founding apart, each a fact of its own (#3355)', () => {
    show(heldItem(308, 'Albertinum', {
      ofMembership: false, says: 'founded', current: [open({ ...on(1563), opening: true })], proposed: [open({ ...on(1887), opening: false })],
    }));
    const cells = (name: RegExp) => within(screen.getByRole('row', { name })).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells(/^Opened/)).toEqual(['Opened', '1563', 'None']);
    expect(cells(/^Founded/)).toEqual(['Founded', 'None', '1887']);
  });
});

describe('a gap in a place\'s standing', () => {
  it('records "its ruin stood" as the no the server reads, from the button that names it', async () => {
    show(ODEON);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, its ruin stood' }));
    knowFrom(/history says so/);
    expect(mockedAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save: its ruin stood' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(302, expect.objectContaining({
      answer: 'no', reasonCode: 'place-history', ruinStood: true,
    })));
  });

  it('says no ruin stood with "nothing was left", and none on a kind\'s own gap (#3135)', async () => {
    show(ODEON);
    fireEvent.click(screen.getByRole('button', { name: 'No, nothing was left' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: nothing was left' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(302, expect.not.objectContaining({ ruinStood: expect.anything() })));
  });

  it('says the answer is saved without the ruin where the place\'s own dates do not take it', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 302, gone: false, ruinWritten: false });
    const onDone = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <HeldPeriodCard items={[ODEON]} onDone={onDone} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes, its ruin stood' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: its ruin stood' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      "Odeon of Herodes Atticus: your answer is saved, without the ruin. It does not fit the place's own dates.",
    ));
  });

  it('asks the ordinary dates question where the gap may be under a century, by the rule the server reads', () => {
    // The century of 1800 may end in 1899, some 60 years before 1960: no gap a ruin is written over.
    const century = { ...on(1800), span: 'century' as const };
    show(heldItem(303, 'Old Mill', {
      ofMembership: false, says: 'stood', current: [open(on(1700))], proposed: [ended(on(1700), century), open(on(1960))],
    }));
    expect(screen.getByRole('heading', { name: 'Do the dates of Old Mill change?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, its ruin stood' })).toBeNull();
  });

  it('writes no ruin over a gap in a kind\'s own standing, which is no condition of the place (#3135)', async () => {
    show({ ...ODEON, held_period: { ...ODEON.held_period!, ofMembership: true } } as ReviewQueueItem);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, its ruin stood' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: its ruin stood' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(302, expect.not.objectContaining({ ruinStood: expect.anything() })));
  });
});

describe('a memorial that began later than its building (#3133)', () => {
  // The Valentin submarine pens in Monuments & memorials: built from 1943, a memorial since 2015.
  const VALENTIN = {
    ...heldItem(306, 'Valentin submarine pens', {
      ofMembership: true, says: 'stood', current: [], proposed: [open(on(2015))], placeStood: [open(on(1943, 2))],
    }),
    kind_id: 6, kind_name: 'Monuments & memorials', kind_type: 'memorial',
  } as ReviewQueueItem;

  it('asks whether it became a memorial then, with the building beside it, the no first', () => {
    show(VALENTIN);
    expect(screen.getByRole('heading', { name: 'Did Valentin submarine pens become a memorial in 2015?' })).toBeInTheDocument();
    expect(screen.getByText('Readers see it as a memorial in every year until you answer.')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').map((row) => row.textContent);
    expect(rows).toEqual(['FactCurrentProposed', 'BuiltFebruary 1943February 1943', 'A memorialsince February 1943since 2015']);
    const answers = within(screen.getByRole('group', { name: /become a memorial/ })).getAllByRole('button').map((button) => button.textContent);
    expect(answers).toEqual(['No, since it was built', 'Yes, in 2015', 'Another year…']);
  });

  it('sends the yes as the source reads it, and the no with its own reasons', async () => {
    show(VALENTIN);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, in 2015' }));
    expect(screen.queryByLabelText('Year')).toBeNull();
    knowFrom(/website/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since 2015' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(306, expect.objectContaining({
      recordId: 3060, ofMembership: true, answer: 'yes', reasonCode: 'own-website',
    })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('from');
  });

  it('sends another year as the membership\'s start, and waits for one', async () => {
    show(VALENTIN);
    fireEvent.click(screen.getByRole('button', { name: 'Another year…' }));
    knowFrom(/history says so/);
    expect(screen.getByRole('button', { name: 'Save: a memorial, date not known' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1985' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since 1985' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(306, expect.objectContaining({
      answer: 'yes', reasonCode: 'place-history', from: { year: 1985, month: null, day: null },
    })));
  });

  it('sends "since it was built" as a no, and "Not sure" opens the next place', async () => {
    const onSkip = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <HeldPeriodCard items={[VALENTIN]} onDone={() => {}} onSkip={onSkip} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'No, since it was built' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a memorial since it was built' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(306, expect.objectContaining({ answer: 'no', reasonCode: 'place-history' })));
  });

  it('names an art museum by its kind, which has no types', () => {
    show({ ...VALENTIN, kind_id: 2, kind_name: 'Art Museums', kind_type: null } as ReviewQueueItem);
    expect(screen.getByRole('heading', { name: 'Did Valentin submarine pens become an art museum in 2015?' })).toBeInTheDocument();
  });

  it('names a monument by its role, never its form: an arch, or no type, is a monument', () => {
    for (const kindType of ['arch', null]) {
      cleanup();
      show({ ...VALENTIN, kind_type: kindType } as ReviewQueueItem);
      expect(screen.getByRole('heading', { name: 'Did Valentin submarine pens become a monument in 2015?' })).toBeInTheDocument();
    }
  });
});

describe('a place of worship a source reads out of worship (#3254)', () => {
  // Sainte-Chapelle: its item holds a secularized church and dates nothing.
  const SAINTE_CHAPELLE = {
    ...heldItem(307, 'Sainte-Chapelle', { ofMembership: false, says: 'secular', current: [], proposed: [{ ...open(null), classLabel: 'secularized church' }] }),
    kind_id: 4, kind_name: 'Places of worship', kind_type: 'chapel',
  } as ReviewQueueItem;
  // I Gesuiti: a working church its item states a hospital since 1154, by a use statement.
  const GESUITI = {
    ...SAINTE_CHAPELLE, id: 308, name: 'I Gesuiti',
    held_period: { ...SAINTE_CHAPELLE.held_period!, recordId: 3080, proposed: [{ ...open({ ...on(1154), property: 'P366' }), classLabel: 'hospital' }] },
  } as ReviewQueueItem;

  function showWithSkip(item: ReviewQueueItem, onSkip: () => void) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><HeldPeriodCard items={[item]} onDone={() => {}} onSkip={onSkip} /></QueryClientProvider>);
  }

  it('asks whether it is in worship, with what was read in a table, the yes of services first', () => {
    const onSkip = vi.fn();
    showWithSkip(SAINTE_CHAPELLE, onSkip);
    expect(screen.getByRole('heading', { name: 'Is Sainte-Chapelle in worship?' })).toBeInTheDocument();
    expect(screen.getByText('Readers see no mark until you answer.')).toBeInTheDocument();
    expect(screen.getAllByRole('row').map((row) => row.textContent))
      .toEqual(['ReadValueRead from', 'Classsecularized churchWikidata', 'Sincenot stated']);
    const answers = within(screen.getByRole('group', { name: 'Is Sainte-Chapelle in worship?' })).getAllByRole('button').map((button) => button.textContent);
    expect(answers).toEqual(['Yes, services are held', 'No, not in worship…', 'Not sure']);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
  });

  it('sends "No, not in worship" as the yes, with no year where none is known, and a year typed as its start', async () => {
    show(SAINTE_CHAPELLE);
    fireEvent.click(screen.getByRole('button', { name: 'No, not in worship…' }));
    knowFrom(/website/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(307, expect.objectContaining({
      says: 'secular', answer: 'yes', reasonCode: 'own-website', from: null,
    })));
    cleanup();
    mockedAnswer.mockClear();
    show(SAINTE_CHAPELLE);
    fireEvent.click(screen.getByRole('button', { name: 'No, not in worship…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Not in worship since' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Another date…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1803' } });
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship since 1803' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(307, expect.objectContaining({
      answer: 'yes', from: { year: 1803, month: null, day: null },
    })));
  });

  it('sends "Yes, services are held" as the no, and keeps a use statement\'s year as the source\'s', async () => {
    show(GESUITI);
    expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual(['ReadValueRead from', 'Used ashospital since 1154Wikidata']);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, services are held' }));
    expect(screen.queryByRole('combobox', { name: 'Not in worship since' })).toBeNull();
    knowFrom(/website/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save: in worship' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(308, expect.objectContaining({ answer: 'no', reasonCode: 'own-website' })));
    cleanup();
    mockedAnswer.mockClear();
    show(GESUITI);
    fireEvent.click(screen.getByRole('button', { name: 'No, not in worship…' }));
    knowFrom(/website/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship since 1154' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(308, expect.objectContaining({ answer: 'yes' })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('from');
  });

  it("keeps a source's start stated by its century as it stands, in its own words", async () => {
    // A warehouse since the 16th century, its use statement dated to the century.
    const century = { ...on(1501), span: 'century' as const, property: 'P366' };
    show({ ...GESUITI, held_period: { ...GESUITI.held_period!, proposed: [{ ...open(century), classLabel: 'warehouse' }] } } as ReviewQueueItem);
    fireEvent.click(screen.getByRole('button', { name: 'No, not in worship…' }));
    expect(screen.getByRole('combobox', { name: 'Not in worship since' })).toHaveTextContent('16th century');
    knowFrom(/website/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship since 16th century' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(308, expect.objectContaining({ answer: 'yes' })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('from');
  });
});

describe('an answer on a card of two questions (#2718)', () => {
  // The Kakhovka Dam asked twice: its end, and a gap a second source reads in its standing.
  const GAP = { ...ODEON, id: 301, name: 'Kakhovka Dam' } as ReviewQueueItem;
  const onDone = vi.fn();

  function showBoth() {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HeldPeriodCard items={[KAKHOVKA, GAP]} onDone={onDone} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'No, it stands' }));
    fireEvent.mouseDown(screen.getAllByRole('combobox', { name: 'How do you know?' })[0]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /Rebuilt since/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, its ruin stood' }));
    fireEvent.mouseDown(screen.getAllByRole('combobox', { name: 'How do you know?' })[1]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /history says so/ }));
  }

  beforeEach(() => onDone.mockReset());

  it('works on the button pressed at once, and holds the other question until it lands', async () => {
    let land: (value: Awaited<ReturnType<typeof answerHeldPeriod>>) => void = () => {};
    mockedAnswer.mockReturnValue(new Promise(resolve => { land = resolve; }));
    showBoth();
    const stands = screen.getByRole('button', { name: 'Save: it stands' });
    expect(screen.getByRole('button', { name: 'Save: its ruin stood' })).toBeEnabled();
    fireEvent.click(stands);
    expect(stands.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Save: its ruin stood' })).toBeDisabled();
    land({} as Awaited<ReturnType<typeof answerHeldPeriod>>);
    await waitFor(() => expect(stands.getAttribute('aria-busy')).toBeNull());
  });

  it('says why an answer was not saved on the question that sent it, and tells nothing as done', async () => {
    mockedAnswer.mockRejectedValue(new Error('A curator answered this list a moment ago.'));
    showBoth();
    fireEvent.click(screen.getByRole('button', { name: 'Save: it stands' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not saved. A curator answered this list a moment ago.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("a place's uses (#3133, ADR-0217 decision 2)", () => {
  const use = (period: Period, what: string, useClass: string): Period => ({ ...period, what, useClass });
  // Hagia Sophia's item as a Places of worship run reads it, with a mosque since 2022 the source also names, an entry error.
  const HAGIA_SOPHIA = { ...heldItem(305, 'Hagia Sophia', {
    ofMembership: false, says: 'used', current: [],
    proposed: [
      use(ended(on(1204), on(1261)), 'cathedral', 'Q2977'), use(ended(on(1453), on(1931)), 'mosque', 'Q32815'),
      use(open(on(2020)), 'mosque', 'Q32815'), use(open(on(2022)), 'mosque', 'Q32815'),
    ],
  }), kind_id: 4, kind_name: 'Places of worship', kind_type: 'mosque' };

  function answerRow(row: string, answer: 'Yes' | 'No') {
    fireEvent.click(within(screen.getByRole('group', { name: row })).getByRole('button', { name: answer }));
  }

  it('asks each use on its own, adds the church the source does not name, and sends the uses kept', async () => {
    show(HAGIA_SOPHIA);
    expect(await screen.findByText(/each of these, in these years\?/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Was Hagia Sophia each of these, in these years?' }).querySelector('strong')?.textContent)
      .toBe('Hagia Sophia');
    expect(screen.getByRole('button', { name: 'Save: none of these' })).toBeDisabled();
    answerRow('A cathedral 1204', 'Yes');
    answerRow('A mosque 1453', 'Yes');
    answerRow('A mosque 2020', 'Yes');
    answerRow('A mosque 2022', 'No');
    knowFrom(/history says so/);
    expect(screen.getByRole('button', { name: 'Save: 3 uses' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Add a use…' }));
    expect(screen.getByRole('button', { name: 'Save: 3 uses' })).toBeDisabled();
    // The kind's types, and nothing else: a span not in worship is a condition, set in Dates (#3254).
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'What it was' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['Cathedral', 'Church', 'Chapel', 'Baptistery', 'Monastery', 'Mosque', 'Temple', 'Shrine', 'Synagogue', 'Sacred mountain', 'Holy site']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Church' }));
    fireEvent.change(screen.getAllByLabelText('Year')[0], { target: { value: '537' } });
    fireEvent.change(screen.getAllByLabelText('Year')[1], { target: { value: '1453' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add this use' }));
    expect(screen.getByText('Your answer')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save: 4 uses' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(305, expect.objectContaining({
      says: 'used', answer: 'yes', reasonCode: 'place-history',
      uses: {
        current: [],
        confirmed: [0, 1, 2],
        added: [{ what: 'church', from: { year: 537, month: null, day: null }, until: { year: 1453, month: null, day: null } }],
      },
    })));
  });

  it('offers the types of the uses it shows, whichever membership asks: Archaeology\'s end of use beside the mosque', async () => {
    // Not an item: a place in Archaeology whose curator's list holds a mosque since 1950, beside Archaeology's end of 1420.
    const mosque = use(open(on(1950)), 'mosque', 'Q32815');
    show({ ...heldItem(309, 'Hagia Sophia', { ofMembership: false, says: 'used', current: [mosque], proposed: [ended(null, on(1420))] }),
      kind_id: 5, kind_name: 'Archaeology', kind_type: 'site' });
    await screen.findByText(/each of these, in these years\?/);
    fireEvent.click(screen.getByRole('button', { name: 'Add a use…' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'What it was' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['Cathedral', 'Church', 'Chapel', 'Baptistery', 'Monastery', 'Mosque', 'Temple', 'Shrine', 'Synagogue', 'Sacred mountain', 'Holy site']);
  });

  it('records a no where every use is refused and none is added', async () => {
    show(HAGIA_SOPHIA);
    await screen.findByText(/each of these, in these years\?/);
    for (const row of ['A cathedral 1204', 'A mosque 1453', 'A mosque 2020', 'A mosque 2022']) answerRow(row, 'No');
    expect(screen.getByRole('button', { name: 'Save: none of these' })).toBeDisabled();
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: none of these' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalled());
    const body = mockedAnswer.mock.calls[0][1];
    expect(body).toMatchObject({ answer: 'no', reasonCode: 'place-history' });
    expect(body).not.toHaveProperty('uses');
  });
});

describe("a place's uses beside the ones it holds (#3133)", () => {
  const monastery = { ...open(on(1950)), what: 'monastery', useClass: 'Q44613' };
  // The Registan holds another source's end of use of 1420; this source, made up for the test, names a monastery since 1950.
  const END_1420 = ended(null, on(1420));
  const REGISTAN = heldItem(306, 'Registan', {
    ofMembership: false, says: 'used', current: [END_1420], proposed: [monastery],
  });

  function answerRow(row: string, answer: 'Yes' | 'No') {
    fireEvent.click(within(screen.getByRole('group', { name: row })).getByRole('button', { name: answer }));
  }

  it('shows the use the place holds as a row said yes to, and sends it kept beside the monastery', async () => {
    show(REGISTAN);
    await screen.findByText(/each of these, in these years\?/);
    expect(screen.getByText('Readers see this')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'In use' })).getByRole('button', { name: 'Yes' }))
      .toHaveAttribute('aria-pressed', 'true');
    answerRow('A monastery 1950', 'Yes');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: 2 uses' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(306, expect.objectContaining({
      answer: 'yes', uses: { current: [{ use: keyOfUse(END_1420), keep: true }], confirmed: [0], added: [] },
    })));
  });

  it('starts a use the place holds that the card has not shown before at yes, not at the no given to the one it replaced', async () => {
    const showNext = show(REGISTAN);
    await screen.findByText(/each of these, in these years\?/);
    answerRow('In use', 'No');
    // Another curator's answer puts an end of 1500 in the place of 1420 while the card stays open.
    const END_1500 = ended(null, on(1500));
    showNext(heldItem(306, 'Registan', { ofMembership: false, says: 'used', current: [END_1500], proposed: [monastery] }));
    expect(within(screen.getByRole('group', { name: 'In use' })).getByRole('button', { name: 'Yes' }))
      .toHaveAttribute('aria-pressed', 'true');
    answerRow('A monastery 1950', 'Yes');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: 2 uses' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(306, expect.objectContaining({
      uses: { current: [{ use: keyOfUse(END_1500), keep: true }], confirmed: [0], added: [] },
    })));
  });

  it('records a no where the place keeps its own uses and the source\'s are all refused', async () => {
    show(REGISTAN);
    await screen.findByText(/each of these, in these years\?/);
    answerRow('A monastery 1950', 'No');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: 1 use' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalled());
    expect(mockedAnswer.mock.calls[0][1]).toMatchObject({ answer: 'no' });
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('uses');
  });

  it('shows a use the place holds and the source names once, as the place\'s', async () => {
    const mosque = { ...ended(on(1453), on(1931)), what: 'mosque', useClass: 'Q32815' };
    show(heldItem(307, 'Hagia Sophia', { ofMembership: false, says: 'used', current: [mosque], proposed: [mosque, monastery] }));
    await screen.findByText(/each of these, in these years\?/);
    expect(screen.getAllByRole('group', { name: 'A mosque 1453' })).toHaveLength(1);
    answerRow('A monastery 1950', 'Yes');
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: 2 uses' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(307, expect.objectContaining({
      uses: { current: [{ use: keyOfUse(mosque), keep: true }], confirmed: [1], added: [] },
    })));
  });
});

describe('a use list that names no use (#3133)', () => {
  it("asks Göbekli Tepe's end of use as dates, and sends its yes without uses", async () => {
    show(heldItem(308, 'Göbekli Tepe', { ofMembership: false, says: 'used', current: [], proposed: [ended(null, on(-6500))] }));
    expect(screen.queryByText(/each of these, in these years\?/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, take them' }));
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: take the new dates' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalled());
    expect(mockedAnswer.mock.calls[0][1]).toMatchObject({ says: 'used', answer: 'yes' });
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('uses');
  });
});
