/**
 * The days a place stood at a site, as a past position's line, question and
 * button say them (#2893): "from 12 Dec 1998 until 2010", "until 1971" where
 * the start is not known.
 */

import { dayWords, type PickedDay } from './DayChoice';
import { periodDateWords, type PeriodDate } from './periodWords';

export function stayWords(from: PickedDay | PeriodDate | null, until: PickedDay | PeriodDate | null): string {
  const words = (day: PickedDay | PeriodDate) => ('span' in day ? periodDateWords(day) : dayWords(day));
  const since = from ? `from ${words(from)} ` : '';
  return until ? `${since}until ${words(until)}` : since.trim();
}
