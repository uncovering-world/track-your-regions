/**
 * Shared date formatting utilities
 */

/**
 * A day and a month in words, "2 Nov", with the year only where it is not this
 * one, "2 Nov 2025" (or in this one too, with `alwaysYear`): a date in numbers
 * reads as two different days on either side of the Atlantic
 * (docs/tech/interface-writing.md, rule 5).
 */
function dayOf(date: Date, alwaysYear = false): Intl.DateTimeFormatOptions {
  const thisYear = !alwaysYear && date.getFullYear() === new Date().getFullYear();
  return thisYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
}

/**
 * An ISO date as its day and its time to the minute, "2 Nov, 21:54", in the
 * reader's locale and time. Returns 'Never' for null/empty values.
 */
export function formatDateTime(dateStr: string | null): string {
  if (!dateStr) return 'Never';
  const date = new Date(dateStr);
  return date.toLocaleString(undefined, { ...dayOf(date), hour: '2-digit', minute: '2-digit' });
}

/** A trip's date as the traveller gave it: a year, a month within it, a day within that, each optional. */
export interface ApproximateDay {
  year: number | null;
  month: number | null;
  day: number | null;
}

/**
 * A trip's date as precisely as it is known (#2120), in the reader's locale:
 * "12 Nov" (or "12 Nov 2025" in another year), "March 2022", "2015", and
 * "Date not remembered" for a trip whose date the traveller does not know.
 * With `alwaysYear`, a day carries its year in this year too, "12 Nov 2026": the
 * two ends of a stated range, where a bare "12 Nov" reads as the other end's year.
 */
export function formatApproximateDate({ year, month, day }: ApproximateDay, alwaysYear = false): string {
  if (year === null) return 'Date not remembered';
  if (month === null) return String(year);
  // Set apart from the constructor, which reads a year from 0 to 99 as 1900 and after: 1 June AD 98 stays 98.
  const date = new Date(2000, month - 1, day ?? 1);
  date.setFullYear(year);
  if (day === null) return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return date.toLocaleDateString(undefined, dayOf(date, alwaysYear));
}

/**
 * A readership year as a person says it, the run's "2025-11 to 2026-10"
 * reading "November 2025 to October 2026": what a kind's rule and a card's
 * figures say the readers were counted over.
 */
export function readershipYearWords(year: string): string {
  return year.replace(/(\d{4})-(\d{2})/g, (_, y: string, m: string) =>
    `${new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${y}`);
}

/** The months of a year by name in the reader's locale, January first: what a month select lists. */
export function monthNames(): string[] {
  return Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'long' }));
}

/** An ISO date as its day and month, "12 Mar", with the year only where it is not this one, "12 Mar 2025". */
export function formatDayMonth(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString(undefined, dayOf(date));
}

/**
 * A calendar day, "2026-11-02", as "2 November", the same day in every time zone:
 * read as an instant it is midnight UTC, the 1st west of Greenwich.
 */
export function calendarDay(day: string): string {
  return new Date(day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** An ISO date as the day it falls on, "1 October", in the reader's locale. */
export function formatDay(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/** An ISO date as the day it falls on, "16 November", with the year only where it is not this one, "16 November 2025". */
export function formatLongDay(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString(undefined, { ...dayOf(date), month: 'long' });
}

/**
 * Format an ISO date string as a relative time (e.g., "5m ago", "2d ago").
 * Falls back to the day, "2 Nov", after the given threshold (default 30 days).
 *
 * @param fallbackAfterMs - Switch to locale date after this many ms (default: 30 days)
 */
export function formatRelativeTime(
  dateStr: string,
  fallbackAfterMs: number = 30 * 24 * 60 * 60 * 1000,
): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  if (diffMs >= fallbackAfterMs) return date.toLocaleDateString(undefined, dayOf(date));

  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

/**
 * Format a duration between two ISO date strings as a human-readable string.
 * Returns '-' if end is null (still running).
 */
export function formatDuration(start: string | null, end: string | null): string {
  if (!start || !end) return '-';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

/**
 * A time left, rounded the way a person says it: "about 1 h 10 min",
 * "about 25 min", "under a minute". For an estimate, so never to the second.
 */
export function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return 'under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round((minutes % 60) / 5) * 5;
  if (rest === 60) return `about ${hours + 1} h`;
  return rest === 0 ? `about ${hours} h` : `about ${hours} h ${rest} min`;
}
