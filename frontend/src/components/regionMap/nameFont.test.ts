import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { canWrite, useLettersIn } from './nameFont';

afterEach(() => { Reflect.deleteProperty(document, 'fonts'); });

describe('useLettersIn', () => {
  it('keeps the letters it has while a new one is on its way, so the names already on the map stay', async () => {
    const load = vi.fn().mockResolvedValueOnce([]).mockReturnValue(new Promise(() => {}));
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
    const { result, rerender } = renderHook(({ letters }) => useLettersIn(letters, 'serif'), { initialProps: { letters: 'ITALY' } });
    expect(canWrite(result.current, 'ITALY')).toBe(false);
    await waitFor(() => expect(canWrite(result.current, 'ITALY')).toBe(true));
    rerender({ letters: 'ITALYŁ' });
    expect(canWrite(result.current, 'ITALY')).toBe(true);
    expect(canWrite(result.current, 'ŁTAY')).toBe(false);
  });

  it('waits no longer for a file that fails, so its names are written in the next face', async () => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.reject(new Error('offline')) } });
    const { result } = renderHook(() => useLettersIn('ŁÓDŹ', 'serif'));
    await waitFor(() => expect(canWrite(result.current, 'ŁÓDŹ')).toBe(true));
  });
});
