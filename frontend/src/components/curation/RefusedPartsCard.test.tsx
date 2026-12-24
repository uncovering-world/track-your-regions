/**
 * The turned-down parts at the foot of the review page (#859), and their take-back while
 * it is sent (#2718): the pressed button works, the card's other take-backs wait, and a
 * refusal comes back as one line on the card. The object is the Bilbao Fine Arts Museum
 * of the withdrawn-points tests; its point and work are the fixture's own.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  unrefuseContents: vi.fn(),
}));

import { unrefuseContents } from '../../api/curation';
import { RefusedPartsCard } from './RefusedPartsCard';

const mockedUnrefuse = vi.mocked(unrefuseContents);

beforeEach(() => {
  mockedUnrefuse.mockReset().mockResolvedValue({ locationsRestored: 1, treasureLinksRestored: 0 } as Awaited<ReturnType<typeof unrefuseContents>>);
});

type RefusedPoint = NonNullable<ReviewQueueItem['refused_points']>[number];
type RefusedWork = NonNullable<ReviewQueueItem['refused_works']>[number];

const POINT: RefusedPoint = {
  id: 13211, placeId: 900, name: 'Riverside entrance', externalRef: 'Q127064', latitude: null, longitude: null,
  refusedAt: '2026-08-15T09:12:00.000Z', refusedBy: null, note: null, missingSince: null, visited: false, membershipId: 41,
};

const WORK: RefusedWork = {
  id: 880, name: 'Portrait of a lady', artists: [], attributedArtists: [], artistsCurated: false, made: null,
  refusedAt: '2026-08-15T09:12:00.000Z', refusedBy: null, note: null, missingSince: null, membershipId: 41,
};

function item(over: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  return {
    id: 1592, external_id: 'Q127064', name: 'Bilbao Fine Arts Museum', kind_id: 2, kind_name: 'Art Museums', kind_type: null,
    missing_since: null, source_membership: 'present', gone: false, kind: 'refused-parts', proposed: null,
    takeable: true, refused_points: [POINT], refused_works: [WORK],
    ...over,
  } as ReviewQueueItem;
}

function renderCard(over: Partial<ReviewQueueItem> = {}, onDone: (message?: string) => void = () => {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RefusedPartsCard item={item(over)} onDone={onDone} />
    </QueryClientProvider>,
  );
}

describe('a take-back of a turned-down part', () => {
  it('asks about the point again through its membership, and tells the page what came back', async () => {
    const onDone = vi.fn();
    renderCard({}, onDone);

    fireEvent.click(screen.getAllByRole('button', { name: 'Ask about it again' })[0]);

    await waitFor(() => expect(mockedUnrefuse).toHaveBeenCalledWith(1592, { recordIds: [13211], membershipId: 41 }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 point under Bilbao Fine Arts Museum is asked about again. The point counts toward its regions again, and publishing it is what shows it.',
    ));
  });

  it('marks the pressed take-back as working and holds the card\'s other', async () => {
    mockedUnrefuse.mockImplementation(() => new Promise(() => {}));
    renderCard();

    const [point, work] = screen.getAllByRole('button', { name: 'Ask about it again' });
    fireEvent.click(work);

    await waitFor(() => expect(work).toHaveAttribute('aria-busy', 'true'));
    expect(point).toBeDisabled();
  });

  it('says on the card why a take-back was not saved, and tells the page nothing', async () => {
    mockedUnrefuse.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    const onDone = vi.fn();
    renderCard({}, onDone);

    fireEvent.click(screen.getAllByRole('button', { name: 'Ask about it again' })[0]);

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
    expect(screen.getAllByRole('button', { name: 'Ask about it again' })[0]).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('offers no take-back while the place itself is the open question', () => {
    renderCard({ takeable: false, object_admission: 'refused' });

    for (const button of screen.getAllByRole('button', { name: 'Ask about it again' })) expect(button).toBeDisabled();
  });
});
