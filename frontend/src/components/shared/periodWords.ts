/**
 * A place's periods in words (#2649): the dates the curate dialog's Dates
 * section and the held-period card print. "Built 1808", "Destroyed
 * 8 March 1966", "Rebuilt 19 August 2000"; a date the source states by its
 * span reads as one ("1880s", "12th century"), an approximate one with "c.",
 * a year before the common era with "BC" and one under 1000 with "AD"; a
 * span the year does not fit reads "about" the year (`readsAbout`). A work's made date reads by the
 * same rule (`madeWords`). How it ended is `ENDING_WORDS`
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

/**
 * A year as a reader reads it alone: "1503", "AD 200" (a bare "200" reads like
 * "200 BC" beside it), "450 BC", "400,000 BC" (thousands grouped from ten
 * thousand on, where a year stops being a calendar year).
 */
function yearWords(signed: number): string {
  const year = Math.abs(signed);
  const digits = year >= 10_000 ? year.toLocaleString('en') : String(year);
  if (signed < 0) return `${digits} BC`;
  return year < 1000 ? `AD ${digits}` : digits;
}

/**
 * Whether the source's span reads as "about" its year rather than as the span:
 * a decade the year does not open (the Mona Lisa, 1503 stated to the decade,
 * reads "about 1503", never "1500s", which a reader takes for the whole
 * century), a decade before the common era (the Discobolus, "about 450 BC":
 * "450s BC" runs backwards), and anything coarser than a millennium (the
 * Clacton Spear, "about 400,000 BC", never "400th millennium BC").
 */
function readsAbout(date: Pick<PeriodDate, 'year' | 'span'>): boolean {
  if (date.span === 'decade') return date.year < 0 || date.year % 10 !== 0;
  return date.span === 'millennium' && Math.abs(date.year) >= 10_000;
}

/** A date's own words, its circa left out: "1880s", "12th century", "10th millennium BC", "about 1503", a day in the reader's locale. */
export function dateCoreWords(date: Pick<PeriodDate, 'year' | 'month' | 'day' | 'span'>): string {
  const era = date.year < 0 ? ' BC' : '';
  const year = Math.abs(date.year);
  if (readsAbout(date)) return `about ${yearWords(date.year)}`;
  if (date.span === 'decade') return `${year}s`;
  if (date.span === 'century') return `${ordinal(Math.ceil(year / 100))} century${era}`;
  if (date.span === 'millennium') return `${ordinal(Math.ceil(year / 1000))} millennium${era}`;
  if (date.month === null) return yearWords(date.year);
  return dayWords(date);
}

/**
 * When a work was made, as a reader reads it (#2651): "1503", "16th century",
 * "about 100 BC". As precisely as its source states it, never more: a work
 * dated to its century reads the century. Null where it holds none.
 */
export function madeWords(made: Pick<PeriodDate, 'year' | 'month' | 'day' | 'span' | 'circa'> | null | undefined): string | null {
  if (!made) return null;
  const words = dateCoreWords(made);
  return made.circa && !readsAbout(made) ? `about ${words}` : words;
}

/** One end of a period as a curator's screen reads it. */
export function periodDateWords(date: PeriodDate): string {
  const words = dateCoreWords(date);
  return date.circa && !readsAbout(date) ? `c. ${words}` : words;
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
