/**
 * How the place's history reads a curator's acts on its closures and seasons
 * (#2649): the answer to OpenStreetMap's proposal ("Closed until 2027, from
 * OpenStreetMap"), and the curate dialog's entry, end, correction and removal,
 * each with the part of the place it is of (#3378): "Closure added for the
 * south wing: closed until March 2027". The closure and the season read as
 * their marks do (`closureWords.ts`).
 */

import type { ClosureMark } from '../../api/experiences';
import { closureAheadLabel, closureLabel, seasonLabel } from './closureWords';

type Details = Record<string, unknown>;

/** A mark's words inside a sentence: its first letter lowered, a month's name kept. */
const inSentence = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

const noteOf = (d: Details): string | null => (typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null);

const dayOf = (day: unknown): ClosureMark['until'] => {
  const u = day as { year?: unknown; month?: unknown; day?: unknown } | null | undefined;
  return u && typeof u.year === 'number'
    ? { year: u.year, month: typeof u.month === 'number' ? u.month : null, day: typeof u.day === 'number' ? u.day : null }
    : null;
};

const season = (d: Details): string | null =>
  (typeof d.fromMonth === 'number' && typeof d.untilMonth === 'number'
    ? seasonLabel({ from_month: d.fromMonth, until_month: d.untilMonth, shifts: d.shifts === true })
    : null);

/** " for the south wing", or nothing where it is of the whole place. */
const forPart = (d: Details): string => (typeof d.part === 'string' ? ` for ${d.part}` : '');

/** "closed until 2027", "closed from March 2027 until June 2027": from when, where the entry says it. */
const closed = (d: Details): string => {
  const from = dayOf(d.from);
  return inSentence(from ? closureAheadLabel(from, dayOf(d.until)) : closureLabel({ until: dayOf(d.until), why: null }));
};

/** "Closed until 2027, from OpenStreetMap", "OpenStreetMap's season refused". */
export function formatTimeProposalAnswered(d: Details): string | null {
  if (d.answer !== 'yes' && d.answer !== 'no') return null;
  let words: string | null;
  if (d.answer === 'no') words = d.what === 'season' ? "OpenStreetMap's season refused" : "OpenStreetMap's closure refused";
  else if (d.what === 'season') words = `${season(d) ?? 'A season'}, from OpenStreetMap`;
  else words = `${closureLabel({ until: dayOf(d.until), why: null })}, from OpenStreetMap`;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}

/** "Closure added for the south wing: closed until March 2027", "Closure ended", "Closure taken off", "Closure corrected: closed until 2027". */
export function formatClosureChanged(d: Details): string | null {
  let words: string;
  if (d.act === 'add') words = `Closure added${forPart(d)}: ${closed(d)}`;
  else if (d.act === 'end') words = d.removed === true ? `Closure taken off${forPart(d)}: it was never closed` : `Closure ended${forPart(d)}`;
  else if (d.act === 'correct') words = `Closure corrected${forPart(d)}: ${closed(d)}`;
  else return null;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}

/** "Season added for the palace: open from April to October", "Season removed", "Season corrected: open from May to September". */
export function formatSeasonChanged(d: Details): string | null {
  let words: string;
  if (d.act === 'remove') words = `Season removed${forPart(d)}`;
  else if (d.act === 'add' || d.act === 'correct') words = `Season ${d.act === 'add' ? 'added' : 'corrected'}${forPart(d)}: ${inSentence(season(d) ?? '')}`;
  else return null;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}
