/**
 * Whether somebody is looking at the list, as far as a page can tell (#3637): it is scrolled, or they
 * rested the pointer on it, pressed in it or came to it with the keyboard. A pointer on its way
 * from the choices above to the map crosses the list and is no reader.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Scrolled by less than this, a list is still at its top. */
const TOP_PX = 40;
/** How long a pointer rests on the list before it is read. */
export const LINGER_MS = 600;

export function useReading(scrollRef: React.RefObject<HTMLElement | null>) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isLookedAt, setIsLookedAt] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setIsLookedAt(false);
  }, []);
  const look = useCallback(() => setIsLookedAt(true), []);
  return {
    isReading: isScrolled || isLookedAt,
    stop,
    /** Answers whether the reader has just come back to the top, where the list is nobody's to hold still. */
    scroll: (): boolean => {
      const isNow = (scrollRef.current?.scrollTop ?? 0) > TOP_PX;
      if (isNow === isScrolled) return false;
      setIsScrolled(isNow);
      if (!isNow) stop();
      return !isNow;
    },
    on: {
      onPointerEnter: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(look, LINGER_MS);
      },
      onPointerLeave: () => clearTimeout(timer.current),
      onPointerDown: look,
      onKeyUp: look,
    },
  };
}
