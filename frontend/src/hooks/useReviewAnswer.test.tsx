/**
 * `useReviewAnswer` off the bench (#2718): an answer that leaves its card standing keeps its
 * button working until the queue has been read again, the curate dialog's does not wait for
 * that read, and a refusal is said in one plain line. The bench's step aside is the review
 * page's claim (`ReviewPage.answer.test.tsx`).
 */

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError } from '../api/fetchUtils';
import { queryKeys } from '../api/queryKeys';
import { refusalLine, useReviewAnswer, type ReviewAnswerOptions } from './useReviewAnswer';

/** The hook beside an active queue read, which the test answers when it chooses. */
function setup(options: ReviewAnswerOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let release: () => void = () => {};
  const queueRead = vi.fn(() => new Promise<string>(resolve => { release = () => resolve('read'); }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => {
    useQuery({ queryKey: queryKeys.curation.reviewQueue('questions'), queryFn: queueRead });
    return useReviewAnswer(options);
  }, { wrapper });
  return { view, queueRead, release: () => release() };
}

describe('useReviewAnswer', () => {
  it('is busy from the press, and stays so for a card that stays until the queue is read again', async () => {
    const { view, queueRead, release } = setup({ placeId: 7 });
    release();
    await waitFor(() => expect(queueRead).toHaveBeenCalledTimes(1));
    const onDone = vi.fn();
    act(() => view.result.current.press({ send: async () => 'saved', outcome: () => 'Kept as curated.', onSaved: onDone }));
    expect(view.result.current.busy).toBe(true);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
    await waitFor(() => expect(queueRead).toHaveBeenCalledTimes(2));
    expect(view.result.current.busy).toBe(true);
    act(() => release());
    await waitFor(() => expect(view.result.current.busy).toBe(false));
  });

  it('drops a second press while the first is in flight', async () => {
    const { view } = setup({ waitsForQueue: false });
    const send = vi.fn(() => new Promise(() => {}));
    act(() => {
      view.result.current.press({ send });
      view.result.current.press({ send });
    });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  it('lets the dialog go on without the queue’s re-read, and says a refusal in one line', async () => {
    const { view } = setup({ waitsForQueue: false });
    act(() => view.result.current.press({ send: async () => 'saved' }));
    await waitFor(() => expect(view.result.current.busy).toBe(false));
    act(() => view.result.current.press({ send: () => Promise.reject(new ApiError('HTTP 409', 409, 'You can no longer answer for this region.', undefined)) }));
    await waitFor(() => expect(view.result.current.refusal).toBe('You can no longer answer for this region.'));
    expect(view.result.current.busy).toBe(false);
  });
});

describe('refusalLine', () => {
  it('says the server’s own sentence, and plain words where it sent none', () => {
    expect(refusalLine(new ApiError('x', 409, 'Another curator answered this card a moment ago.', undefined)))
      .toBe('Another curator answered this card a moment ago.');
    expect(refusalLine(new ApiError('HTTP 502', 502, undefined, undefined))).toBe('The server did not answer. Try again.');
    expect(refusalLine(new TypeError('Failed to fetch'))).toBe('The server did not answer. Try again.');
    expect(refusalLine('nothing')).toBe('The server did not answer. Try again.');
  });
});
