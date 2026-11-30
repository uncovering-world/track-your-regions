/**
 * How the place's history reads a curator's acts on its closures and seasons
 * (#2649): the answer to OpenStreetMap's proposal ("Closed until 2027, from
 * OpenStreetMap"), and the curate dialog's end, correction and removal. The
 * closure and the season read as their marks do (`closureWords.ts`).
 */

import type { ClosureMark } from '../../api/experiences';
import { closureLabel, seasonLabel } from './closureWords';

type Details = Record<string, unknown>;

/** A mark's words inside a sentence: its first letter lowered, a month's name kept. */
const inSentence = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

const noteOf =(d: Details): string | null => (typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null);

const until = (d: Details): ClosureMark['until'] => {
  const u = d.until as { year?: unknown; month?: unknown; day?: unknown } | null | undefined;
  return u && typeof u.year === 'number'
    ? { year: u.year, month: typeof u.month === 'number' ? u.month : null, day: typeof u.day === 'number' ? u.day : null }
    : null;
};

const season = (d: Details): string | null =>
  (typeof d.fromMonth === 'number' && typeof d.untilMonth === 'number'
    ? seasonLabel({ from_month: d.fromMonth, until_month: d.untilMonth, shifts: d.shifts === true })
    : null);

/** "Closed until 2027, from OpenStreetMap", "OpenStreetMap's season refused". */
export function formatTimeProposalAnswered(d: Details): string | null {
  if (d.answer !== 'yes' && d.answer !== 'no') return null;
  let words: string | null;
  if (d.answer === 'no') words = d.what === 'season' ? "OpenStreetMap's season refused" : "OpenStreetMap's closure refused";
  else if (d.what === 'season') words = `${season(d) ?? 'A season'}, from OpenStreetMap`;
  else words = `${closureLabel({ until: until(d), why: null })}, from OpenStreetMap`;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}

/** "Closure ended", "Closure taken off", "Closure corrected: closed until 2027". */
export function formatClosureChanged(d: Details): string | null {
  let words: string;
  if (d.act === 'end') words = d.removed === true ? 'Closure taken off: it was never closed' : 'Closure ended';
  else if (d.act === 'correct') words = `Closure corrected: ${inSentence(closureLabel({ until: until(d), why: null }))}`;
  else return null;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}

/** "Season removed", "Season corrected: open from May to September". */
export function formatSeasonChanged(d: Details): string | null {
  let words: string;
  if (d.act === 'remove') words = 'Season removed';
  else if (d.act === 'correct') words = `Season corrected: ${inSentence(season(d) ?? '')}`;
  else return null;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}
