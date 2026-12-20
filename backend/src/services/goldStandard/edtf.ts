/**
 * The model's EDTF subset as a gold file writes it (#3176): whether a string is
 * one, and whether a period ends before it starts.
 *
 * The subset is the target model's (`docs/research/2026-11-28-catalogue-target-model/concepts.md`
 * § 2.3): `[-]YYYY` with an optional `-MM` and `-DD`, a decade `YYYX`, a century
 * `YYXX`, a trailing `~`, `?` or `%`, and, as an end only, `''` (it ended, when
 * is not known) and `'..'` (an open end said explicitly). There is no year zero:
 * 250 BC is `-0250`. The model's long year, a map's period only, is no
 * statement's date and is refused here.
 *
 * This is a check of what a hand-written file holds, not the day rule: which
 * days a period covers is the model's, in SQL, and this module only orders the
 * two ends of one period to refuse one that ends before it starts.
 */

/** A date's first and last possible day, as [astronomical year, month, day]. */
interface Bounds { first: [number, number, number]; last: [number, number, number] }

const DATE = /^(-?)(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?[~?%]?$/;
const DECADE = /^(-?)(\d{3})X[~?%]?$/;
const CENTURY = /^(-?)(\d{2})XX[~?%]?$/;

/** The year as counted astronomically: 1 BC (`-0001`) is year 0, so the leap rule and the order hold across it. */
function astronomical(sign: string, digits: number): number {
  return sign === '-' ? 1 - digits : digits;
}

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** The first and last day a date may mean, or null when it is no date of the subset. */
function bounds(text: string): Bounds | null {
  const date = DATE.exec(text);
  if (date) {
    const [, sign = '', yearText = '', monthText, dayText] = date;
    const digits = Number(yearText);
    if (digits === 0) return null;
    const year = astronomical(sign, digits);
    if (monthText === undefined) return { first: [year, 1, 1], last: [year, 12, 31] };
    const month = Number(monthText);
    if (month < 1 || month > 12) return null;
    if (dayText === undefined) return { first: [year, month, 1], last: [year, month, daysIn(year, month)] };
    const day = Number(dayText);
    if (day < 1 || day > daysIn(year, month)) return null;
    return { first: [year, month, day], last: [year, month, day] };
  }
  const span = DECADE.exec(text) ?? CENTURY.exec(text);
  if (!span) return null;
  const [whole, sign = '', head = ''] = span;
  const width = whole.includes('XX') ? 100 : 10;
  const low = Number(head) * width;
  // a decade or century before the era runs back from its number: -019X is 199 to 190 BC
  const years = sign === '-' ? [astronomical('-', low + width - 1), astronomical('-', Math.max(low, 1))] : [Math.max(low, 1), low + width - 1];
  return { first: [years[0] ?? 0, 1, 1], last: [years[1] ?? 0, 12, 31] };
}

/** Whether `text` is a date of the subset; `asEnd` also takes `''` and `'..'`. */
export function isEdtf(text: string, asEnd = false): boolean {
  if (asEnd && (text === '' || text === '..')) return true;
  return bounds(text) !== null;
}

function before(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

/** Whether a period ends before it starts: its last possible day falls before its first possible one. */
export function endsBeforeItStarts(from: string, until: string): boolean {
  const start = bounds(from);
  const end = bounds(until);
  if (!start || !end) return false;
  return before(end.last, start.first);
}

/** An end as the comparison reads it: none and `'..'` are open, `''` ended at a day not known. */
function endOf(text: string | undefined): 'open' | 'unknown' | string {
  if (text === undefined || text === '..') return 'open';
  return text === '' ? 'unknown' : text;
}

/** Whether an end leaves its period open: written as none or as `'..'`. */
export function isOpenEnd(text: string | undefined): boolean {
  return endOf(text) === 'open';
}

/**
 * Whether two writings of one end name the same time, each at its own precision: `1349` and `1349-05` agree, as
 * do `196X` and `1965`, since the coarser holds the finer; `''` agrees with any date, and an open end only with
 * another open end (#3249).
 */
export function endsAgree(a: string | undefined, b: string | undefined): boolean {
  const one = endOf(a);
  const two = endOf(b);
  if (one === 'open' || two === 'open') return one === two;
  if (one === 'unknown' || two === 'unknown') return true;
  const first = bounds(one);
  const second = bounds(two);
  if (!first || !second) return one === two;
  return !before(first.last, second.first) && !before(second.last, first.first);
}
