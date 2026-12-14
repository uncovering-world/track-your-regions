/**
 * Whether `ready` has held through one painted frame, or `deadlineMs` has
 * passed since the component mounted, latched once true: work that would hold
 * up a paint waits for it (#2795). The map page builds its map only after the
 * region's header has painted, so MapLibre's start, a long main-thread task,
 * never lands before the line a reader reads first. The deadline keeps an
 * address whose region never arrives (hidden, missing) from leaving the map
 * unbuilt.
 */

import { useEffect, useState } from 'react';

export function useAfterPaint(ready: boolean, deadlineMs: number): boolean {
  const [after, setAfter] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setAfter(true), deadlineMs);
    return () => clearTimeout(timer);
  }, [deadlineMs]);

  useEffect(() => {
    if (!ready || after) return;
    // A frame callback runs before its frame's paint, so the second one runs once the first frame has painted.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setAfter(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [ready, after]);

  return after;
}
