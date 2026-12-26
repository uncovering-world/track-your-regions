/**
 * The view the list answers, which is the map's own until somebody reads the list (#3637). While they
 * do, the map's movements change nothing in it: a list made again under the reader's eyes takes away
 * what they were looking at.
 */

import { useCallback, useState } from 'react';
import type { MapView } from '../../utils/viewBounds';

interface Kept { regionId: number | null; seen: MapView | null; view: MapView | null }

/**
 * A view that comes while nobody reads is answered at once, and one that comes meanwhile waits for
 * `catchUp`. The first view of a region never waits: before it there is nothing to keep.
 */
export function useKeptView(viewBounds: MapView | null, regionId: number | null, isReading: boolean) {
  const [kept, setKept] = useState<Kept>({ regionId, seen: viewBounds, view: viewBounds });
  let now = kept;
  if (kept.regionId !== regionId || kept.seen !== viewBounds) {
    const keeps = isReading && kept.regionId === regionId && kept.view !== null;
    now = { regionId, seen: viewBounds, view: keeps ? kept.view : viewBounds };
    setKept(now);
  }
  const catchUp = useCallback(() => setKept(held => (held.view === held.seen ? held : { ...held, view: held.seen })), []);
  return { view: now.view, isBehind: now.view !== viewBounds, catchUp };
}
