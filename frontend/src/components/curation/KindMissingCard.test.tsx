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

const mockedState = vi.mocked(setExperienceState);

beforeEach(() => {
  mockedState.mockReset().mockResolvedValue({} as Awaited<ReturnType<typeof setExperienceState>>);
});

function kind(over: Partial<ReviewQueueItem>): ReviewQueueItem {
  return {
    id: 6214, external_id: 'Q207694', name: 'Capitoline Museums', kind_id: 5, kind_name: 'Archaeology', kind_type: null,
    missing_since: '2026-10-01T10:00:00Z', source_membership: 'present', gone: false,
    kind: 'missing', proposed: null, membership_id: 21, seen_in: ['Art Museums'], kept_as_former: false,
    ...over,
  };
}

const ITEMS = [
  kind({}),
  kind({ membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites', kind_type: null, kept_as_former: true }),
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
  it('names each membership\'s kind with its type on its chip, and says where a type is not set (#2217)', () => {
    renderCard([kind({}), kind({ membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites', kind_type: 'cultural' })]);

    expect(screen.getByText('World Heritage Sites · Cultural')).toBeInTheDocument();
    expect(screen.getByText('Archaeology · type not set')).toBeInTheDocument();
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
      expected: { membership: 'present', gone: false, flagged: true },
    }));
  });

  it('asks whether the List removed a World Heritage Site, and sends the day with "Yes, removed" (#2648)', async () => {
    // Liverpool: Wikidata states its designation ended on 21 July 2021.
    renderCard([kind({
      id: 9741, name: 'Liverpool – Maritime Mercantile City', membership_id: 23, kind_id: 1, kind_name: 'World Heritage Sites',
      kept_as_former: true, seen_in: [],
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
