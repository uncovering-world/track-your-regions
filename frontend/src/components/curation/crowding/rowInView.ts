/**
 * Whether a row of the crowded-city window's table is in view, and the one way
 * the window brings a row there: to its nearest edge, so a table already
 * showing the row does not move (#2486, #2576), and by scrolling the list's own
 * box alone, so the map beside or above the list never moves with it (#2614).
 */

/** Whether a box scrolls its content up and down. */
function scrolls(box: HTMLElement): boolean {
  const { overflowY } = window.getComputedStyle(box);
  return overflowY === 'auto' || overflowY === 'scroll';
}

/** The part of the screen a row is seen in: the screen, cut by every box that scrolls around the row. */
function shownBand(row: HTMLElement): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (let box = row.parentElement; box; box = box.parentElement) {
    if (!scrolls(box)) continue;
    const edges = box.getBoundingClientRect();
    top = Math.max(top, edges.top);
    bottom = Math.min(bottom, edges.bottom);
  }
  return { top, bottom };
}

/**
 * How far the list must scroll for the row to stand whole in the band, to its nearest edge: negative
 * up, 0 where it is in view. The row counts with what sticks to the band's edges: the table's headings
 * above it and the Apply bar below, which its own scroll margins measure (`ROW_SCROLL_MARGINS`), so a
 * row brought into view is never left under them. A row taller than the band is shown from its top.
 */
function distanceToView(row: HTMLElement): number {
  const band = shownBand(row);
  const rect = row.getBoundingClientRect();
  const margins = window.getComputedStyle(row);
  const top = rect.top - (parseFloat(margins.scrollMarginTop) || 0);
  const bottom = rect.bottom + (parseFloat(margins.scrollMarginBottom) || 0);
  if (top < band.top) return top - band.top;
  if (bottom > band.bottom) return Math.min(bottom - band.bottom, top - band.top);
  return 0;
}

/**
 * What a row keeps clear when it is scrolled to: the table's sticky headings above it, and from a
 * tablet's width the window's sticky Apply bar below it (`CrowdedCities.tsx`), two lines high.
 */
export const ROW_SCROLL_MARGINS = { scrollMarginTop: '3rem', scrollMarginBottom: { xs: '1rem', md: '6rem' } } as const;

/**
 * The attribute that marks the list's own box (`CROWDING_LAYOUT.list`), the one box a row's scroll
 * moves. Where that box does not scroll — on a phone, where the list stands in the page under the map —
 * a row is not scrolled to, since only the page could bring it there, and the page carries the map.
 */
export const ROW_BOX = { 'data-row-box': true } as const;

/**
 * The row scrolled to its nearest edge, only where it is out of view, by its list's own box. Not
 * `scrollIntoView`, which scrolls every box around the row, the page among them, and so moves the map
 * from under a pointer resting on the row's dot (#2614).
 */
export function bringIntoView(row: HTMLElement | null): void {
  const box = row?.closest<HTMLElement>('[data-row-box]');
  if (!row || !box || !scrolls(box)) return;
  const distance = distanceToView(row);
  if (distance !== 0) box.scrollTop += distance;
}
