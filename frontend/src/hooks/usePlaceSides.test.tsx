import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { mockFetchSides, mockAnswer } = vi.hoisted(() => ({ mockFetchSides: vi.fn(), mockAnswer: vi.fn() }));
vi.mock('../api/visited', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/visited')>()),
  fetchPlaceSides: mockFetchSides,
  answerPlaceSide: mockAnswer,
}));
vi.mock('./useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));

import { usePlaceSides } from './usePlaceSides';
import { ApiError } from '../api/fetchUtils';
import { useRefusedVisit } from '../components/shared/visitRefusals';
import { forgetTraveller } from '../components/shared/visitRemovals';

const EUROPE = 6737;
const QUEENSLAND = 6338;
const ORESUND = 40698;
const REEF = 411;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('usePlaceSides — which side of a place in two regions (#2892)', () => {
  it('asks on the region holding all of its sides until one is said, and keeps the place for its card', async () => {
    mockFetchSides.mockResolvedValue([
      { experienceId: ORESUND, name: 'Øresund Bridge', askedOn: [EUROPE], sides: [
        { id: 6855, name: 'Hovedstaden', ticked: false }, { id: 7313, name: 'Skåne', ticked: false }] },
      { experienceId: REEF, name: 'Great Barrier Reef', askedOn: [QUEENSLAND], sides: [
        { id: 6358, name: 'Cook', ticked: true }, { id: 6372, name: 'Isaac', ticked: false }] },
    ]);

    const { result } = renderHook(() => usePlaceSides(5), { wrapper });

    await waitFor(() => expect(result.current.places).toHaveLength(2));
    expect(mockFetchSides).toHaveBeenCalledWith(5);
    expect(result.current.askedOn(EUROPE).map(place => place.name)).toEqual(['Øresund Bridge']);
    // The reef's side is said: its region asks no more, and its card still says where.
    expect(result.current.askedOn(QUEENSLAND)).toEqual([]);
    expect(result.current.placeOf(REEF)?.sides[0].ticked).toBe(true);
    expect(result.current.placeOf(12345)).toBeUndefined();
  });

  it('answers a side by the place and the region picked', async () => {
    mockFetchSides.mockResolvedValue([]);
    mockAnswer.mockResolvedValue({ region_id: 7313, marked_at: '2026-12-13T10:00:00.000Z', notes: null, ticked: [] });

    const { result } = renderHook(() => usePlaceSides(5), { wrapper });
    act(() => result.current.answerSides(ORESUND, [7313]));

    await waitFor(() => expect(mockAnswer).toHaveBeenCalledWith(ORESUND, 7313));
  });

  it('answers both sides of the bridge in one step, one after the other (#3041)', async () => {
    mockFetchSides.mockResolvedValue([]);
    mockAnswer.mockClear().mockResolvedValue({ region_id: 7313, marked_at: '2026-12-14T10:00:00.000Z', notes: null, ticked: [] });

    const { result } = renderHook(() => usePlaceSides(5), { wrapper });
    act(() => result.current.answerSides(ORESUND, [6855, 7313]));

    await waitFor(() => expect(mockAnswer.mock.calls).toEqual([[ORESUND, 6855], [ORESUND, 7313]]));
  });

  it('sends the second side only once the first is answered, and none after a refused one', async () => {
    mockFetchSides.mockResolvedValue([]);
    let answerFirst: (value: unknown) => void = () => {};
    mockAnswer.mockReset()
      .mockImplementationOnce(() => new Promise(resolve => { answerFirst = resolve; }))
      .mockRejectedValueOnce(new ApiError('No visit on this place', 404, 'No visit on this place', undefined))
      .mockResolvedValue({ region_id: 6857, marked_at: '2026-12-15T10:00:00.000Z', notes: null, ticked: [] });

    const { result } = renderHook(() => usePlaceSides(5), { wrapper });
    act(() => result.current.answerSides(ORESUND, [6855, 7313, 6857]));

    await waitFor(() => expect(mockAnswer).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mockAnswer).toHaveBeenCalledTimes(1);
    answerFirst({ region_id: 6855, marked_at: '2026-12-15T10:00:00.000Z', notes: null, ticked: [] });
    await waitFor(() => expect(mockAnswer).toHaveBeenCalledTimes(2));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mockAnswer.mock.calls).toEqual([[ORESUND, 6855], [ORESUND, 7313]]);
  });

  it('stops the remaining sides once another account signs in, keeping the ones written', async () => {
    mockFetchSides.mockResolvedValue([]);
    // The first side's answer arrives after the traveller signed out.
    mockAnswer.mockClear().mockImplementationOnce(async () => {
      forgetTraveller();
      return { region_id: 6855, marked_at: '2026-12-15T10:00:00.000Z', notes: null, ticked: [] };
    });

    const { result } = renderHook(() => usePlaceSides(5), { wrapper });
    act(() => result.current.answerSides(ORESUND, [6855, 7313]));

    await waitFor(() => expect(mockAnswer).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mockAnswer.mock.calls).toEqual([[ORESUND, 6855]]);
  });

  it('says the visit or the region is gone on a 404, never that the place is no longer offered', async () => {
    mockFetchSides.mockResolvedValue([]);
    mockAnswer.mockRejectedValue(new ApiError('No visit on this place', 404, 'No visit on this place', undefined));

    const { result } = renderHook(() => ({ sides: usePlaceSides(5), refused: useRefusedVisit(7) }), { wrapper });
    act(() => result.current.sides.answerSides(ORESUND, [7313]));

    await waitFor(() => expect(result.current.refused?.message).toBe(
      'Your visit to this place, or a region you chose, is gone, so nothing from that region on was saved. Reload the page to see your visits as they are now.',
    ));
  });

  it('says only the sides from the refused one on went unsaved when the session could not be renewed', async () => {
    mockFetchSides.mockResolvedValue([]);
    mockAnswer.mockReset()
      .mockResolvedValueOnce({ region_id: 6855, marked_at: '2026-12-15T10:00:00.000Z', notes: null, ticked: [] })
      .mockRejectedValueOnce(new ApiError(
        'Your session could not be renewed just now, so nothing was done. Try again in a moment.', 503, undefined, 'SESSION_UNREACHABLE',
      ));

    const { result } = renderHook(() => ({ sides: usePlaceSides(5), refused: useRefusedVisit(7) }), { wrapper });
    act(() => result.current.sides.answerSides(ORESUND, [6855, 7313]));

    await waitFor(() => expect(result.current.refused?.message).toBe(
      'Your session could not be renewed just now, so nothing from that region on was saved. Try again in a moment.',
    ));
  });

  it('reads nothing for a world view that holds no visits', () => {
    mockFetchSides.mockClear();
    renderHook(() => usePlaceSides(undefined), { wrapper });

    expect(mockFetchSides).not.toHaveBeenCalled();
  });
});
