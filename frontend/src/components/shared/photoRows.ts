/**
 * Pictures side by side in rows of one height, each as wide as its own shape asks, so that none is
 * cut to fit the others (#3700). The list of places, a museum's works and a site's finds stand so.
 */

import { useLayoutEffect, useState, type RefObject } from 'react';

/** Between two pictures of a row. */
export const PHOTO_GAP = 14;
/** A picture keeps its own shape between these; the frame of a taller or a longer one stops at the nearer. */
const [TALLEST, LONGEST] = [0.66, 2];
/** The shape a picture's frame takes while nobody has read its own. */
const UNREAD = 4 / 3;
/** No row at the heights asked for holds more. */
const MOST_IN_A_ROW = 12;
/** What a picture may widen by to fill the width, which the rows are laid out a little under. */
const WIDTH_STEP = 8;

interface Pictured { image_shape?: number }

/** The shape of a picture's frame, its width over its height. */
export const drawnShape = ({ image_shape }: Pictured): number => Math.min(LONGEST, Math.max(TALLEST, image_shape ?? UNREAD));

/** How high a row of these stands when it fills the width. */
const filledHeight = (row: readonly Pictured[], width: number): number =>
  (width - PHOTO_GAP * (row.length - 1)) / row.reduce((sum, each) => sum + drawnShape(each), 0);

/** How many of these, from the first, stand in a row: as many as bring its height nearest the one wanted. */
function rowLength(pictures: readonly Pictured[], width: number, wanted: number): number {
  for (let count = 1; count < pictures.length; count++) {
    const height = filledHeight(pictures.slice(0, count), width);
    const withNext = filledHeight(pictures.slice(0, count + 1), width);
    if (withNext <= wanted) return height - wanted < wanted - withNext ? count : count + 1;
  }
  return pictures.length;
}

/** Pictures as rows across the width, the first `opening` high. The last is no higher than the rest, so it may end short. */
export function photoRows<T extends Pictured>(pictures: readonly T[], width: number, wanted: number, opening = wanted): { pictures: T[]; height: number }[] {
  const rows: { pictures: T[]; height: number }[] = [];
  let from = 0;
  while (from < pictures.length) {
    const aim = from === 0 ? opening : wanted;
    const ahead = pictures.slice(from, from + MOST_IN_A_ROW);
    const row = ahead.slice(0, rowLength(ahead, width, aim));
    from += row.length;
    const height = filledHeight(row, width);
    rows.push({ pictures: row, height: from < pictures.length ? height : Math.min(height, aim) });
  }
  return rows;
}

/** A picture's place in its row: it grows and gives way by its shape, so the row stays level while the panel is dragged wider. */
export const inRow = (shape: number, height: number) => ({
  flex: `${shape} ${shape} ${shape * height}px`, maxWidth: shape * (height + WIDTH_STEP), minWidth: 0,
});

/**
 * The width of what an element holds, its padding left out, followed as the panel is resized. It
 * moves in steps, so that a drag does not lay the rows out at every pixel. Null until it is
 * measured: a row drawn before that loads pictures of another size.
 */
export function useRowsWidth(ref: RefObject<HTMLElement | null>, waits = false): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measured = (pixels: number) => setWidth(Math.floor(Math.round(pixels) / WIDTH_STEP) * WIDTH_STEP);
    const { paddingLeft, paddingRight } = getComputedStyle(element);
    measured(element.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0));
    const observer = new ResizeObserver(([entry]) => measured(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, waits]);
  return width;
}

/** The widths Commons keeps a picture at, those a row draws. */
const KEPT_WIDTHS = [120, 250, 330, 500, 960];
export const keptWidth = (drawn: number): number => KEPT_WIDTHS.find(kept => kept >= drawn) ?? 960;
