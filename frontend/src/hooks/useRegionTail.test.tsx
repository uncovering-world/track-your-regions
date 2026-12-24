import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { mockFetchTail } = vi.hoisted(() => ({ mockFetchTail: vi.fn() }));
vi.mock('../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/experiences')>()),
  fetchRegionTail: mockFetchTail,
}));

import { useRegionTail } from './useRegionTail';
import { forgetPastYear, showYear } from '../components/shared/pastYear';

const LAZIO = 6967;
// Santa Sabina, shadowed under Places of worship (kind 4).
const SANTA_SABINA = { id: 13500, name: 'Santa Sabina', kind_id: 4 };

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mockFetchTail.mockReset();
});

describe('useRegionTail — under a list as of a past year (#3310)', () => {
  afterEach(() => act(() => forgetPastYear()));

  // A tail is read as of today, and so are its marks.
  const TODAY_MARKS = {
    ...SANTA_SABINA,
    closure: { until: { year: 2027, month: null, day: null }, why: 'renovation' },
    season: { from_month: 5, until_month: 9, shifts: false },
    ruin: { since: { year: 1943, month: null, day: null, span: null, circa: false } },
    secular: { since: { year: 2001, month: null, day: null, span: null, circa: false } },
  };
  const { closure, season, ruin, secular } = TODAY_MARKS;

  it.each([
    ['today, every mark', null, { closure, season, ruin, secular }],
    ['1995, what had begun by then, and no closure of today', 1995, { closure: undefined, season, ruin, secular: undefined }],
    ['1930, neither condition yet', 1930, { closure: undefined, season, ruin: undefined, secular: undefined }],
  ])('reads as of %s, in the open tail and on a card looked up in it', async (_name, year, marks) => {
    mockFetchTail.mockResolvedValue({ experiences: [TODAY_MARKS] });
    act(() => showYear(year));
    const { result } = renderHook(() => useRegionTail({
      regionId: LAZIO, counts: [{ kindId: 4, type: 'church', count: 37 }], selectedExperienceId: SANTA_SABINA.id, listHoldsSelected: false,
    }), { wrapper });

    await waitFor(() => expect(result.current.places.get(4)).toHaveLength(1));
    expect(result.current.card).toMatchObject(marks);
    expect(result.current.places.get(4)?.[0]).toMatchObject(marks);
  });
});
