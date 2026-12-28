/**
 * Turns the runs of the played devices (`devices.mjs`) into figures and a
 * table: the median of each measure with the lowest and highest run beside
 * it, and for two versions of a page what the new one adds.
 */

const ms = (value) => `${Math.round(value)} ms`;
const kB = (value) => `${(value / 1000).toFixed(1)} kB`;
const plain = (digits) => (value) => value.toFixed(digits);

/**
 * `good` is the value published for a visitor's sake (web.dev, Core Web Vitals
 * thresholds and Total Blocking Time). A median over it is marked and nothing
 * more: no figure of this runner fails a run.
 */
const MEASURES = [
  { id: 'largest-contentful-paint', label: 'main content (LCP)', format: ms, good: 2500 },
  { id: 'total-blocking-time', label: 'no answer while loading (TBT)', format: ms, good: 200 },
  { id: 'interactive', label: 'ready for use (TTI)', format: ms },
  { id: 'cumulative-layout-shift', label: 'jumps (CLS)', format: plain(3), good: 0.1 },
  { id: 'bytes', label: 'downloaded', format: kB },
];
/** What the run was slowed by and why, so that two runs of one table can be seen to stand for one device. */
const CONDITIONS = [
  { id: 'benchmarkIndex', label: 'benchmarkIndex', format: plain(0) },
  { id: 'slowdown', label: 'processor slowed', format: (value) => `${value.toFixed(2)}x` },
];

/** The figures of one Lighthouse report. */
export function measuresOf(lhr, slowdown) {
  const measures = Object.fromEntries(
    MEASURES.filter(({ id }) => id !== 'bytes').map(({ id }) => [id, lhr.audits?.[id]?.numericValue]),
  );
  const total = lhr.audits?.['resource-summary']?.details?.items?.find((item) => item.resourceType === 'total');
  return { ...measures, bytes: total?.transferSize, benchmarkIndex: lhr.environment?.benchmarkIndex, slowdown };
}

/** Median, lowest and highest of the finite values; null when there is none. */
export function spreadOf(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { median, min: sorted[0], max: sorted.at(-1) };
}

/**
 * Whether the two versions' runs stand apart: every run of one is above every
 * run of the other. Where they mix, the runs do not tell the versions apart,
 * however far their medians lie from each other.
 */
export function standApart(a, b) {
  return a.max < b.min || b.max < a.min;
}

/**
 * One table for one profile, `runs` being `{ page, side, measures }`. With two
 * sides, the first is the old version and the second the new one.
 */
export function renderTable(runs, sides) {
  const pages = [...new Set(runs.map((run) => run.page))];
  const compared = sides.length === 2;
  const header = compared
    ? ['page', 'measure', ...sides.flatMap((side) => [side, `${side}, lowest-highest`]), 'new - old', 'runs']
    : ['page', 'measure', 'median', 'lowest-highest', 'good'];
  const rows = pages.flatMap((page) =>
    [...MEASURES, ...CONDITIONS].map((measure) => {
      const spreads = sides.map((side) =>
        spreadOf(runs.filter((run) => run.page === page && run.side === side).map((run) => run.measures[measure.id])));
      const cells = spreads.flatMap((spread) => spreadCells(measure, spread));
      return [page, measure.label, ...cells, ...(compared ? differenceCells(measure, spreads) : [goodCell(measure)])];
    }));
  return alignTable([header, ...rows]);
}

function spreadCells({ format, good }, spread) {
  if (spread === null) return ['not measured', ''];
  const over = good !== undefined && spread.median > good ? ' (!)' : '';
  return [`${format(spread.median)}${over}`, `${format(spread.min)} - ${format(spread.max)}`];
}

function goodCell({ format, good }) {
  return good === undefined ? '' : `up to ${format(good)}`;
}

function differenceCells({ format }, [before, after]) {
  if (before === null || after === null) return ['', ''];
  const difference = after.median - before.median;
  return [`${signOf(difference)}${format(Math.abs(difference))}`, standApart(before, after) ? 'apart' : 'overlap'];
}

export function signOf(difference) {
  if (difference === 0) return '';
  return difference > 0 ? '+' : '-';
}

/** Rows of cells, the header first, as a Markdown table whose columns stand under each other. */
export function alignTable(rows) {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  const line = (cells) => `| ${cells.map((cell, column) => cell.padEnd(widths[column])).join(' | ')} |`;
  const [header, ...body] = rows;
  return [line(header), line(widths.map((width) => '-'.repeat(width))), ...body.map(line)].join('\n');
}
