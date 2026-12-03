import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFoldedGroups } from './useFoldedGroups';
import type { Experience } from '../../api/experiences';

/** Germany's list, three of its kinds: Aachen Cathedral, the Zwinger, the Cologne Cathedral bridge. */
const group = (kindName: string, ids: number[]) => ({
  kindName, experiences: ids.map(id => ({ id, name: `E${id}` } as Experience)),
});
const HERITAGE = group('World Heritage Sites', [956, 957]);
const MUSEUMS = group('Art Museums', [6100]);
const BRIDGES = group('Bridges & engineering marvels', [7200]);
const GERMANY = [HERITAGE, MUSEUMS, BRIDGES];

interface Props {
  regionId: number | null;
  groups: typeof GERMANY;
  selectedExperienceId: number | null;
}

function setup(initial: Partial<Props> = {}) {
  const setFoldedKindNames = vi.fn<(names: Set<string>) => void>();
  const initialProps: Props = { regionId: 6898, groups: GERMANY, selectedExperienceId: null, ...initial };
  const hook = renderHook(
    (props: Props) => useFoldedGroups({ ...props, cardGroups: props.groups, setFoldedKindNames }),
    { initialProps },
  );
  return { ...hook, setFoldedKindNames, initialProps };
}

describe('the kind groups Map mode opens (#2777)', () => {
  it('opens every group when a region arrives', () => {
    const { result, setFoldedKindNames } = setup();
    expect(result.current.expandedGroups)
      .toEqual(new Set(['World Heritage Sites', 'Art Museums', 'Bridges & engineering marvels']));
    // Nothing folded, so the map is told nothing and draws every kind.
    expect(setFoldedKindNames).not.toHaveBeenCalled();
  });

  it('opens a group that joins the list later', () => {
    const { result, rerender, initialProps } = setup({ groups: [HERITAGE, MUSEUMS] });
    rerender({ ...initialProps, groups: GERMANY });
    expect(result.current.expandedGroups.has('Bridges & engineering marvels')).toBe(true);
  });

  it('keeps a group the reader folded folded across renders, and tells the map', () => {
    const { result, rerender, initialProps, setFoldedKindNames } = setup();
    act(() => result.current.toggleGroup('Art Museums'));
    rerender({ ...initialProps, groups: [...GERMANY] });
    expect(result.current.expandedGroups)
      .toEqual(new Set(['World Heritage Sites', 'Bridges & engineering marvels']));
    expect(setFoldedKindNames).toHaveBeenLastCalledWith(new Set(['Art Museums']));
  });

  it('opens the folded group of a card the address names, once', () => {
    const { result, rerender, initialProps } = setup();
    act(() => result.current.toggleGroup('Art Museums'));
    rerender({ ...initialProps, selectedExperienceId: 6100 });
    expect(result.current.expandedGroups.has('Art Museums')).toBe(true);

    // Folded again with the card still open: the reader's fold stands.
    act(() => result.current.toggleGroup('Art Museums'));
    rerender({ ...initialProps, selectedExperienceId: 6100, groups: [...GERMANY] });
    expect(result.current.expandedGroups.has('Art Museums')).toBe(false);
  });

  it('clears the map\'s folds when the list closes, so it reopens with every kind drawn', () => {
    // Explore Germany, fold World Heritage Sites, close the panel, explore it again.
    const { result, unmount, setFoldedKindNames, initialProps } = setup();
    act(() => result.current.toggleGroup('World Heritage Sites'));
    unmount();
    expect(setFoldedKindNames).toHaveBeenLastCalledWith(new Set());

    const reopened = renderHook(
      (props: Props) => useFoldedGroups({ ...props, cardGroups: props.groups, setFoldedKindNames }),
      { initialProps },
    );
    expect(reopened.result.current.expandedGroups.has('World Heritage Sites')).toBe(true);
  });

  it('opens every group again when the region changes', () => {
    const { result, rerender, initialProps, setFoldedKindNames } = setup();
    act(() => result.current.toggleGroup('World Heritage Sites'));
    act(() => result.current.toggleGroup('Art Museums'));
    rerender({ ...initialProps, regionId: 6959 });
    expect(result.current.expandedGroups)
      .toEqual(new Set(['World Heritage Sites', 'Art Museums', 'Bridges & engineering marvels']));
    expect(setFoldedKindNames).toHaveBeenLastCalledWith(new Set());
  });
});
