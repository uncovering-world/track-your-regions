/** The map's work beside its first picture, done a little at a time, so that a press is answered in between. */

import { useEffect, useState } from 'react';

/** How long one piece of the work may take, in milliseconds. */
const PIECE = 8;

/**
 * What `make` gives for all the items together, worked out in pieces of `PIECE` each and handed over whole: until then
 * the last answer stands. Asked anew before it is done, it begins again, so what comes in quick succession is made once.
 */
export function useInPieces<Item, Given, Made>(items: readonly Item[], given: Given, make: (item: Item, given: Given) => Made[]): Made[] {
  const [made, setMade] = useState<Made[]>([]);
  useEffect(() => {
    const parts: Made[][] = [];
    let timer = 0;
    const work = () => {
      const until = performance.now() + PIECE;
      do {
        if (parts.length === items.length) {
          setMade(held => (held.length === 0 && items.length === 0 ? held : parts.flat()));
          return;
        }
        parts.push(make(items[parts.length], given));
      } while (performance.now() < until);
      timer = window.setTimeout(work);
    };
    timer = window.setTimeout(work);
    return () => window.clearTimeout(timer);
  }, [items, given, make]);
  return made;
}

/** False as the map opens, and true `turns` tasks of the browser later. */
export function useTurn(turns: number): boolean {
  const [left, setLeft] = useState(turns);
  useEffect(() => {
    if (left === 0) return undefined;
    const timer = window.setTimeout(() => setLeft(left - 1));
    return () => window.clearTimeout(timer);
  }, [left]);
  return left === 0;
}
