/**
 * A place's trip writes (#2120): whether the last one failed, for the
 * section to say so, until the next one starts, and that a trip dated or
 * removed on the card is never asked about as the offer's guess.
 */
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTrips } from './useTrips';
import { FRESH_SESSION, forgetSession, readSession, writeSession } from './dateOffer';

const api = vi.hoisted(() => ({ add: vi.fn(), change: vi.fn(), remove: vi.fn(), restore: vi.fn() }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));
vi.mock('../../../api/trips', () => ({
  fetchTrips: async (visitOf: { of: 'place'; id: number }) => ({ visitOf, visited: true, trips: [] }),
  addTrip: api.add,
  changeTrip: api.change,
  removeTrip: api.remove,
  restoreTrip: api.restore,
  restoreVisits: vi.fn(),
}));

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const MARCH_2022 = { year: 2022, month: 3, day: null };
const UFFIZI = { of: 'place' as const, id: 9461 };

describe("a place's trip writes", () => {
  it('say the last one failed, until the next one starts', async () => {
    const { result } = renderHook(() => useTrips(UFFIZI), { wrapper });
    expect(result.current.failed).toBe(false);

    api.add.mockRejectedValue(new Error('Network error'));
    act(() => result.current.add(MARCH_2022));
    await waitFor(() => expect(result.current.failed).toBe(true));

    api.change.mockResolvedValue({ success: true });
    act(() => result.current.change({ tripId: 1, date: MARCH_2022 }));
    await waitFor(() => expect(result.current.failed).toBe(false));
  });

  it('take a trip dated or removed on the card out of the guesses the offer would ask about', async () => {
    const guess = (trip: number) => ({ trip, visit: 'place:9461', label: 'Uffizi Gallery', lat: 43.77, lon: 11.26, time: 0, date: MARCH_2022 });
    writeSession({ ...FRESH_SESSION, guesses: [guess(1), guess(2), guess(3)] }, 7);
    const { result } = renderHook(() => useTrips(UFFIZI), { wrapper });

    api.change.mockResolvedValue({ success: true });
    act(() => result.current.change({ tripId: 1, date: MARCH_2022 }));
    api.remove.mockResolvedValue({ success: true });
    await waitFor(() => expect(readSession(7).guesses.map(g => g.trip)).toEqual([2, 3]));
    act(() => result.current.remove(2));
    await waitFor(() => expect(readSession(7).guesses.map(g => g.trip)).toEqual([3]));
    forgetSession();
  });

  it("put a removed trip back with the removal's answer, a work's venue included, never as a new date (#2890)", async () => {
    const MONA_LISA = { of: 'work' as const, id: 31 };
    const removed = {
      success: true as const, visitOf: MONA_LISA, venueId: 12,
      trip: { id: 5, year: 2015, month: null, day: null, createdAt: null, doesNotFit: null },
    };
    api.restore.mockResolvedValue({ success: true, visitOf: MONA_LISA, trip: removed.trip });
    const { result } = renderHook(() => useTrips(MONA_LISA, 40), { wrapper });
    act(() => result.current.restore(removed));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith(MONA_LISA, removed));
  });
});
