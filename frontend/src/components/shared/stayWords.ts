/**
 * The days a place stood at a site, as a past position's line, question and
 * button say them (#2893): "from 12 Dec 1998 until 2010", "until 1971" where
 * the start is not known; and a condition's, a ruin's (#3135) or a span not in worship (#3254).
 */

import { dayWords, type PickedDay } from './DayChoice';
import { periodDateWords, type PeriodDate } from './periodWords';

/** A day as a form picked it, or as a period holds it. */
type StayDay = PickedDay | PeriodDate;

export function stayWords(from: StayDay | null, until: StayDay | null): string {
  const words = (day: StayDay) => ('span' in day ? periodDateWords(day) : dayWords(day));
  const since = from ? `from ${words(from)} ` : '';
  return until ? `${since}until ${words(until)}` : since.trim();
}

/** The days of a condition, a ruin or a span not in worship, as its row, its button and its log entry say them: "since 22 Nov 1943", "from 1945 until 2005". */
export function conditionDays(from: StayDay | null, until: StayDay | null): string {
  if (until) return stayWords(from, until);
  if (!from) return 'since a date not known';
  return `since ${'span' in from ? periodDateWords(from) : dayWords(from)}`;
}

/**
 * The days of a period of a dated fact, as its row, its button and a use's log entry say them, and
 * as the card's dates line does (`sentenceOfUse`): "since 1236" while it
 * holds, "from AD 786 until 1236", "from 1920" where it ended on a day not
 * known, "ended, its dates not known" where neither is known.
 */
export function periodDays(from: StayDay | null, ended: boolean, until: StayDay | null): string {
  if (!ended) return conditionDays(from, null);
  return stayWords(from, until) || 'ended, its dates not known';
}
