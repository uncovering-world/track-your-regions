/**
 * Turns the runs of `use.mjs` into tables: one a page, a line for each figure
 * of each action, with the median, the lowest and the highest run, and for two
 * versions what the new one adds.
 */
import { alignTable, signOf, spreadOf, standApart } from './deviceTable.mjs';
import { LATE_FRAME_MS } from './useFigures.mjs';

const ms = (value) => `${Math.round(value)} ms`;
const fine = (value) => `${value.toFixed(1)} ms`;
const share = (value) => `${Math.round(value * 100)} %`;
const count = (value) => `${value}`;

/**
 * `good` is the value published for a visitor's sake: 200 ms from a click to
 * the next paint (web.dev, INP), so also of its own code, a part of that;
 * 100 ms from an input to an answer that is seen and 10 ms of the page's own
 * work a frame (web.dev, RAIL); a 60 Hz screen's 16.7 ms between frames, over
 * which a frame is `LATE_FRAME_MS`; and no frame over 50 ms (Chrome, Long
 * Animation Frames). `frames` marks what only a browser with a graphics chip
 * can say of an action the map draws in.
 */
const FIGURES = [
  { id: 'paint', label: 'next paint (INP)', format: ms, good: 200 },
  { id: 'code', label: 'its own code', format: ms, good: 200 },
  { id: 'shown', label: 'what was asked for is there', format: ms },
  { id: 'row', label: 'row lit', format: ms, good: 100 },
  { id: 'map', label: 'lit on the map', format: ms, good: 100 },
  { id: 'card', label: 'card there', format: ms, good: 100 },
  { id: 'script', label: 'script a frame', format: fine, good: 10 },
  { id: 'p95', label: '95 of 100 frames within', format: fine, good: 16.7, over: LATE_FRAME_MS, frames: true },
  { id: 'late', label: 'late frames', format: share, frames: true },
  { id: 'long', label: 'frames over 50 ms', format: count, good: 0, frames: true },
  { id: 'longScript', label: 'frames with over 50 ms of script', format: count, good: 0, frames: true },
];

/** Fewer runs than this say nothing of how far a figure swings. */
const RUNS_TO_JUDGE = 5;

/**
 * Whether a limit at the published value could stop a slower change. Only where
 * a run as far above the highest as the highest is above the lowest would still
 * pass: an unchanged version never meets such a limit by chance. A figure that
 * is over its value already, or swings too far, warns.
 */
export function canBlock({ good }, spread, runs) {
  return good !== undefined && good > 0 && spread !== null && runs >= RUNS_TO_JUDGE
    && spread.max + (spread.max - spread.min) <= good;
}

/** Whether the processor drew the map while this action was played: its frames then say nothing of a traveller's. */
export function isScriptOnly(samples, hasChip) {
  return !hasChip && samples.some(({ draws }) => draws > 0);
}

/**
 * The lines of one page. A run is `{ side, samples }`, a sample `{ shows,
 * action, figures }`; the order is the one they were played in.
 */
export function linesOf(runs, sides, hasChip) {
  const samples = runs.flatMap(({ side, samples: played }) => played.map((sample) => ({ side, ...sample })));
  const keyOf = ({ shows, action }) => `${shows}|${action}`;
  const actions = [...new Map(samples.map((sample) => [keyOf(sample), sample])).values()];
  return actions.flatMap((action) => {
    const own = samples.filter((sample) => keyOf(sample) === keyOf(action));
    const scriptOnly = isScriptOnly(own, hasChip);
    const figures = FIGURES.filter(({ id, frames }) => own.some((sample) => sample.figures[id] !== undefined) && !(frames && scriptOnly));
    return figures.map((figure) => {
      const values = sides.map((side) => own.filter((sample) => sample.side === side)
        .map((sample) => sample.figures[figure.id]).filter(Number.isFinite));
      return {
        shows: action.shows,
        action: scriptOnly ? `${action.action} (script part only)` : action.action,
        figure,
        spreads: values.map(spreadOf),
        // A figure can be missing from a run whose answer never came.
        measured: values.map(({ length }) => length),
      };
    });
  });
}

export function renderUse(runs, sides, hasChip) {
  const compared = sides.length === 2;
  const header = compared
    ? ['map shows', 'action', 'figure', ...sides.flatMap((side) => [side, `${side}, lowest-highest`]), 'new - old', 'runs']
    : ['map shows', 'action', 'figure', 'median', 'lowest-highest', 'good', 'a limit there'];
  const rows = linesOf(runs, sides, hasChip).map(({ shows, action, figure, spreads, measured }) => [
    shows, action, figure.label,
    ...spreads.flatMap((spread) => spreadCells(figure, spread)),
    ...(compared ? differenceCells(figure, spreads) : judgeCells(figure, spreads[0], measured[0])),
  ]);
  return alignTable([header, ...rows]);
}

function spreadCells({ format, good, over = good }, spread) {
  if (spread === null) return ['not measured', ''];
  return [`${format(spread.median)}${spread.median > over ? ' (!)' : ''}`, `${format(spread.min)} - ${format(spread.max)}`];
}

function judgeCells(figure, spread, runs) {
  if (figure.good === undefined) return ['', 'none'];
  return [`up to ${figure.format(figure.good)}`, canBlock(figure, spread, runs) ? 'can block' : 'warns'];
}

function differenceCells({ format }, [before, after]) {
  if (before === null || after === null) return ['', ''];
  const difference = after.median - before.median;
  const words = format(Math.abs(difference));
  return [words === format(0) ? words : signOf(difference) + words, standApart(before, after) ? 'apart' : 'overlap'];
}

/** What held up the frames of each action, the longest scripts first, over all its runs. */
export function renderBlame(runs, most = 3) {
  const byAction = new Map();
  for (const { samples } of runs) {
    for (const { shows, action, longFrames } of samples) {
      if (!longFrames?.count) continue;
      const key = `${shows}, ${action}`;
      byAction.set(key, [...(byAction.get(key) ?? []), longFrames]);
    }
  }
  return [...byAction].flatMap(([key, all]) => {
    const longest = Math.max(...all.map((one) => one.longest));
    const total = new Map();
    for (const { name, ms: took } of all.flatMap(({ scripts }) => scripts)) total.set(name, (total.get(name) ?? 0) + took);
    const worst = [...total].sort((a, b) => b[1] - a[1]).slice(0, most).map(([name, took]) => `${name} ${ms(took / runs.length)}`);
    // A long frame with no script in it is the drawing's own.
    return worst.length === 0 ? [] : [`${key}: ${all.length} of ${runs.length} runs, longest ${ms(longest)}; a run: ${worst.join(', ')}`];
  });
}
