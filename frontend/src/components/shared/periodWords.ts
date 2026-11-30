/**
 * A place's periods in words (#2649): the dates the curate dialog's Dates
 * section and the held-period card print. "Built 1808", "Destroyed
 * 8 March 1966", "Rebuilt 19 August 2000"; a date the source states by its
 * span reads as one ("1880s", "12th century"), an approximate one with "c.",
 * a year before the common era with "BC". How it ended is `ENDING_WORDS`
 * (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { ENDING_WORDS, type PlaceEnding } from '@tyr/shared/lifetime';
import type { HeldPeriod } from '../../api/curation';
import { dayWords } from './DayChoice';

export type Period = HeldPeriod['proposed'][number];
export type PeriodDate = NonNullable<Period['from']>;

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

/** A date's own words, its circa left out: "1880s", "12th century", "10th millennium BC", a day in the reader's locale. */
export function dateCoreWords(date: Pick<PeriodDate, 'year' | 'month' | 'day' | 'span'>): string {
  const era = date.year < 0 ? ' BC' : '';
  const year = Math.abs(date.year);
  if (date.span === 'decade') return `${year - (year % 10)}s${era}`;
  if (date.span === 'century') return `${ordinal(Math.ceil(year / 100))} century${era}`;
  if (date.span === 'millennium') return `${ordinal(Math.ceil(year / 1000))} millennium${era}`;
  return dayWords(date);
}

/** One end of a period as a curator's screen reads it. */
export function periodDateWords(date: PeriodDate): string {
  const words = dateCoreWords(date);
  return date.circa ? `c. ${words}` : words;
}

/** The word for how a standing ended, or "Ended" where it is not said. */
export function endingWord(ending: PlaceEnding | null): string {
  return ending ? ENDING_WORDS[ending] : 'Ended';
}

/** One line of a place's dates: what happened, and when. */
export interface DateRow { label: string; when: string }

/**
 * A place's standing periods as lines: its first start is when it was built,
 * or, for its standing in one kind (a museum in Art Museums), when it opened,
 * a later one when it was rebuilt, and each end says how it ended. A date not
 * known reads as "No date"; a start not known is left out.
 */
export function standingRows(periods: readonly Period[], of: 'place' | 'kind' = 'place'): DateRow[] {
  const [first, again] = of === 'place' ? ['Built', 'Rebuilt'] : ['Opened', 'Reopened'];
  return periods.flatMap((period, index) => [
    ...(period.from ? [{ label: index === 0 ? first : again, when: periodDateWords(period.from) }] : []),
    ...(period.ended ? [{ label: endingWord(period.ending), when: period.until ? periodDateWords(period.until) : 'No date' }] : []),
  ]);
}
