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

function show(item: ReviewQueueItem) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HeldPeriodCard items={[item]} onDone={() => {}} />
    </QueryClientProvider>,
  );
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
    expect(screen.getByText('Do Gemäldegalerie\'s dates change?')).toBeTruthy();
    const row = screen.getByRole('row', { name: /Founded/ });
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Founded', '1830', '1998']);
    expect(screen.queryByRole('row', { name: /Built/ })).toBeNull();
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
    expect(screen.getByText("Do Old Mill's dates change?")).toBeInTheDocument();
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
