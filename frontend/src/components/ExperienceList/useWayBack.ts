import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { Virtualizer } from '@tanstack/react-virtual';
import type { ListedPlace } from '../../utils/personRows';
import { rowIndexByExperienceId, type FlatRow } from './utils';

/**
 * Puts the keyboard back on the row of the place that was closed, and brings the row into view
 * where it is not: the map flew to the place and the list follows the map, so its rows may have
 * changed under the open place. A place with several rows is met at the one it was opened from,
 * which the list says through the function answered. Where the map has left the place, the list
 * lets its row go as it closes, and the keyboard is put at the top of the list instead.
 */
export function useWayBack({ openId, rows, virtualizer, scrollRef }: {
  openId: number | null;
  rows: FlatRow[];
  virtualizer: Pick<Virtualizer<HTMLDivElement, Element>, 'scrollToIndex'>;
  scrollRef: RefObject<HTMLDivElement | null>;
}): (row: ListedPlace) => void {
  const openedFrom = useRef<ListedPlace | null>(null);
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const wasOpen = useRef(openId);
  useEffect(() => {
    const closed = openId === null ? wasOpen.current : null;
    wasOpen.current = openId;
    if (closed === null) return undefined;
    const from = openedFrom.current;
    const opened = rowsNow.current.findIndex((row) => {
      const place: ListedPlace | null = 'exp' in row ? row.exp : null;
      return place?.id === closed && place.kind_id === from?.kind_id && place.under_person === from.under_person;
    });
    const index = opened >= 0 ? opened : rowIndexByExperienceId(rowsNow.current).get(closed);
    if (index !== undefined) virtualizer.scrollToIndex(index, { align: 'auto' });
    // A curator's rejected row stands outside the windowed rows. A frame later, once a row scrolled to is mounted.
    const within = index === undefined ? '' : `[data-index="${index}"] `;
    const row = `${within}[data-place="${closed}"]`;
    const frame = requestAnimationFrame(() => {
      const list = scrollRef.current;
      const back = list?.querySelector<HTMLElement>(row);
      if (back) back.focus({ preventScroll: true });
      // Not taken from where the reader has put it since, as in the search that opened another region.
      else if (document.activeElement === document.body) list?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [openId, virtualizer, scrollRef]);
  return useCallback((row: ListedPlace) => { openedFrom.current = row; }, []);
}
