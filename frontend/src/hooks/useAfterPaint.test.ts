/**
 * The map page builds its map one painted frame after the region's header,
 * or at a deadline where the region never arrives (#2795).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAfterPaint } from './useAfterPaint';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] }));
afterEach(() => vi.useRealTimers());

const FRAME = 16;

describe('useAfterPaint', () => {
  it('waits while the header is not ready, and holds one painted frame once it is', () => {
    const { result, rerender } = renderHook(({ ready }) => useAfterPaint(ready, 1000), { initialProps: { ready: false } });
    act(() => vi.advanceTimersByTime(5 * FRAME));
    expect(result.current).toBe(false);
    rerender({ ready: true });
    // The first frame paints the header; the map may start only after it.
    act(() => vi.advanceTimersByTime(FRAME));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(FRAME));
    expect(result.current).toBe(true);
  });

  it('lets the map start at the deadline where the region never arrives', () => {
    const { result } = renderHook(() => useAfterPaint(false, 1000));
    act(() => vi.advanceTimersByTime(999));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);
  });

  it('stays true once true, whatever the header does next', () => {
    const { result, rerender } = renderHook(({ ready }) => useAfterPaint(ready, 1000), { initialProps: { ready: true } });
    act(() => vi.advanceTimersByTime(2 * FRAME));
    rerender({ ready: false });
    expect(result.current).toBe(true);
  });
});
