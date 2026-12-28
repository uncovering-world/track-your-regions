/**
 * Turns what the page noted (`instrument.mjs`) into figures: how soon an input
 * was answered, how evenly a movement's frames came, and which scripts held up
 * the long ones.
 */

/** A frame later than this has missed at least one of a 60 Hz screen's: one and a half of its 16.7 ms. */
export const LATE_FRAME_MS = 25;
/** Event Timing says nothing of an event shorter than this. */
const SHORTEST_EVENT_MS = 16;
/** The length from which the browser calls a frame long, and a task blocking. */
const LONG_MS = 50;

/** The value at or under which `share` of the values lie (nearest rank); undefined for none. */
export function percentile(values, share) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
}

/**
 * A click as INP counts it: the longest of its events, from the input to the
 * next paint. `code` is how much of that passed before the page's own
 * handlers were done, the part a graphics chip has no share in.
 */
export function inputFigures(events) {
  const ofInput = events.filter(({ interactionId }) => interactionId > 0);
  return {
    paint: Math.max(SHORTEST_EVENT_MS, ...ofInput.map(({ duration }) => duration)),
    code: Math.max(0, ...ofInput.map(({ codeMs }) => codeMs)),
  };
}

/**
 * A movement's frames. `work` is the processor time the page's main thread
 * spent on script, style and layout meanwhile, and `script` is that over the
 * frames that came: what each frame asks of the page whoever draws the map.
 */
export function movementFigures({ gaps, longFrames }, workMs) {
  const byScripts = longFrames.filter(({ scripts }) => sum(scripts.map(({ duration }) => duration)) >= LONG_MS);
  return {
    p95: percentile(gaps, 0.95),
    late: gaps.length > 0 ? gaps.filter((gap) => gap > LATE_FRAME_MS).length / gaps.length : undefined,
    long: longFrames.length,
    script: gaps.length > 0 ? workMs / gaps.length : undefined,
    longScript: byScripts.length,
  };
}

/**
 * The middle of the answers to one thing asked many times. One that never came
 * took longer than any that did, so it stands at the slow end; undefined where
 * the middle itself never came.
 */
export function middleAnswer(values) {
  const inOrder = values.map((value) => (Number.isFinite(value) ? value : Infinity)).sort((a, b) => a - b);
  const middle = inOrder[Math.floor(inOrder.length / 2)];
  return Number.isFinite(middle) ? middle : undefined;
}

/** The scripts of the long frames by the time they took in all, longest first, `named` turning one into words. */
export function blame(longFrames, named) {
  const byName = new Map();
  for (const script of longFrames.flatMap(({ scripts }) => scripts)) {
    const name = named(script);
    byName.set(name, (byName.get(name) ?? 0) + script.duration);
  }
  return [...byName].map(([name, ms]) => ({ name, ms })).sort((a, b) => b.ms - a.ms);
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}
