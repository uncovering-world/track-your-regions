/**
 * The three heights of the phone's sheet over the map: low, where the map has the screen and the sheet
 * keeps the search, where the traveller is and the region's tick; half, the map and the list; full.
 */
export type SheetStop = 'low' | 'half' | 'full';

const STOPS: readonly SheetStop[] = ['low', 'half', 'full'];
const LOW = 178;
const HALF = 0.62;

export const SHEET_HEIGHT: Record<SheetStop, string> = { low: `${LOW}px`, half: `${HALF * 100}%`, full: '100%' };

/** Bounds every stop as `sheetPixels` does: on a phone turned on its side none is taller than the screen, nor half lower than low. */
export const SHEET_LEAST = `min(${LOW}px, 100%)`;

/** The height of a stop in a frame of `frame` pixels. */
export function sheetPixels(stop: SheetStop, frame: number): number {
  const low = Math.min(LOW, frame);
  return { low, half: Math.max(low, Math.ceil(frame * HALF)), full: frame }[stop];
}

/** The stop a sheet let go at `height` settles on. */
export function nearestStop(height: number, frame: number): SheetStop {
  const away = (stop: SheetStop) => Math.abs(sheetPixels(stop, frame) - height);
  return [...STOPS].sort((a, b) => away(a) - away(b))[0];
}

export const stopAbove = (stop: SheetStop): SheetStop => STOPS[Math.min(STOPS.indexOf(stop) + 1, STOPS.length - 1)];
export const stopBelow = (stop: SheetStop): SheetStop => STOPS[Math.max(STOPS.indexOf(stop) - 1, 0)];

/** How many pixels at the map's foot the sheet covers, never a fraction short: the map's credit stands right on it. A sheet over the whole map keeps the frame it covered. */
export function mapCovered(stop: SheetStop, frame: number): number {
  return sheetPixels(stop === 'full' ? 'half' : stop, frame);
}
