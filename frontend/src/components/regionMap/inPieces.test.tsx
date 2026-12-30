import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInPieces, useTurn } from './inPieces';

/** Each item takes 5 ms of the clock. */
const slow = vi.fn((item: number, given: { times: number }) => {
  now += 5;
  return [item * given.times];
});
let now = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  slow.mockClear();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const next = () => act(() => { vi.advanceTimersToNextTimer(); });

describe('useInPieces', () => {
  const items = [1, 2, 3, 4, 5];

  it('works a few items at a time and hands them over whole', () => {
    const given = { times: 10 };
    const { result } = renderHook(() => useInPieces(items, given, slow));
    expect(slow).not.toHaveBeenCalled();
    next();
    expect(slow).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual([]);
    next();
    next();
    expect(result.current).toEqual([10, 20, 30, 40, 50]);
  });

  it('begins again when asked anew, and keeps the last answer until the next is whole', () => {
    const { result, rerender } = renderHook(({ given }) => useInPieces(items, given, slow), { initialProps: { given: { times: 1 } } });
    next();
    rerender({ given: { times: 2 } });
    next();
    expect(result.current).toEqual([]);
    next();
    next();
    expect(result.current).toEqual([2, 4, 6, 8, 10]);
    rerender({ given: { times: 3 } });
    next();
    expect(result.current).toEqual([2, 4, 6, 8, 10]);
  });

  it('holds nothing once there is nothing to make', () => {
    const given = { times: 1 };
    const { result, rerender } = renderHook(({ of }) => useInPieces(of, given, slow), { initialProps: { of: items } });
    next(); next(); next();
    rerender({ of: [] });
    next();
    expect(result.current).toEqual([]);
  });
});

describe('useTurn', () => {
  it('comes after as many tasks as it is asked to wait', () => {
    const { result } = renderHook(() => useTurn(2));
    next();
    expect(result.current).toBe(false);
    next();
    expect(result.current).toBe(true);
  });
});
