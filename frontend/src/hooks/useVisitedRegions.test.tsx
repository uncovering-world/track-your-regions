import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { mockFetchStates, mockMark, mockUnmark, mockNoteTicked } = vi.hoisted(() => ({
  mockFetchStates: vi.fn(), mockMark: vi.fn(), mockUnmark: vi.fn(), mockNoteTicked: vi.fn(),
}));
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchVisitedRegionsByWorldView: mockFetchStates,
  markRegionVisited: mockMark,
  unmarkRegionVisited: mockUnmark,
}));
vi.mock('../components/shared/visitRemovals', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../components/shared/visitRemovals')>()),
  noteTicked: mockNoteTicked,
}));
vi.mock('./useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));

import { useVisitedRegions } from './useVisitedRegions';
import { queryKeys } from '../api/queryKeys';

const EUROPE = 6737;
const ITALY = 6959;
const TOSCANA = 6975;
const FRANCE = 6884;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useVisitedRegions — a region's tick beside how it reads (#2653)", () => {
  it('ticks only the regions the traveller ticked, not those their visits paint', async () => {
    // Toscana ticked counts Italy and Europe; France ticked reads somewhere in France.
    mockFetchStates.mockResolvedValue([
      { region_id: EUROPE, how: 'counted', tick: null },
      { region_id: FRANCE, how: 'somewhere', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
      { region_id: ITALY, how: 'counted', tick: null },
      { region_id: TOSCANA, how: 'counted', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
    ]);

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });

    await waitFor(() => expect(result.current.visitedRegions).toHaveLength(4));
    expect(result.current.isVisited(FRANCE)).toBe(true);
    expect(result.current.isVisited(TOSCANA)).toBe(true);
    expect(result.current.isVisited(ITALY)).toBe(false);
    expect(result.current.isVisited(EUROPE)).toBe(false);
    expect(mockFetchStates).toHaveBeenCalledWith(5);
  });

  it('reads how each region is painted, and which tick waits to be narrowed', async () => {
    mockFetchStates.mockResolvedValue([
      { region_id: FRANCE, how: 'somewhere', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
      { region_id: ITALY, how: 'counted', tick: null },
      { region_id: TOSCANA, how: 'counted', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
    ]);

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });

    await waitFor(() => expect(result.current.visitedRegions).toHaveLength(3));
    expect(result.current.howOf(ITALY)).toBe('counted');
    expect(result.current.howOf(FRANCE)).toBe('somewhere');
    expect(result.current.howOf(EUROPE)).toBeNull();
    expect(result.current.visitStates.get(TOSCANA)).toBe('counted');
    // France, ticked and only somewhere, waits; Toscana counts; Italy has no tick of its own.
    expect(result.current.waits(FRANCE)).toBe(true);
    expect(result.current.waits(TOSCANA)).toBe(false);
    expect(result.current.waits(ITALY)).toBe(false);
  });

  it('names the visited regions directly under one, in name order, and none of a closed one', async () => {
    const row = { how: 'counted', tick: null, parts: 0 };
    mockFetchStates.mockResolvedValue([
      { ...row, region_id: EUROPE, name: 'Europe', parent_region_id: null, parts: 48 },
      { ...row, region_id: ITALY, name: 'Italy', parent_region_id: EUROPE, parts: 20 },
      { ...row, region_id: 6980, name: 'Umbria', parent_region_id: ITALY },
      { ...row, region_id: TOSCANA, name: 'Toscana', parent_region_id: ITALY },
      { ...row, region_id: 9999, how: 'closed', name: 'Czechoslovakia', parent_region_id: EUROPE },
    ]);

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });

    await waitFor(() => expect(result.current.insideOf(ITALY)).toEqual({ names: ['Toscana', 'Umbria'], of: 20 }));
    expect(result.current.insideOf(EUROPE)).toEqual({ names: ['Italy'], of: 48 });
    expect(result.current.insideOf(TOSCANA)).toBeNull();
  });

  it('ticks at once, and leaves how a region reads to the server until the refetch', async () => {
    // Nothing visited: Toscana ticked shows its tick and no guessed reading,
    // never "somewhere in Toscana" asking where in it.
    mockFetchStates.mockResolvedValue([]);
    mockMark.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });
    await waitFor(() => expect(mockFetchStates).toHaveBeenCalled());
    act(() => result.current.toggleVisited(TOSCANA));

    await waitFor(() => expect(result.current.isVisited(TOSCANA)).toBe(true));
    expect(result.current.howOf(TOSCANA)).toBeNull();
    expect(result.current.visitStates.has(TOSCANA)).toBe(false);
    expect(result.current.waits(TOSCANA)).toBe(false);
  });

  it("reads every view again once a tick settles, so another view's sides and states follow it (#2892)", async () => {
    // Skåne taken back in the Administrative view: the Wikivoyage view's question about the Øresund Bridge comes back.
    mockFetchStates.mockResolvedValue([
      { region_id: 7313, how: 'counted', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
    ]);
    mockUnmark.mockResolvedValue({ success: true, regionId: 7313, removed: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const elsewhere = queryKeys.visited.placeSides(7, 8);
    client.setQueryData(elsewhere, []);
    const { result } = renderHook(() => useVisitedRegions(5), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(result.current.isVisited(7313)).toBe(true));

    act(() => result.current.toggleVisited(7313));

    await waitFor(() => expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(true));
  });

  it('keeps how a region reads while its tick is taken back, until the refetch says otherwise', async () => {
    // Italy ticked and counted by Toscana: unticking Italy does not unpaint it.
    mockFetchStates.mockResolvedValue([
      { region_id: ITALY, how: 'counted', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
      { region_id: TOSCANA, how: 'counted', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
    ]);
    mockUnmark.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });
    await waitFor(() => expect(result.current.isVisited(ITALY)).toBe(true));
    act(() => result.current.toggleVisited(ITALY));

    await waitFor(() => expect(result.current.isVisited(ITALY)).toBe(false));
    expect(result.current.howOf(ITALY)).toBe('counted');
  });

  it('answers a waiting tick with a tick under it, the date offered under the waiting row', async () => {
    const PROVENCE = 6893;
    mockFetchStates.mockResolvedValue([
      { region_id: FRANCE, how: 'somewhere', tick: { marked_at: '2026-12-01T10:00:00.000Z', notes: null } },
    ]);
    const ticked = [{ visitOf: { of: 'region', id: PROVENCE }, venueId: null, name: "Provence-Alpes-Côte d'Azur", latitude: 43.9, longitude: 6.1 }];
    mockMark.mockResolvedValue({ region_id: PROVENCE, marked_at: '2026-12-08T10:00:00.000Z', notes: null, ticked });

    const { result } = renderHook(() => useVisitedRegions(5), { wrapper });
    await waitFor(() => expect(result.current.visitedRegions).toHaveLength(1));
    act(() => result.current.narrowTo(FRANCE, PROVENCE));

    await waitFor(() => expect(mockNoteTicked).toHaveBeenCalled());
    expect(mockMark).toHaveBeenCalledWith(PROVENCE);
    expect(mockNoteTicked.mock.calls[0][0]).toBe(`region:${FRANCE}`);
    expect(mockNoteTicked.mock.calls[0][1]).toEqual(ticked);
  });
});
