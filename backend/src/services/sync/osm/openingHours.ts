/**
 * What an OpenStreetMap object's `opening_hours` proposes of a place's
 * closures and seasons (#2649, ADR-0217 decisions 9 and 13): a curator
 * confirms, completes or refuses each, and nothing is written without them.
 *
 * Three shapes are read, and only these, since they are what the offered
 * places' objects carry (measured on the layer of 2026-11-29):
 *
 * - **Closed, no end**: the whole value is `off` or `closed`, with or without
 *   a comment. The Pergamon Museum's `off`; the Royal Museums of Fine Arts of
 *   Belgium's `off "Not open to the public"`, whose comment the card shows.
 * - **Closed between two days**: a rule of a year, a month and a day to
 *   another, `off`, whose end is today or later. Turku Cathedral's
 *   `2026 Feb 09 - 2028 Dec 02 off`. A range already over proposes nothing
 *   (the Catacomb of Callixtus' `2025 Jan 15-2025 Feb 12 off`).
 * - **Closed whole months every year**: rules of months `off`, each from the
 *   first day of a month to the last of another or naming whole months, that
 *   leave one run of months open: an open season of those. Verla's
 *   `Oct-Apr: off` opens from May to September; the Sanssouci Picture
 *   Gallery's `Nov 01-Apr 30 off` from May to October. Part months are no
 *   season: the Verona Arena's `Jan 07-Mar 20 off` proposes nothing.
 *
 * Anything else proposes nothing: a timetable, a holiday, free words
 * ("Closed till renovated"), a schedule of a past year, and a closing rule
 * that a later rule of opening hours may open again.
 *
 * What is read is of the whole place (#3378, ADR-0321): the tag is of the
 * object that is the place, and none of the three shapes names a part of it.
 * A closure or a season of one part, the inside of a pyramid, is a curator's
 * to write.
 */

import type { CalendarDay } from '@tyr/shared/lifetime';

/** A day as the source states it: a year, and a month and a day where it gives them. */
export interface StatedDay {
  year: number;
  month: number | null;
  day: number | null;
}

/** What one `opening_hours` value proposes. */
export type OpeningHoursProposal =
  | { what: 'closure'; from: StatedDay | null; until: StatedDay | null }
  | { what: 'season'; fromMonth: number; untilMonth: number };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)';
const OFF = '(?:off|closed)';

const ALL_OFF = new RegExp(`^${OFF}$`, 'i');
/** A rule that closes the days it names: a closing rule, or a holiday's. */
const ENDS_OFF = new RegExp(`\\b${OFF}$`, 'i');
/** `2026 Feb 09 - 2028 Dec 02 off`, `2025 Jan 06-20 off`: a year, a month and a day to a day of the same or a later month. */
const DATED_OFF = new RegExp(`^(\\d{4}) ${MONTH} (\\d{1,2})\\s*-\\s*(?:(?:(\\d{4}) )?${MONTH} )?(\\d{1,2}):?\\s*${OFF}$`, 'i');
/** `Oct-Apr: off`, `Nov 01-Apr 30 off`, `Jan off`: months, each with or without its first or last day. */
const MONTHS_OFF = new RegExp(`^${MONTH}(?: (\\d{1,2}))?(?:\\s*-\\s*${MONTH}(?: (\\d{1,2}))?)?:?\\s*${OFF}$`, 'i');

const monthOf = (word: string): number => MONTHS.indexOf(word.toLowerCase()) + 1;

/** The days a month has in a year, February's 29 in a leap year. */
function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The rules of a value, each without its comment: `;` separates rules, and `,` before a year an additional one. */
function rulesOf(value: string): string[] {
  return value
    .replace(/"[^"]*"/g, ' ')
    .split(/;|,(?=\s*\d{4}\s)/)
    .map((rule) => rule.trim().replace(/\s+/g, ' '))
    .filter((rule) => rule !== '');
}

/** The value's comments, the words a mapper put in quotes. */
export function commentOf(value: string): string | null {
  const words = [...value.matchAll(/"([^"]*)"/g)].map((match) => match[1].trim()).filter((word) => word !== '');
  return words.length > 0 ? words.join(' ') : null;
}

const before = (a: StatedDay, b: CalendarDay): boolean =>
  a.year < b.year || (a.year === b.year && ((a.month ?? 12) < b.month || ((a.month ?? 12) === b.month && (a.day ?? 31) < b.day)));

