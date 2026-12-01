/**
 * Tests for a place one kind's source stopped listing while another still
 * lists it (#1264): the Capitoline Museums, dropped by the Archaeology run and
 * by a World Heritage run, still listed as an art museum.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  setExperienceState: vi.fn(),
}));

import { setExperienceState } from '../../api/curation';
import { KindMissingCard } from './KindMissingCard';
import { asksOfKinds } from './kindQuestions';
import { AnswerBenchContext, type AnswerRow } from '../../hooks/useReviewAnswer';

const mockedState = vi.mocked(setExperienceState);

beforeEach(() => {
  mockedState.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof setExperienceState>>);
});

function kind(over: Partial<ReviewQueueItem>): ReviewQueueItem {
  return {
    id: 6214, external_id: 'Q207694', name: 'Capitoline Museums', kind_id: 5, kind_name: 'Archaeology', kind_type: null,
    missing_since: '2026-10-01T10:00:00Z', source_membership: 'present', gone: false,
    kind: 'missing', proposed: null, membership_id: 21, seen_in: ['Art Museums'], list_kept_outside: false,
    ...over,
  };
}

const ITEMS = [
  kind({}),
  kind({ membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites', kind_type: null, list_kept_outside: true }),
];

function renderCard(items: ReviewQueueItem[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <KindMissingCard items={items} onDone={() => {}} />
    </QueryClientProvider>,
  );
}

function sectionOf(kindName: string): HTMLElement {
  return screen.getByText(`${kindName}’s source no longer lists this place`).parentElement!;
}

describe('a kind whose source stopped listing a place', () => {
  it("names each membership's kind with its type in the head's quiet line (#2217, #2703)", () => {
    renderCard([kind({}), kind({ membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites', kind_type: 'cultural' })]);

    expect(screen.getByText('Archaeology · World Heritage Sites, cultural')).toBeInTheDocument();
  });

  it('asks whether the place is still of that kind, saying where readers still see it', () => {
    renderCard(ITEMS);

    const archaeology = within(sectionOf('Archaeology'));
    expect(archaeology.getByText(/Readers still see it under Art Museums\./))
      .toBeInTheDocument();
    expect(archaeology.getByRole('button', { name: 'No longer Archaeology — take it out of that list' }))
      .toBeInTheDocument();
    // A World Heritage Site asks whether the List removed it.
    expect(screen.getByText('Was Capitoline Museums removed from the List?')).toBeInTheDocument();
    // Whether the place still stands is the place's card, not a kind's.
    expect(screen.queryByRole('button', { name: /no longer exists/i })).toBeNull();
  });

  it('answers under its own membership, with the kind as the card showed it', async () => {
    renderCard(ITEMS);

    fireEvent.click(within(sectionOf('Archaeology')).getByRole('button', { name: /^No longer Archaeology/ }));

    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(6214, {
      membership: 'former',
      note: undefined,
      membershipId: 21,
      expected: { membership: 'present', flagged: true },
    }));
  });

  it('asks whether the List removed a World Heritage Site, and sends the day with "Yes, removed" (#2648)', async () => {
    // Liverpool: Wikidata states its designation ended on 21 July 2021.
    renderCard([kind({
      id: 9741, name: 'Liverpool – Maritime Mercantile City', membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites',
      list_kept_outside: true, seen_in: [],
      listing_end_offer: { wikidata: { year: 2021, month: 7, day: 21, item: 'Q2021552', label: 'Liverpool – Maritime Mercantile City' } },
    })]);

    expect(screen.getByText('Was Liverpool – Maritime Mercantile City removed from the List?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, removed' }));

    await waitFor(() => expect(mockedState).toHaveBeenCalledWith(9741, expect.objectContaining({
      membership: 'former', membershipId: 23, listingEnded: { year: 2021, month: 7, day: 21 },
    })));
  });

  it('asks no day of a kind that takes a delisted place out', () => {
    renderCard([kind({ listing_end_offer: undefined })]);
    expect(screen.queryByRole('combobox', { name: 'Removed on' })).toBeNull();
  });

  it('tells a kind\'s row from the place\'s own', () => {
    expect(asksOfKinds(ITEMS)).toBe(true);
    expect(asksOfKinds([kind({ membership_id: undefined })])).toBe(false);
  });
});

/**
 * The answer shows at once that it was taken (#2718): the pressed button works, the
 * card's other answers wait, and a refusal comes back as one line on the card.
 */
describe('an answer to a kind that lost a place, while it is sent', () => {
  function fakeStage() {
    return {
      stepAside: vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null })),
      saved: vi.fn(), refused: vi.fn(),
      refusalFor: vi.fn(() => null), clearRefusal: vi.fn(),
    };
  }

  function onBench(items: ReviewQueueItem[], stage: ReturnType<typeof fakeStage>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <AnswerBenchContext.Provider value={{ row: { key: 'missing:6214', id: 6214, name: 'Capitoline Museums' }, stage }}>
          <KindMissingCard items={items} onDone={() => {}} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
  }

  it('marks the pressed answer as working and holds the other', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    renderCard([kind({})]);

    const out = screen.getByRole('button', { name: /^No longer Archaeology/ });
    fireEvent.click(out);

    await waitFor(() => expect(out).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: /^False alarm/ })).toBeDisabled();
  });

  it('says on the card why an answer was not saved, and tells the page nothing', async () => {
    mockedState.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    const onDone = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <KindMissingCard items={[kind({})]} onDone={onDone} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^False alarm/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('steps a one-kind card aside under the answer given', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench([kind({})], stage);

    fireEvent.click(screen.getByRole('button', { name: /^No longer Archaeology/ }));

    await waitFor(() => expect(stage.stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 6214 }), 'Taken out'));
  });

  it('keeps a card of two kinds standing, the World Heritage section included', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench(ITEMS, stage);

    const stillListed = screen.getByRole('button', { name: 'No, still listed' });
    fireEvent.click(stillListed);

    await waitFor(() => expect(stillListed).toHaveAttribute('aria-busy', 'true'));
    expect(stage.stepAside).not.toHaveBeenCalled();
  });
});
