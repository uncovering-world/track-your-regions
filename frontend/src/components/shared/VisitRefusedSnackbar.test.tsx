/**
 * A tick the server refuses says so on the screen (#2856), whichever hook
 * made it, and leaves the tick where it was: Old St. Peter's Basilica,
 * demolished in 1505, in the server's sentence; the Mona Lisa, taken off the
 * Louvre's list while the page was open, which answers 404 with words that
 * are not a traveller's; a region not on the map yet, whose tick is rolled
 * back. The next visit write takes the refusal away, and another traveller
 * never reads it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../api/fetchUtils';

const api = vi.hoisted(() => ({
  fetchVisitedRegionsByWorldView: vi.fn(),
  markRegionVisited: vi.fn(),
  markExperienceVisited: vi.fn(),
  markTreasureViewed: vi.fn(),
  fetchVisitedExperienceIds: vi.fn(),
  fetchViewedTreasureIds: vi.fn(),
}));
vi.mock('../../api/visited', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/visited')>()),
  ...api,
}));
let signedIn = { id: 7 };
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: signedIn }) }));

import { VisitRefusedSnackbar } from './VisitRefusedSnackbar';
import { clearRefusedVisit } from './visitRefusals';
import { forgetTraveller } from './visitRemovals';
import { useViewedTreasures, useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { useVisitedRegions } from '../../hooks/useVisitedRegions';

const OLD_ST_PETERS = 'Old St. Peter\'s Basilica was demolished in 1505. No visit can be recorded before 1900.';
const NOT_ON_THE_MAP = 'This region is not on the map yet, so it cannot be marked visited.';
const ADMINISTRATIVE = 5;
const BASILICA = 4120;
const MONA_LISA = 436;
const LOUVRE = 6184;
const CAUCASUS = 7012;

let client: QueryClient;

/** The hooks under test beside the snackbar the shell mounts, in one client. */
function renderWithSnackbar<T>(hook: () => T) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}<VisitRefusedSnackbar /></QueryClientProvider>
  );
  return renderHook(hook, { wrapper });
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  signedIn = { id: 7 };
  for (const mock of Object.values(api)) mock.mockReset();
  api.fetchVisitedExperienceIds.mockResolvedValue({
    visitedIds: [], wholeTickedIds: [], pinTickedIds: [], wholeProgress: [], countedFrom: [], total: 0,
  });
  api.fetchViewedTreasureIds.mockResolvedValue({ viewedTreasureIds: [] });
  api.fetchVisitedRegionsByWorldView.mockResolvedValue([]);
});

afterEach(() => { act(() => clearRefusedVisit()); });

describe('a tick the server refuses says so (#2856)', () => {
  it("says why a place took no tick, in the server's words, and ticks nothing", async () => {
    api.markExperienceVisited.mockRejectedValue(new ApiError(OLD_ST_PETERS, 409, OLD_ST_PETERS, undefined));
    const { result } = renderWithSnackbar(() => useVisitedExperiences());

    act(() => result.current.markVisited(BASILICA));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(OLD_ST_PETERS));
    expect(result.current.visitedStatusOf(BASILICA)).toBe('not_visited');
  });

  it('says a work taken off the list is no longer offered, never "Treasure not found"', async () => {
    api.markTreasureViewed.mockRejectedValue(new ApiError('Treasure not found', 404, 'Treasure not found', undefined));
    const { result } = renderWithSnackbar(() => useViewedTreasures(LOUVRE));

    act(() => result.current.markViewed({ treasureId: MONA_LISA, experienceId: LOUVRE }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      'This work is no longer offered, so your visits were not changed. Reload the page to see the list as it is now.',
    ));
    expect(screen.queryByText(/Treasure not found/)).toBeNull();
    expect(result.current.viewedIds.has(MONA_LISA)).toBe(false);
  });

  it("rolls a region's tick back and says why it was refused", async () => {
    let refuse = () => {};
    api.markRegionVisited.mockReturnValue(new Promise((_resolve, reject) => {
      refuse = () => reject(new ApiError(NOT_ON_THE_MAP, 409, NOT_ON_THE_MAP, undefined));
    }));
    // The read answers once, and the refetch after the refusal never does: only the rollback can untick.
    api.fetchVisitedRegionsByWorldView.mockReset().mockResolvedValueOnce([]).mockReturnValue(new Promise(() => {}));
    const { result } = renderWithSnackbar(() => useVisitedRegions(ADMINISTRATIVE));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.toggleVisited(CAUCASUS));
    await waitFor(() => expect(result.current.isVisited(CAUCASUS)).toBe(true));
    act(() => refuse());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(NOT_ON_THE_MAP));
    expect(result.current.isVisited(CAUCASUS)).toBe(false);
  });

  it('says only that saving could not be confirmed where no answer came', async () => {
    api.markExperienceVisited.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderWithSnackbar(() => useVisitedExperiences());

    act(() => result.current.markVisited(BASILICA));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      'Saving this could not be confirmed. Reload the page to see your visits as they are now.',
    ));
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  });

  it('is taken away by the next visit write, and by a dismissal', async () => {
    api.markExperienceVisited.mockRejectedValueOnce(new ApiError(OLD_ST_PETERS, 409, OLD_ST_PETERS, undefined))
      .mockReturnValueOnce(new Promise(() => {}));
    const { result } = renderWithSnackbar(() => useVisitedExperiences());

    act(() => result.current.markVisited(BASILICA));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    act(() => result.current.markVisited(BASILICA + 1));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());

    api.markExperienceVisited.mockRejectedValueOnce(new ApiError(OLD_ST_PETERS, 409, OLD_ST_PETERS, undefined));
    act(() => result.current.markVisited(BASILICA));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('never shows one traveller\'s refusal to another signed in after them', async () => {
    api.markExperienceVisited.mockRejectedValue(new ApiError(OLD_ST_PETERS, 409, OLD_ST_PETERS, undefined));
    const { result, rerender } = renderWithSnackbar(() => useVisitedExperiences());

    act(() => result.current.markVisited(BASILICA));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    signedIn = { id: 8 };
    rerender();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('never shows a refusal again to the same traveller once they signed out and in', async () => {
    api.markExperienceVisited.mockRejectedValue(new ApiError(OLD_ST_PETERS, 409, OLD_ST_PETERS, undefined));
    const { result, rerender } = renderWithSnackbar(() => useVisitedExperiences());

    act(() => result.current.markVisited(BASILICA));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    // Signing out and in again as the same traveller, in the same tab.
    act(() => forgetTraveller());
    rerender();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
