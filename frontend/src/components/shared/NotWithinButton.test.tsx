/**
 * A curator's no to a place lying within another (#2125): the column's card
 * says why it stands on the square, and the button records the no for the
 * pair the line names.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { sentence } from '../../test/sentence';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ refuseLiesWithin: vi.fn().mockResolvedValue({ proposalId: 7, innerId: 11642, outerId: 41138 }) }));

import { refuseLiesWithin } from '../../api/curation';
import NotWithinButton from './NotWithinButton';

const SQUARE = { id: 41138, name: 'Palace Square', square: true, basis: 'point' as const, kind_id: 9, regions: [], may_refuse: true };

describe("a curator's no to lying within", () => {
  it('says how the place lies in the other, and records the no for that pair', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NotWithinButton placeId={11642} outer={SQUARE} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(sentence('Its point is inside the outline of Palace Square.'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not on it' }));
    await waitFor(() => expect(refuseLiesWithin).toHaveBeenCalledWith(11642, 41138));
  });

  it('asks "Not within it" of a place that is no square', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NotWithinButton placeId={5001} outer={{ ...SQUARE, id: 37, name: 'Museum Island', square: false }} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('button', { name: 'Not within it' })).toBeTruthy();
  });
});
