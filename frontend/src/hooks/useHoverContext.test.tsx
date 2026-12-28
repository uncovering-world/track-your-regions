/** Several places marked at once, and what ends it. */

import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { HoverProvider, subscribeToHoverTarget, useHoverActions } from './useHoverContext';

describe('places marked together', () => {
  it('tells the map of them, names no one place, and goes with the next hover', () => {
    const { result } = renderHook(() => useHoverActions(), { wrapper: HoverProvider });
    const told = vi.fn();
    subscribeToHoverTarget(result.current.store, told);
    result.current.setHoveredFromList(7);
    result.current.setHoveredTogether([10, 11]);
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ hoveredTogether: [10, 11], hoveredExperienceId: null }));
    result.current.setHoveredFromList(null);
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ hoveredTogether: [], hoveredExperienceId: null }));
  });
});
