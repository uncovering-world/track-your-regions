import { sideBySide } from './osm/tools.js';

/**
 * Work through `items` in their order, at most `lanes` of them at once. Where
 * one fails or the caller cancels, no more are started, those under way are
 * stopped by the signal each is handed, and all have ended before the error is
 * thrown (`sideBySide`), so nothing still writes after it.
 */
export async function inLanes<Item>(
  items: readonly Item[], lanes: number, signal: AbortSignal, work: (item: Item, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  await sideBySide(signal, Array.from({ length: Math.min(lanes, items.length) }, () => async (either: AbortSignal) => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      either.throwIfAborted();
      await work(item, either);
    }
  }));
}
