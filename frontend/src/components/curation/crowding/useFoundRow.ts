/**
 * The row a dot of the crowded-city map finds (#2576): the place whose dot the
 * pointer, or keyboard focus, rests on, once it has rested there a moment, so
 * a pointer crossing the map on its way to a dot moves no row. Leaving the dot
 * clears it, and the table stays where it is. Bringing the row into view moves
 * only the list's own box (`bringIntoView`), never the map, so a dot left is
 * always the curator's leave (#2614).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the pointer rests on a dot before its row is brought into view. */
export const FIND_AFTER_MS = 250;

export function useFoundRow() {
  const [found, setFound] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  /** The dot the map's pointer or focus is on now, or null where it left them. */
  const rest = useCallback((membershipId: number | null) => {
    clearTimeout(timer.current);
    if (membershipId === null) {
      setFound(null);
      return;
    }
    timer.current = setTimeout(() => setFound(membershipId), FIND_AFTER_MS);
  }, []);
  /** Clear the mark and anything pending, as when a place opens. */
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setFound(null);
  }, []);
  return { found, rest, clear };
}
