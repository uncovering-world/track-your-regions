import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { UnplacedWorkCard as UnplacedWork } from '../../api/reviewQueue';
import { UnplacedWorkCard } from './UnplacedWorkCard';

const api = vi.hoisted(() => ({ answerUnplacedWork: vi.fn(async () => ({})), searchWorkVenues: vi.fn() }));
vi.mock('../../api/reviewQueue', () => api);

const KELLS: UnplacedWork = {
  id: -5, item: 'Q204221', name: 'Book of Kells', type: 'illuminated manuscript', makers: [], imageUrl: null, imageCredit: null,
  wikipedias: 53, statedAt: [], sourceName: 'Art Museums', askedAt: '2026-12-28T09:26:25.000Z',
};
const LIBRARY = { item: 'Q258465', label: 'Trinity College Library', description: 'library in Dublin', placeId: 7, placeName: 'Old Library' };
const ELSEWHERE = { item: 'Q1', label: 'Kells Priory', description: null, placeId: null, placeName: null };

const draw = (onSkip = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UnplacedWorkCard work={KELLS} onDone={vi.fn()} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onSkip;
};
/** Focused first, as a curator's typing is: an unfocused field puts its text back. */
const typeName = (name: string) => {
  const box = screen.getByRole('combobox');
  box.focus();
  fireEvent.change(box, { target: { value: name } });
};
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  api.searchWorkVenues.mockResolvedValue([LIBRARY, ELSEWHERE]);
});

describe('the card of a work no museum is known to show', () => {
  it('records the place picked, by its Wikidata item, in the catalogue\'s own name for it', async () => {
    draw();
    fireEvent.click(button('At a museum or place'));
    expect(button('Save')).toBeDisabled();
    expect(screen.queryByText(/Visitors see it/)).not.toBeInTheDocument();
    typeName('Trinity');
    fireEvent.click(await screen.findByText('library in Dublin · in the catalogue'));
    expect(screen.getByText(/Visitors see it/)).toBeInTheDocument();
    fireEvent.click(button('Save: shown at Old Library'));
    await waitFor(() => expect(api.answerUnplacedWork).toHaveBeenCalledWith('Q204221', { answer: 'shown_at', venue: 'Q258465' }));
  });

  it('says so where the catalogue does not hold the place, and saves nothing', async () => {
    draw();
    fireEvent.click(button('At a museum or place'));
    typeName('Kells');
    fireEvent.click(await screen.findByText('not in the catalogue'));
    expect(screen.getByText(/Kells Priory is not in the catalogue/)).toBeInTheDocument();
    expect(button('Save')).toBeDisabled();
  });

  it('records that it is nowhere to be seen, and passes over with "Not sure"', async () => {
    const onSkip = draw();
    fireEvent.click(button('Not sure'));
    expect(onSkip).toHaveBeenCalledOnce();
    expect(api.answerUnplacedWork).not.toHaveBeenCalled();
    fireEvent.click(button('Nowhere a visitor can go'));
    fireEvent.click(button('Save: nowhere to see it'));
    await waitFor(() => expect(api.answerUnplacedWork).toHaveBeenCalledWith('Q204221', { answer: 'nowhere' }));
  });
});
