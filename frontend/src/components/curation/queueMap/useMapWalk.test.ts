/**
 * The map's walk while an answer is still being saved (#2477, #2718): the answer has left the
 * list at the press, while the map's read still holds its question until the re-read lands. In
 * that window neither a "Not sure" nor the walk after an answer opens it. The walk's own rule is
 * `queueMapData.test.ts`'s; the page's wiring, `ReviewPage.notSure.test.tsx`'s.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReviewAddress } from '../../../utils/appUrl';
import { useMapWalk } from './useMapWalk';

/**
 * Three places in Rome: 77 at the Pantheon, 80 on the square behind it, 79 across the city at
 * Santa Prassede. From 77 the nearest is 80, then 79.
 */
const point = (placeId: number, lon: number, lat: number) => ({
  placeId, lon, lat, questions: [{ kind: 'missing', subs: [] }],
});
const ROME = {
  places: [point(77, 12.47685, 41.89861), point(79, 12.49845, 41.89622), point(80, 12.47778, 41.89778)],
  unplaced: 0,
};

vi.mock('./useQueueMapRead', () => ({
  useQueueMapRead: () => ({ read: { data: ROME, isPlaceholderData: false } }),
}));

const at = (row: string) => ({ row }) as ReviewAddress;
const NONE: ReadonlySet<string> = new Set();

describe('the map walk while an answer is still being saved', () => {
  it('opens the next place over on "Not sure", not the question just answered', () => {
    // 80 was answered and stepped aside; the walk opened 77, where "Not sure" is pressed.
    const { result } = renderHook(() => useMapWalk(at('missing:77'), 'missing:77', true, new Set(['missing:80'])));
    const open = vi.fn();
    act(() => result.current.notSure(undefined, open)?.());
    expect(open).toHaveBeenCalledWith('missing:79');
  });

  it('would have opened it, were it not stepped aside', () => {
    const { result } = renderHook(() => useMapWalk(at('missing:77'), 'missing:77', true, NONE));
    const open = vi.fn();
    act(() => result.current.notSure(undefined, open)?.());
    expect(open).toHaveBeenCalledWith('missing:80');
  });

  it('never walks to it after an answer, even once every other question was passed over', () => {
    // 80 is stepped aside and 79 was passed over: the fallback that brings the passed over back
    // still leaves the answered one out.
    const { result, rerender } = renderHook(
      ({ row }) => useMapWalk(at(row), row, true, new Set(['missing:80'])),
      { initialProps: { row: 'missing:79' } },
    );
    act(() => result.current.notSure(undefined, vi.fn())?.());
    rerender({ row: 'missing:77' });
    let next: string | undefined;
    act(() => { next = result.current.nextAfterAnswer(() => 'list'); });
    expect(next).toBe('missing:79');
  });
});
