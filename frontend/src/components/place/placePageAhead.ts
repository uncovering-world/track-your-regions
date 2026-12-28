import { useEffect } from 'react';

type OpenPlace = typeof import('./OpenPlace').OpenPlace;
let here: OpenPlace | null = null;

/** What an open place shows, as code of its own: the map of the world opens none. */
export const fetchOpenPlace = () => import('./OpenPlace').then(m => {
  here = m.OpenPlace;
  return { default: m.OpenPlace };
});

/** The same once it has come, to be drawn at once: a lazy component shows its fallback first, and React holds that for 0.3 s. */
export const openPlaceHere = (): OpenPlace | null => here;

/** How long the fetch waits for the browser to have nothing else to do. */
const AT_LATEST = 2000;

/**
 * Fetches the page of a place while its region is on screen, so that a press on a place waits for
 * no code: at once where the address names a place, and otherwise when the browser is idle.
 */
export function usePlacePageAhead(regionIsOpen: boolean, placeIsNamed: boolean): void {
  useEffect(() => {
    if (!regionIsOpen) return undefined;
    // A fetch that fails says nothing here: the place asks again when it opens, and `ChunkBoundary` answers for that one.
    const fetchIt = () => { fetchOpenPlace().catch(() => {}); };
    if (placeIsNamed) {
      fetchIt();
      return undefined;
    }
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(fetchIt, AT_LATEST);
      return () => clearTimeout(timer);
    }
    const idle = requestIdleCallback(fetchIt, { timeout: AT_LATEST });
    return () => cancelIdleCallback(idle);
  }, [regionIsOpen, placeIsNamed]);
}
