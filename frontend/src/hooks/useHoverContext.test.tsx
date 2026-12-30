/** Several places marked at once, and what ends it. */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderHook } from '@testing-library/react';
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

describe('a tap', () => {
  const by = (pointerType: string) => document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }));

  it('points at nothing, and a mouse or a key that follows does', () => {
    const { result } = renderHook(() => useHoverActions(), { wrapper: HoverProvider });
    const { store, setHoveredFromList, setHoveredFromMarker, setHoveredTogether } = result.current;
    by('touch');
    setHoveredFromList(7);
    setHoveredFromMarker(7);
    setHoveredTogether([10, 11]);
    expect(store.getState()).toMatchObject({ hoveredExperienceId: null, hoveredTogether: [] });
    by('mouse');
    setHoveredFromList(7);
    expect(store.getState().hoveredExperienceId).toBe(7);
    by('touch');
    setHoveredFromList(null);
    expect(store.getState().hoveredExperienceId).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    setHoveredFromList(8);
    expect(store.getState().hoveredExperienceId).toBe(8);
  });
});
