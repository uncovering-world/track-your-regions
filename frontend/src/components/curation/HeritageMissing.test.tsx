/**
 * Tests for a World Heritage Site UNESCO's list stopped naming, as its missing
 * card asks about it (#2648). Liverpool – Maritime Mercantile City is the case:
 * Wikidata states its designation ended on 21 July 2021, and the list stopped
 * naming it on 3 August 2021. The card's three answers are Wikidata's day,
 * another day, and still listed.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  setExperienceState: vi.fn(),
}));

import { setExperienceState } from '../../api/curation';
import { HeritageMissingAnswer, heritageMissingQuestion, listingDayOf } from './HeritageMissing';

const mockedState = vi.mocked(setExperienceState);
beforeEach(() => {
  mockedState.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof setExperienceState>>);
});

const LIVERPOOL_ENDED = { year: 2021, month: 7, day: 21 };
const NOTHING_TYPED = { year: '', month: '', day: '' };

const item = (offer: { year: number; month: number | null; day: number | null; item: string; label: string | null } | null) => ({
  id: 9741, name: 'Liverpool – Maritime Mercantile City', missing_since: '2021-08-03T08:00:00Z',
  source_membership: 'present', gone: false, listing_end_offer: { wikidata: offer },
}) as unknown as ReviewQueueItem;

const WIKIDATA = { ...LIVERPOOL_ENDED, item: 'Q2021552', label: 'Liverpool – Maritime Mercantile City' };

function renderAnswer(of: ReviewQueueItem, membershipId?: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <HeritageMissingAnswer item={of} onDone={() => {}} membershipId={membershipId} />
    </QueryClientProvider>,
  );
}

/** Open the ▾ list and pick the option whose words match. */
function pick(words: RegExp) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Removed on' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(words));
}

describe('listingDayOf', () => {
  it('sends Wikidata\'s day, none where it is not known, and a typed day only once it is one', () => {
    expect(listingDayOf('wikidata', LIVERPOOL_ENDED, NOTHING_TYPED)).toEqual(LIVERPOOL_ENDED);
    expect(listingDayOf('unknown', LIVERPOOL_ENDED, NOTHING_TYPED)).toBeNull();
    expect(listingDayOf('other', null, NOTHING_TYPED)).toBeUndefined();
    // The Dresden Elbe Valley: Wikidata gives the year alone.
    expect(listingDayOf('other', null, { year: '2009', month: '', day: '' })).toEqual({ year: 2009, month: null, day: null });
    expect(listingDayOf('other', null, { year: '2021', month: '7', day: '21' })).toEqual(LIVERPOOL_ENDED);
    // A day with no month is not kept, and a day past the 31st is not one.
    expect(listingDayOf('other', null, { year: '2021', month: '', day: '21' })).toEqual({ year: 2021, month: null, day: null });
    expect(listingDayOf('other', null, { year: '2021', month: '7', day: '32' })).toBeUndefined();
    // A day the month does not have, the leap day of a common year, and a day still ahead.
    expect(listingDayOf('other', null, { year: '2021', month: '2', day: '31' })).toBeUndefined();
    expect(listingDayOf('other', null, { year: '2021', month: '2', day: '29' })).toBeUndefined();
    expect(listingDayOf('other', null, { year: '2020', month: '2', day: '29' })).toEqual({ year: 2020, month: 2, day: 29 });
    expect(listingDayOf('other', null, { year: '2999', month: '', day: '' })).toBeUndefined();
  });
});

describe('the question a missing World Heritage Site asks', () => {
  it('opens with what it asks and the day the list was read without it', () => {
    const { question, line } = heritageMissingQuestion(item(WIKIDATA));
    expect(question).toBe('Was Liverpool – Maritime Mercantile City removed from the List?');
    // The day in the reader's locale: "3 Aug 2021" or "Aug 3, 2021".
    expect(line).toMatch(/^Not on UNESCO’s list as read on (3 Aug|Aug 3),? 2021\.$/);
  });
});

describe('HeritageMissingAnswer', () => {
  it('offers Wikidata\'s day first, links the page it was read from, and sends it with "Yes, removed"', async () => {
    renderAnswer(item(WIKIDATA), 23);

    expect(screen.getByRole('combobox', { name: 'Removed on' })).toHaveTextContent(/(21 Jul|Jul 21),? 2021/);
    expect(screen.getByRole('link', { name: 'From Wikidata: Liverpool – Maritime Mercantile City' }))
      .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q2021552');
    fireEvent.click(screen.getByRole('button', { name: 'Yes, removed' }));

    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(9741, expect.objectContaining({
      membership: 'former', membershipId: 23, listingEnded: LIVERPOOL_ENDED,
    })));
  });

  it('holds "Yes, removed" while another date is not a day yet, and sends the day typed', async () => {
    renderAnswer(item(WIKIDATA));

    pick(/Another date/);
    expect(screen.getByRole('button', { name: 'Yes, removed' })).toBeDisabled();
    // The day waits for a month: a day of no month is no day.
    expect(screen.getByRole('textbox', { name: 'Day' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Year' }), { target: { value: '2021' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, removed' }));

    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(9741, expect.objectContaining({
      membership: 'former', listingEnded: { year: 2021, month: null, day: null },
    })));
  });

  it('starts on another date where Wikidata states no end, and sends none where the day is not known', async () => {
    renderAnswer(item(null));

    expect(screen.getByRole('combobox', { name: 'Removed on' })).toHaveTextContent('Another date…');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    pick(/Not known/);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, removed' }));

    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(9741, expect.objectContaining({
      membership: 'former', listingEnded: null,
    })));
  });

  it('sends no day with "No, still listed": the source missed it', async () => {
    renderAnswer(item(WIKIDATA));

    fireEvent.click(screen.getByRole('button', { name: 'No, still listed' }));

    await waitFor(() => expect(mockedState).toHaveBeenCalled());
    expect(mockedState.mock.calls[0][1]).toMatchObject({ membership: 'present' });
    expect(mockedState.mock.calls[0][1]).not.toHaveProperty('listingEnded');
  });
});
