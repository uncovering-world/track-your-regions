/**
 * "See it in 2009" on a place's page (#3044): offered only where the open region's
 * list as of the year draws the place at its old site, and flown to once that
 * list holds the row.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { fetchExperiencesByRegion, fetchPastRegionList } from '../../api/experiences';
import { forgetPastYear } from '../shared/pastYear';
import { useSeeInYear } from './useSeeInYear';

const ARCH = 40001;
const OLD_SITE = { longitude: 58.38, latitude: 37.9369 };

const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

vi.mock('../../api/experiences', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/experiences')>()),
  fetchPastRegionList: vi.fn(),
  fetchExperiencesByRegion: vi.fn(),
}));

const context = vi.hoisted(() => ({
  regionId: 7 as number | null,
  row: undefined as { id: number; stood_at?: { longitude: number; latitude: number } } | undefined,
  triggerFlyTo: vi.fn(),
}));
vi.mock('../../hooks/useExperienceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({
    regionId: context.regionId,
    getExperienceById: () => context.row,
    triggerFlyTo: context.triggerFlyTo,
  }),
}));

const listOf = (rows: Array<{ id: number; stood_at?: typeof OLD_SITE }>) =>
  ({ experiences: rows }) as unknown as Awaited<ReturnType<typeof fetchPastRegionList>>;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  act(() => forgetPastYear());
  context.row = undefined;
  auth.isAuthenticated = true;
  vi.clearAllMocks();
});

describe('useSeeInYear', () => {
  it("offers 2009 where the region's list of 2009 draws the Arch at its old site, and flies there once that list holds it", async () => {
    vi.mocked(fetchPastRegionList).mockResolvedValue(listOf([{ id: ARCH, stood_at: OLD_SITE }]));
    const { result, rerender } = renderHook(() => useSeeInYear(ARCH, [2009]), { wrapper });

    await waitFor(() => expect(result.current.canSeeIn(2009)).toBe(true));
    act(() => result.current.seeIn(2009));
    expect(context.triggerFlyTo).not.toHaveBeenCalled();

    context.row = { id: ARCH, stood_at: OLD_SITE };
    rerender();
    await waitFor(() => expect(context.triggerFlyTo).toHaveBeenCalledWith(ARCH));
  });

  it("offers today where today's list of the open region holds the place, and not where it does not: London Bridge from London", async () => {
    vi.mocked(fetchPastRegionList).mockResolvedValue(listOf([]));
    vi.mocked(fetchExperiencesByRegion).mockResolvedValue(listOf([{ id: ARCH }]));
    const here = renderHook(() => useSeeInYear(ARCH, [2009]), { wrapper });
    await waitFor(() => expect(here.result.current.canSeeIn(null)).toBe(true));
    here.unmount();

    vi.mocked(fetchExperiencesByRegion).mockResolvedValue(listOf([]));
    const away = renderHook(() => useSeeInYear(ARCH, [2009]), { wrapper });
    await waitFor(() => expect(fetchExperiencesByRegion).toHaveBeenCalledTimes(2));
    expect(away.result.current.canSeeIn(null)).toBe(false);
  });

  it('reads no list for a place with no year to offer, which never moved', async () => {
    const { result } = renderHook(() => useSeeInYear(ARCH, []), { wrapper });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fetchExperiencesByRegion).not.toHaveBeenCalled();
    expect(fetchPastRegionList).not.toHaveBeenCalled();
    expect(result.current.canSeeIn(null)).toBe(false);
  });

  it("offers no year whose list of the open region does not hold the place: London Bridge as of 1967 from Arizona", async () => {
    vi.mocked(fetchPastRegionList).mockResolvedValue(listOf([]));
    const { result } = renderHook(() => useSeeInYear(ARCH, [1967]), { wrapper });

    await waitFor(() => expect(fetchPastRegionList).toHaveBeenCalledWith(7, expect.anything(), 1967));
    expect(result.current.canSeeIn(1967)).toBe(false);
  });

  it('reads no past list for a visitor who is not signed in, whose card offers no year', async () => {
    auth.isAuthenticated = false;
    const { result } = renderHook(() => useSeeInYear(ARCH, [2009]), { wrapper });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fetchPastRegionList).not.toHaveBeenCalled();
    expect(result.current.canSeeIn(2009)).toBe(false);
  });

  it('flies back for today when the card was unmounted while today\'s list was read', async () => {
    context.row = { id: ARCH, stood_at: OLD_SITE };
    const first = renderHook(() => useSeeInYear(ARCH, []), { wrapper });
    act(() => first.result.current.seeIn(null));
    // Today's list, not read yet, swaps the rows for a spinner: the card goes.
    context.row = undefined;
    first.unmount();

    context.row = { id: ARCH };
    renderHook(() => useSeeInYear(ARCH, []), { wrapper });
    await waitFor(() => expect(context.triggerFlyTo).toHaveBeenCalledWith(ARCH));
  });

  it('flies back for today only once today\'s list holds the row, standing here', async () => {
    vi.mocked(fetchPastRegionList).mockResolvedValue(listOf([{ id: ARCH, stood_at: OLD_SITE }]));
    context.row = { id: ARCH, stood_at: OLD_SITE };
    const { result, rerender } = renderHook(() => useSeeInYear(ARCH, [2009]), { wrapper });

    act(() => result.current.seeIn(null));
    context.row = undefined;
    rerender();
    expect(context.triggerFlyTo).not.toHaveBeenCalled();

    context.row = { id: ARCH };
    rerender();
    await waitFor(() => expect(context.triggerFlyTo).toHaveBeenCalledWith(ARCH));
  });
});
