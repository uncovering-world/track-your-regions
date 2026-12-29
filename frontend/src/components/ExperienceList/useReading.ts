/**
 * Whether somebody is looking at the list, as far as a page can tell (#3637): it is scrolled, or they
 * rested the pointer on it, pressed in it or came to it with the keyboard. A pointer on its way
 * from the choices above to the map crosses the list and is no reader.
 *
 * A reader who looks up from the list to the map still has it a while, to find on the map what they
 * read. One who has stayed away reads no longer, and the list is the map's again (#3697).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** Scrolled by less than this, a list is still at its top. */
const TOP_PX = 40;
/** How long a pointer rests on the list before it is read. */
export const LINGER_MS = 600;
/** How long after its reader left it a list is still theirs. */
export const AWAY_MS = 10_000;

export function useReading(scrollRef: React.RefObject<HTMLElement | null>) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isLookedAt, setIsLookedAt] = useState(false);
  const isPointedAt = useRef(false);
  /** The one thing awaited: the pointer resting, or the reader staying away. */
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setIsLookedAt(false);
  }, []);
  const wait = (then: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(then, ms);
  };
  const look = () => {
    setIsLookedAt(true);
    // Under the pointer it is read for as long as that stays; a key says only that it is read now.
    if (isPointedAt.current) clearTimeout(timer.current);
    else wait(stop, AWAY_MS);
  };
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
        isPointedAt.current = true;
        // Held while they come back to a list they were reading, whether or not they rest on it.
        wait(look, LINGER_MS);
      },
      onPointerLeave: () => {
        isPointedAt.current = false;
        wait(stop, AWAY_MS);
      },
      onPointerDown: look,
      onKeyUp: look,
    },
  };
}
