import { act, renderHook } from '@testing-library/react';
import { GPUInitializationError } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDrawingFailure } from './useDrawingFailure';

describe('a map that cannot be drawn', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => vi.restoreAllMocks());

  // A browser may refuse a drawing context or throw at the asking, and MapLibre passes the second on as it came.
  it.each([new GPUInitializationError({}, null), new Error('getContext threw')])('is told by the failure to build it: %s', (error) => {
    const { result } = renderHook(useDrawingFailure);
    act(() => result.current.handleMapError({ target: null, error }));
    expect(result.current.cannotDraw).toBe(true);
  });

  it('is not told by an error of a map that stands, which goes to the console', () => {
    const { result } = renderHook(useDrawingFailure);
    const error = new Error('a tile did not come');
    act(() => result.current.handleMapError({ target: {}, error }));
    expect(result.current.cannotDraw).toBe(false);
    expect(console.error).toHaveBeenCalledWith(error);
  });
});
