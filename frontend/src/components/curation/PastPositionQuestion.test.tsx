/**
 * The question a source's past position asks (#2893): the Arch of
 * Neutrality's item states central Ashgabat from 12 December 1998 until 2010.
 * The card shows the old site beside today's, asks "Did Arch of Neutrality
 * stand at the old site from … until 2010?", and records only from its one
 * button, which says what: "Save: stood at the old site until 2010".
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { PeriodDate } from '../shared/periodWords';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerHeldPeriod: vi.fn(),
}));

import { answerHeldPeriod } from '../../api/curation';
import { HeldPeriodCard } from './HeldPeriodCard';

const mockedAnswer = vi.mocked(answerHeldPeriod);

const on = (year: number, month: number | null = null, day: number | null = null): PeriodDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });

const ARCH = {
  id: 1575, external_id: 'Q2564552', name: 'Arch of Neutrality', kind_id: 6, kind_name: 'Monuments & memorials', kind_type: null,
  missing_since: null, source_membership: 'present', gone: false, kind: 'held-periods', proposed: null,
  held_period: {
    recordId: 15750, ofMembership: false, says: 'sited', source: 'Wikidata', askedAt: '2026-11-23T00:00:00Z',
    today: { latitude: 37.8822, longitude: 58.3333, region: 'Ashgabat' },
    current: [],
    proposed: [{ from: on(1998, 12, 12), ended: true, until: on(2010), ending: null, at: { latitude: 37.9369, longitude: 58.38, region: 'Ashgabat' } }],
  },
} as unknown as ReviewQueueItem;

/** Renders the card and waits for its question, which is a chunk of its own. */
async function show(onSkip?: () => void, items: ReviewQueueItem[] = [ARCH]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HeldPeriodCard items={items} onDone={() => {}} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Other dates…' });
}

function knowFrom(reason: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
}

beforeEach(() => {
  mockedAnswer.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof answerHeldPeriod>>);
});

describe('a past position a source states (#2893)', () => {
  it('shows the old site beside today\'s, and asks its question naming its value, with four answers', async () => {
    await show(() => {});
    expect(screen.getByText('37.9369, 58.3800')).toBeInTheDocument();
    expect(screen.getByText('37.8822, 58.3333')).toBeInTheDocument();
    expect(screen.getByText('Stands there today')).toBeInTheDocument();
    expect(screen.getByText(/km apart/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Did Arch of Neutrality stand at the old site from .*1998 until 2010\?$/ })).toBeInTheDocument();
    for (const name of ['No, never there', 'Yes, it stood there', 'Other dates…', 'Not sure']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('records the yes from its one button, the source\'s days kept as they stand', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, it stood there' }));
    const save = screen.getByRole('button', { name: 'Save: stood at the old site until 2010' });
    expect(save).toBeDisabled();
    knowFrom(/history says so/);
    expect(mockedAnswer).not.toHaveBeenCalled();
    fireEvent.click(save);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1575, expect.objectContaining({
      recordId: 15750, says: 'sited', answer: 'yes', reasonCode: 'place-history',
    })));
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('until');
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('from');
  });

  it('records the no with its own reasons', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'No, never there' }));
    knowFrom(/same spot/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: never stood at the old site' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1575, expect.objectContaining({ answer: 'no', reasonCode: 'same-spot' })));
  });

  it('asks when it stood there on "Other dates…"', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Other dates…' }));
    expect(screen.getByText('When did it stand there?')).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toBeInTheDocument();
    expect(screen.getByLabelText('Until')).toBeInTheDocument();
  });

  it('keeps a start its source dates to a decade when only the end is changed', async () => {
    const decade = { ...on(1990), span: 'decade' } as PeriodDate;
    const site = { ...ARCH.held_period!.proposed[0], from: decade };
    await show(undefined, [{ ...ARCH, held_period: { ...ARCH.held_period!, proposed: [site] } } as unknown as ReviewQueueItem]);
    fireEvent.click(screen.getByRole('button', { name: 'Other dates…' }));
    expect(screen.getByRole('combobox', { name: 'From' })).toHaveTextContent('1990s');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Until' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Another date…' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2011' } });
    knowFrom(/history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: stood at the old site from 1990s until 2011' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalled());
    expect(mockedAnswer.mock.calls[0][1]).not.toHaveProperty('from');
    expect(mockedAnswer.mock.calls[0][1]).toMatchObject({ until: { year: 2011 } });
  });

  it('passes over to the next place on "Not sure", writing nothing', async () => {
    const onSkip = vi.fn();
    await show(onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('offers "Not sure" on a card that asks another list beside it', async () => {
    const built = { ...ARCH, held_period: { ...ARCH.held_period!, says: 'standing', today: null } } as unknown as ReviewQueueItem;
    const onSkip = vi.fn();
    await show(onSkip, [ARCH, built]);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
  });

  it('calls a gone place\'s own site its last one, never where it stands today', async () => {
    // The Arch, were it taken down for good: its second site is its last, not one it stands at.
    await show(undefined, [{ ...ARCH, gone: true } as ReviewQueueItem]);
    expect(screen.getByText('Last site')).toBeInTheDocument();
    expect(screen.getByText('No longer stands')).toBeInTheDocument();
    expect(screen.queryByText('Stands there today')).not.toBeInTheDocument();
  });
});
