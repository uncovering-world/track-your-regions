import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { mockFetchStates } = vi.hoisted(() => ({ mockFetchStates: vi.fn() }));
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchVisitedRegionsByWorldView: mockFetchStates,
}));
vi.mock('./useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));

import { useVisitedRegions } from './useVisitedRegions';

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
    expect([...result.current.visitedRegionIds].sort()).toEqual([FRANCE, TOSCANA].sort());
    expect(result.current.isVisited(ITALY)).toBe(false);
    expect(mockFetchStates).toHaveBeenCalledWith(5);
  });
});
