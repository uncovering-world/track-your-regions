import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapView } from '../../utils/viewBounds';

const fetchCounts = vi.hoisted(() => vi.fn());
vi.mock('../../api/experiences', async original => ({
  ...await original<typeof import('../../api/experiences')>(), fetchRegionTailCounts: fetchCounts,
}));
import { useTailCountsInView } from './useTailCountsInView';

const PRAGUE: MapView = { west: 14.35, south: 50.05, east: 14.50, north: 50.11, zoom: 12.6 };
const PARIS: MapView = { west: 2.28, south: 48.82, east: 2.42, north: 48.88, zoom: 12 };
const answer = { counts: [{ kindId: 4, type: 'church', count: 2 }], ids: [3, 4] };
function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => { fetchCounts.mockReset(); });

describe('counts before a tail opens', () => {
  it('asks only for counts in the exact box and the quarter of a zoom the map draws at', async () => {
    fetchCounts.mockResolvedValue(answer);
    const { result } = renderHook(() => useTailCountsInView(7, PRAGUE, true), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(answer));
    expect(fetchCounts).toHaveBeenCalledWith(7, { box: {
      west: expect.closeTo(14.35), south: 50.05, east: 14.5, north: 50.11,
    }, zoom: 12.5 });
  });

  it('never shows the previous box’s number during a pan or a failed recount', async () => {
    fetchCounts.mockResolvedValueOnce(answer).mockRejectedValue(new Error('offline'));
    const { result, rerender } = renderHook(({ view }) => useTailCountsInView(7, view, true), {
      wrapper, initialProps: { view: PRAGUE },
    });
    await waitFor(() => expect(result.current.data).toEqual(answer));
    rerender({ view: PARIS });
    expect(result.current.data).toBeUndefined();
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it('asks nothing for the whole region, or when no map exists', () => {
    const { rerender } = renderHook(({ view, enabled }: { view: MapView | null; enabled: boolean }) =>
      useTailCountsInView(7, view, enabled), { wrapper, initialProps: { view: PRAGUE as MapView | null, enabled: false } });
    rerender({ view: null, enabled: true });
    expect(fetchCounts).not.toHaveBeenCalled();
  });

  it('does not ask for intermediate views during a fling', async () => {
    vi.useFakeTimers();
    try {
      fetchCounts.mockResolvedValue(answer);
      const { rerender } = renderHook(({ view }) => useTailCountsInView(7, view, true), {
        wrapper, initialProps: { view: PRAGUE },
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      rerender({ view: PARIS });
      await act(async () => { await vi.advanceTimersByTimeAsync(60); });
      const last = { ...PRAGUE, west: 14.4 };
      rerender({ view: last });
      await act(async () => { await vi.advanceTimersByTimeAsync(150); });
      expect(fetchCounts).toHaveBeenCalledTimes(2);
      expect(fetchCounts.mock.calls[1][1].box.west).toBeCloseTo(14.4);
    } finally { vi.useRealTimers(); }
  });
});
