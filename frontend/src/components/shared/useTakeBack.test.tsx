/** What a take-back of a placed work reads afresh (#3741). */

import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { takeBackEdit } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { useTakeBack } from './useTakeBack';

vi.mock('../../api/curation', async (original) => ({ ...await original<object>(), takeBackEdit: vi.fn() }));

const CAIRO = 77;

describe('useTakeBack', () => {
  it('lets the search for a work offer again the one it took off', async () => {
    vi.mocked(takeBackEdit).mockResolvedValue({ stands: [] } as unknown as Awaited<ReturnType<typeof takeBackEdit>>);
    const client = new QueryClient();
    const [here, elsewhere] = [CAIRO, 78].map((place) => queryKeys.experience.workSearch(place, 'rahotep'));
    for (const key of [here, elsewhere]) client.setQueryData(key, { held: [], items: [] });
    const { result } = renderHook(() => useTakeBack({ placeId: CAIRO }), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    act(() => result.current.take(CAIRO, { of: 'work', logId: 5 }));
    await waitFor(() => expect(client.getQueryState(here)?.isInvalidated).toBe(true));
    expect(client.getQueryState(elsewhere)?.isInvalidated).toBe(false);
  });
});
