/** The lines and pictures of a long list's rows, read as the list comes to them (#3718). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PLACE_CARDS_MAX } from '@tyr/shared/catalogue';
import type { Experience } from '../api/experiences';

const { fetchPlaceCards } = vi.hoisted(() => ({ fetchPlaceCards: vi.fn() }));
vi.mock('../api/experiences', async importOriginal => ({ ...await importOriginal<typeof import('../api/experiences')>(), fetchPlaceCards }));

import { useCardsAhead, usePlaceCard } from './usePlaceCard';

const light = (id: number) => ({ id, name: `Place ${id}`, has_picture: true }) as Experience;
const LIST = Array.from({ length: 300 }, (_, index) => light(index + 1));
const asked = (): number[][] => fetchPlaceCards.mock.calls.map(([ids]) => ids);

function setting() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> };
}

beforeEach(() => {
  fetchPlaceCards.mockReset().mockImplementation(async (ids: number[]) =>
    ids.map(id => ({ id, subtitle: `line ${id}`, image_url: `http://x/${id}.jpg`, image_credit: null })));
});

describe('the card of a row', () => {
  it('is read where the list left it out, once for all the rows that ask together', async () => {
    const { result } = renderHook(() => [usePlaceCard(LIST[0]), usePlaceCard(LIST[1]), usePlaceCard(LIST[0])], setting());
    expect(result.current[0]).toMatchObject({ waits: true, place: { name: 'Place 1' } });
    await waitFor(() => expect(result.current[1]).toMatchObject({ waits: false, place: { subtitle: 'line 2', image_url: 'http://x/2.jpg' } }));
    expect(asked()).toEqual([[1, 2]]);
  });

  it('is the row itself where the list sent it whole', async () => {
    const whole = { id: 5, name: 'Colosseum', subtitle: 'amphitheatre', image_url: null } as Experience;
    const { result } = renderHook(() => usePlaceCard(whole), setting());
    expect(result.current).toEqual({ place: whole, waits: false });
    expect(result.current.place).toBe(whole);
    // Longer than a portion is gathered for, so a request would have gone.
    await new Promise(done => setTimeout(done, 40));
    expect(fetchPlaceCards).not.toHaveBeenCalled();
  });

  it('leaves the row its name where a reader is not offered the place any more', async () => {
    fetchPlaceCards.mockResolvedValue([]);
    const { result } = renderHook(() => usePlaceCard(LIST[0]), setting());
    await waitFor(() => expect(result.current.waits).toBe(false));
    expect(result.current.place).toBe(LIST[0]);
  });
});

describe('a list thrown far', () => {
  it('asks for each portion once, whichever of its rows come up on the way', async () => {
    const { rerender } = renderHook(({ at }) => { usePlaceCard(LIST[at]); useCardsAhead(LIST, at, at); }, { ...setting(), initialProps: { at: 0 } });
    for (const at of [10, 20, 70, 80, 85, 20]) {
      rerender({ at });
      await new Promise(done => setTimeout(done, 20));
    }
    expect(asked().map(ids => ids.length)).toEqual([60, 60]);
  });
});

describe('the cards ahead of a list', () => {
  it('asks for the portion on screen, and for the next as the rows near its end', async () => {
    const { rerender } = renderHook(({ first, last }) => useCardsAhead(LIST, first, last), { ...setting(), initialProps: { first: 0, last: 5 } });
    await waitFor(() => expect(asked()).toEqual([LIST.slice(0, 60).map(({ id }) => id)]));
    rerender({ first: 10, last: 20 });
    rerender({ first: 28, last: 34 });
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(asked()[1]).toEqual(LIST.slice(60, 120).map(({ id }) => id));
  });

  it('never asks for more at once than the server answers', async () => {
    renderHook(() => useCardsAhead(LIST, 0, 200), setting());
    await waitFor(() => expect(asked().flat()).toHaveLength(240));
    expect(Math.max(...asked().map(ids => ids.length))).toBe(PLACE_CARDS_MAX);
  });

  it('asks nothing while no row is on screen', async () => {
    renderHook(() => useCardsAhead(LIST, -1, -1), setting());
    await new Promise(done => setTimeout(done, 40));
    expect(fetchPlaceCards).not.toHaveBeenCalled();
  });
});
