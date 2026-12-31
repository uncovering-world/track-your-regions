/** A place whose marker a curator moved is gone to once its new markers are read, not before (#3883). */

import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';

const triggerFlyTo = vi.fn();
vi.mock('../../hooks/useExperienceContext', () => ({ useExperienceContext: () => ({ regionId: 7, triggerFlyTo }) }));

import { useGoToMovedPlace } from './useGoToMovedPlace';

it('waits for the read of the markers already on its way, and asks it once', async () => {
  const client = new QueryClient();
  const answers: (() => void)[] = [];
  const read = vi.fn(() => new Promise<string>((resolve) => { answers.push(() => resolve('markers')); }));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => {
    useQuery({ queryKey: queryKeys.experiences.regionLocations(7), queryFn: read });
    return useGoToMovedPlace();
  }, { wrapper });
  act(() => answers[0]());
  await waitFor(() => expect(client.isFetching()).toBe(0));

  act(() => { void client.invalidateQueries({ queryKey: queryKeys.experiences.regionLocations(7) }); result.current(16914, 3); });
  await Promise.resolve();
  expect(triggerFlyTo).not.toHaveBeenCalled();
  act(() => answers[1]());
  await waitFor(() => expect(triggerFlyTo).toHaveBeenCalledWith(16914, 3));
  expect(read).toHaveBeenCalledTimes(2);
});
