/**
 * The words a reader reads for a place's closure and its season (#2649, mock
 * V3, ADR-0217 decision 9): "Closed until 2027" on the Pergamon Museum,
 * "Closed until December 2028" on Turku Cathedral, "Closed for now" where no
 * end is known; "Open from May to September" on Verla, and "Usually open from
 * June to October" where a curator said the months shift. A month is named in
 * the reader's locale; a closure's last day is read to its month, as a reader
 * plans a trip by the month.
 */

import { CLOSURE_REASON_WORDS } from '@tyr/shared/lifetime';
import type { ClosureMark, SeasonMark } from '../../api/experiences';
import { monthNames } from '../../utils/dateFormat';

/** A closure's day as a reader plans by it: "December 2028", or "2027" where no month is known. */
function monthOfYear(day: { year: number; month: number | null }): string {
  return day.month === null ? String(day.year) : `${monthNames()[day.month - 1]} ${day.year}`;
}

/** The chip's words for a closure in force. */
export function closureLabel(mark: ClosureMark): string {
  return mark.until ? `Closed until ${monthOfYear(mark.until)}` : 'Closed for now';
}

/**
 * A closure a curator confirmed that has not begun, as the curate dialog reads
 * it: "Closed from March 2027 until June 2027". Readers see it from its first day.
 */
export function closureAheadLabel(
  from: { year: number; month: number | null }, until: { year: number; month: number | null } | null,
): string {
  const start = `Closed from ${monthOfYear(from)}`;
  return until ? `${start} until ${monthOfYear(until)}` : start;
}

/** Why it is closed, as the chip's tooltip says it, or null where no curator said. */
export function closureReason(mark: ClosureMark): string | null {
  if (mark.why === null || mark.why === 'other') return null;
  return `Closed for ${CLOSURE_REASON_WORDS[mark.why].toLowerCase()}.`;
}

/** The chip's words for a season. */
export function seasonLabel(mark: SeasonMark): string {
  const months = monthNames();
  const words = `open from ${months[mark.from_month - 1]} to ${months[mark.until_month - 1]}`;
  return mark.shifts ? `Usually ${words}` : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}
