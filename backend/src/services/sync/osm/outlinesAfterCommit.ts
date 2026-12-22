/**
 * The outlines and lines an answer asks for, read after the answer has committed and
 * off its request (#3293). The answer is a curator's, or the catalogue's own
 * on the card's *Find component items*: a part given its Wikidata item, or
 * one whose item is changed or taken off, and a place or part whose point a
 * curator moved, take the outline the OpenStreetMap layer in place gives them
 * by the layer build's rules (`readPlacesOutlines`), rather than wait for the
 * layer's next build. A bridge or street whose point a curator moved takes its
 * line the same way, read live where the layer was not cut for it
 * (`liveOutlines.ts`). Britz's Hufeisensiedlung, given its item by a curator,
 * held no outline for a week beside the area carrying that item.
 *
 * The read takes a few seconds for one serial site, too long to hold a
 * curator's click, so the answer responds at once and the read starts on the
 * next turn of the event loop, in this process. One read at a time from here:
 * the places asked for while one runs are read together after it. A failure
 * is logged and never reaches the curator; the next layer build reads every
 * outline and line anyway.
 *
 * The read holds the swap lock shared, as a run's after-steps do
 * (`holdCopiesForReading`, `dumps/swapGuard.ts`), so no layer is swapped in
 * under it. A swap under way is waited for rather than skipped: a swap holds
 * the lock alone only while it renames the new layer in, and never queues for
 * it (it asks with `pg_try_advisory_lock`), so the wait is that short, and the
 * read then takes the outlines from the layer just swapped in. Skipping would
 * leave the answer without its outline until the build after.
 */

import { holdCopiesForReading } from '../../dumps/swapGuard.js';
import { liveDoor } from './liveOutlines.js';
import { readPlacesOutlines } from './placesOutlines.js';

let waiting = new Set<number>();
let pending: Promise<void> | null = null;

/** Read the outlines and lines of `places` under the swap lock, logging what changed, and never throw. */
async function readHoldingTheLayer(places: readonly number[]): Promise<void> {
  try {
    const release = await holdCopiesForReading();
    try {
      const read = await readPlacesOutlines(places, liveDoor({ cancel: false, statusMessage: '' }));
      if (read === null) {
        console.log('[Outlines] No OpenStreetMap layer is held: the outlines and lines of places %s wait for its first build', places.join(', '));
      } else if (read.sites.length + read.parts.length + read.lines.length + read.waiting.length > 0) {
        console.log('[Outlines] An answer on places %s changed the outlines of sites %s and parts %s, and the lines of %s; %s wait for the next layer build',
          places.join(', '), read.sites.join(', ') || 'none', read.parts.join(', ') || 'none', read.lines.join(', ') || 'none',
          read.waiting.join(', ') || 'none');
      }
    } finally {
      await release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[Outlines] The outlines and lines of places %s could not be read after an answer: %s', places.join(', '), message);
  }
}

/**
 * Read the outlines and lines of `places` after the caller's response: a read on the
 * next turn of the event loop, or with the next one after the read running
 * now. Nothing for no places. Never throws.
 */
export function readOutlinesAfterCommit(places: readonly number[]): void {
  if (places.length === 0) return;
  for (const place of places) waiting.add(place);
  if (pending !== null) return;
  pending = (async () => {
    // Let the answer's response go out before the read takes a connection.
    await new Promise<void>(resolve => setImmediate(resolve));
    try {
      while (waiting.size > 0) {
        const batch = [...waiting].sort((a, b) => a - b);
        waiting = new Set();
        await readHoldingTheLayer(batch);
      }
    } finally {
      // Synchronous after the last check of `waiting`: no answer can add a
      // place between that check and this line and be left without a read.
      pending = null;
    }
  })();
}

/** Resolves once no read an answer asked for is waiting or running. */
export async function outlinesSettled(): Promise<void> {
  while (pending !== null) await pending;
}
