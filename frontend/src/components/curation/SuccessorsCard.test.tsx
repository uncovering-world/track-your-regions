/**
 * The review page's card for what replaced a place (#3022): one question a
 * pair, with the statement it was read from, answered through the curate
 * dialog's own calls, gone place first.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { sayReplacedBy, takeReplacedByOff } from '../../api/parts';
import { SuccessorsCard } from './SuccessorsCard';

vi.mock('../../api/parts', () => ({ sayReplacedBy: vi.fn(), takeReplacedByOff: vi.fn() }));
vi.mock('../../utils/queryInvalidation', () => ({ invalidateExperiences: vi.fn() }));
vi.mock('./CuratePlaceButton', () => ({ CuratePlaceButton: () => null }));

const year = (from: number) => ({ year: from, month: null, day: null, span: null, circa: false });
const DOME = { id: 21, name: 'Dome of the Rock', from: year(691), until: null, kind_id: 4, regions: [{ id: 9, name: 'Jerusalem', world_view_id: 5 }], property: 'P167', item: 'Q728428' };
const MOSQUE = { id: 22, name: 'Al-Aqsa Mosque', from: null, until: null, kind_id: 4, regions: [], property: 'P1398', item: 'Q12192963' };
const TEMPLE = {
  id: 20, external_id: 'Q728428', name: 'Second Temple', kind_id: 4, kind_name: 'Places of worship', kind: 'successors',
  proposed: null, missing_since: null, source_membership: 'present', gone: true, successor_proposals: [DOME, MOSQUE],
} as unknown as ReviewQueueItem;

function renderCard(onDone = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><SuccessorsCard item={TEMPLE} onDone={onDone} /></MemoryRouter>
    </QueryClientProvider>,
  );
  return onDone;
}

describe('the card for what replaced a place (#3022)', () => {
  beforeEach(() => {
    vi.mocked(sayReplacedBy).mockReset().mockResolvedValue({ goneId: 20, successorId: 21 });
    vi.mocked(takeReplacedByOff).mockReset().mockResolvedValue({ goneId: 20, successorId: 22 });
  });

  it('asks about each successor apart, and links the statement it was read from', () => {
    renderCard();
    expect(screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual([
      'Does Dome of the Rock stand where Second Temple stood?', 'Does Al-Aqsa Mosque stand where Second Temple stood?',
    ]);
    expect(screen.getByText(/there since AD 691/)).toBeInTheDocument();
    // The way to the other place, on a page where no world view is open.
    expect(screen.getByRole('link', { name: 'Dome of the Rock' })).toHaveAttribute('href', expect.stringMatching(/^\/wv\/5\S*\/r\/9\S*\/e\/21/));
    expect(screen.getByRole('link', { name: 'structure replaced by (P167)' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q728428#P167');
    expect(screen.getByRole('link', { name: 'structure replaces (P1398)' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q12192963#P1398');
  });

  it('records a yes on the pair it was asked of', async () => {
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Dome of the Rock stands there' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Dome of the Rock stands where Second Temple stood'));
    expect(sayReplacedBy).toHaveBeenCalledWith(20, 21);
    expect(takeReplacedByOff).not.toHaveBeenCalled();
  });

  it('records a no', async () => {
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'No, Al-Aqsa Mosque does not stand there' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Al-Aqsa Mosque does not stand where Second Temple stood'));
    expect(takeReplacedByOff).toHaveBeenCalledWith(20, 22);
  });
});
