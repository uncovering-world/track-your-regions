/**
 * The proposal card's words (#2649, #2673): what OpenStreetMap says of a
 * place's closure or season, in one line and in a table, from the proposal
 * the run read. The Pergamon Museum's `off` reads "OpenStreetMap says it is
 * closed, with no end date."; the Sanssouci Picture Gallery's
 * `May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off` reads "open only
 * from May to October", open "1 May to 31 October, Tuesday to Sunday and
 * holidays, 10:00 to 17:30" and closed "1 November to 30 April".
 */

import type { TimeProposal } from '../../api/closures';
import { formatApproximateDate, monthNames } from '../../utils/dateFormat';

/** A list in words: "Tuesday to Sunday and holidays". */
function listWords(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** The months a season is closed: the ones after its last open month and before its first. */
export function closedMonths(fromMonth: number, untilMonth: number): { from: number; until: number } {
  return { from: (untilMonth % 12) + 1, until: ((fromMonth + 10) % 12) + 1 };
}

/** A run of months in words: "May to October", or "March" alone. */
export function monthsWords(from: number, until: number): string {
  const months = monthNames();
  return from === until ? months[from - 1] : `${months[from - 1]} to ${months[until - 1]}`;
}

/** A day of no particular year, in the reader's locale: "1 May". A non-leap year names February's last as the 28th. */
function dayOfMonth(month: number, day: number): string {
  return new Date(2001, month - 1, day).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** A run of whole months by its first and last days: "1 May to 31 October". */
export function monthDaysWords(from: number, until: number): string {
  const last = new Date(2001, until, 0).getDate();
  return `${dayOfMonth(from, 1)} to ${dayOfMonth(until, last)}`;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
/** A weekday's name in the reader's locale; 1 January 2001 was a Monday. */
const weekdayName = (index: number): string =>
  new Date(2001, 0, 1 + index).toLocaleDateString(undefined, { weekday: 'long' });

/** The days of a rule that are not weekdays: public holidays. */
const HOLIDAYS = new Set(['PH']);

/** `PH,Tu-Su`: the weekdays first, then holidays; null where a token is not a day. */
function daysWords(days: string): string | null {
  const weekdays: string[] = [];
  let holidays = false;
  for (const token of days.split(',')) {
    if (HOLIDAYS.has(token)) {
      holidays = true;
      continue;
    }
    const [first, last] = token.split('-');
    const a = WEEKDAYS.indexOf(first);
    const b = last === undefined ? a : WEEKDAYS.indexOf(last);
    if (a < 0 || b < 0) return null;
    weekdays.push(a === b ? weekdayName(a) : `${weekdayName(a)} to ${weekdayName(b)}`);
  }
  return listWords(holidays ? [...weekdays, 'holidays'] : weekdays);
}

const MONTH_WORDS = new Set(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
const TIME_SPAN = /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/;

/** A word of a rule's leading months or days of the year: `May`, `01-Oct`, `31`, `May-Sep:`. */
const isDateWord = (word: string): boolean =>
  word.replace(/:$/, '').split('-').every((part) => MONTH_WORDS.has(part) || /^\d{1,2}$/.test(part));

/**
 * The days and hours a season is open, from the value's one rule that opens:
 * "Tuesday to Sunday and holidays, 10:00 to 17:30". Null where the value has
 * no such rule, or more than one, or one this does not read: the table then
 * shows the months alone, and the value as mapped under them.
 */
export function timetableWords(openingHours: string): string | null {
  const opening = openingHours
    .replace(/"[^"]*"/g, ' ')
    .split(';')
    .map((rule) => rule.trim().replace(/\s+/g, ' '))
    .filter((rule) => rule !== '' && !/\b(?:off|closed)$/i.test(rule));
  if (opening.length !== 1) return null;
  const words = opening[0].split(' ');
  const times = (words.pop() ?? '').split(',');
  if (!times.every((span) => TIME_SPAN.test(span))) return null;
  const hours = times.map((span) => span.replace('-', ' to ')).join(', ');
  const last = words.at(-1);
  const days = last !== undefined && !isDateWord(last) ? words.pop() : undefined;
  // What comes before the days is the months the span above already says; anything else is not read.
  if (!words.every(isDateWord)) return null;
  if (days === undefined) return hours;
  const said = daysWords(days);
  return said === null ? null : `${said}, ${hours}`;
}

/** A closure's ends as OpenStreetMap states them, or null where it states none. */
function closureSpan(proposal: Pick<TimeProposal, 'from' | 'until'>): string | null {
  if (!proposal.until) return null;
  const until = formatApproximateDate(proposal.until, true);
  return proposal.from ? `from ${formatApproximateDate(proposal.from, true)} to ${until}` : `until ${until}`;
}

/** What OpenStreetMap says, in one line above the question. */
export function claimLine(proposal: Pick<TimeProposal, 'what' | 'from' | 'until' | 'fromMonth' | 'untilMonth'>): string {
  if (proposal.what === 'season') {
    return `OpenStreetMap says it is open only from ${monthsWords(proposal.fromMonth ?? 1, proposal.untilMonth ?? 12)}.`;
  }
  const span = closureSpan(proposal);
  return span ? `OpenStreetMap says it is closed ${span}.` : 'OpenStreetMap says it is closed, with no end date.';
}

/** A closure's end as the table names it, or "none given". */
export function endDateWords(proposal: Pick<TimeProposal, 'until'>): string {
  return proposal.until ? formatApproximateDate(proposal.until, true) : 'none given';
}

/** The days a season is open, with its days and hours where the value says them. */
export function openWords(proposal: Pick<TimeProposal, 'fromMonth' | 'untilMonth' | 'openingHours'>): string {
  const span = monthDaysWords(proposal.fromMonth ?? 1, proposal.untilMonth ?? 12);
  const timetable = timetableWords(proposal.openingHours);
  return timetable ? `${span}, ${timetable}` : span;
}

/** The days a season is closed: "1 November to 30 April". */
export function closedWords(proposal: Pick<TimeProposal, 'fromMonth' | 'untilMonth'>): string {
  const closed = closedMonths(proposal.fromMonth ?? 1, proposal.untilMonth ?? 12);
  return monthDaysWords(closed.from, closed.until);
}

/** The place's website as the answers' line names it: its host, without "www.". */
export function siteName(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}