/** A dated closure the rule states, or null where it states none or one already over. */
function datedClosure(rule: string, today: CalendarDay): OpeningHoursProposal | null {
  const match = DATED_OFF.exec(rule);
  if (!match) return null;
  const [, fromYear, fromMonth, fromDay, untilYear, untilMonth, untilDay] = match;
  const from: StatedDay = { year: Number(fromYear), month: monthOf(fromMonth), day: Number(fromDay) };
  const until: StatedDay = {
    year: untilYear ? Number(untilYear) : from.year,
    month: untilMonth ? monthOf(untilMonth) : from.month,
    day: Number(untilDay),
  };
  const valid = (d: StatedDay) => d.day !== null && d.month !== null && d.day >= 1 && d.day <= daysIn(d.year, d.month);
  if (!valid(from) || !valid(until) || before(until, { year: from.year, month: from.month as number, day: from.day as number })) return null;
  if (before(until, today)) return null;
  return { what: 'closure', from, until };
}

/**
 * The months a rule closes, whole, or null where it is not a rule of whole
 * months off. A day given on either end must be the month's first or last:
 * February's last is the 28th or the 29th.
 */
function monthsClosed(rule: string): number[] | null {
  const match = MONTHS_OFF.exec(rule);
  if (!match) return null;
  const [, fromWord, fromDay, untilWord, untilDay] = match;
  const first = monthOf(fromWord);
  const last = untilWord ? monthOf(untilWord) : first;
  // A single day (`Jan 01 off`) is a holiday, and a day other than the first begins a part month.
  if (fromDay !== undefined && (Number(fromDay) !== 1 || !untilWord)) return null;
  const lastDays = last === 2 ? [28, 29] : [daysIn(2001, last)];
  if (untilDay !== undefined && !lastDays.includes(Number(untilDay))) return null;
  const months: number[] = [];
  for (let m = first; ; m = (m % 12) + 1) {
    months.push(m);
    if (m === last) break;
  }
  return months;
}

/** The one run of months the closed months leave open, as a season; null where they leave none or more than one. */
function seasonLeft(closed: ReadonlySet<number>): OpeningHoursProposal | null {
  if (closed.size === 0 || closed.size === 12) return null;
  const open = (m: number) => !closed.has(m);
  const starts = [...Array(12).keys()].map((i) => i + 1).filter((m) => open(m) && !open(m === 1 ? 12 : m - 1));
  if (starts.length !== 1) return null;
  let last = starts[0];
  while (open((last % 12) + 1)) last = (last % 12) + 1;
  return { what: 'season', fromMonth: starts[0], untilMonth: last };
}

/** Hours or a word that opens: a rule holding one opens some days (`Mo-Fr 10:00-18:00, Sa off`, `24/7`, `sunrise-sunset`). */
const OPENS = /\d{1,2}:\d{2}|24\/7|\b(?:open|sunrise|sunset|dawn|dusk)\b/i;

/**
 * Whether a rule only closes: it ends `off` and opens nothing. A comma may
 * list the days one `off` closes (`Dec 25,Jan 01 off`) or begin another rule
 * that opens (`Mo-Fr 10:00-18:00, Sa off`), so the rule is read whole.
 */
const closes = (rule: string): boolean => ENDS_OFF.test(rule) && !OPENS.test(rule);

/**
 * What a value of `opening_hours` proposes on `today`: a closure, a season,
 * both or nothing, in that order.
 */
export function readOpeningHours(value: string, today: CalendarDay): OpeningHoursProposal[] {
  const rules = rulesOf(value);
  if (rules.length === 1 && ALL_OFF.test(rules[0])) return [{ what: 'closure', from: null, until: null }];
  // A later rule overrides an earlier one on the days they share, so a rule of
  // opening hours after a closing rule may open some of its days again
  // (`Jan-Mar off; Feb 15-Feb 28 10:00-12:00`): the closing rules are read
  // only where every rule after the first of them closes too. Verla's
  // timetable comes before its months off, and stands.
  const firstRead = rules.findIndex((rule) => datedClosure(rule, today) !== null || monthsClosed(rule) !== null);
  if (firstRead >= 0 && rules.slice(firstRead).some((rule) => !closes(rule))) return [];
  const proposals: OpeningHoursProposal[] = [];
  const closures = rules.map((rule) => datedClosure(rule, today)).filter((closure) => closure !== null);
  // Two dated closures in one value are a schedule, not a closure: none is proposed.
  if (closures.length === 1) proposals.push(closures[0]);
  const closed = new Set<number>();
  for (const rule of rules) {
    for (const month of monthsClosed(rule) ?? []) closed.add(month);
  }
  const season = seasonLeft(closed);
  if (season) proposals.push(season);
  return proposals;
}
