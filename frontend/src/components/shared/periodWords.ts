/**
 * A place's periods in words (#2649): the dates the curate dialog's Dates
 * section and the held-period card print. "Built 1808", "Destroyed
 * 8 March 1966", "Rebuilt 19 August 2000"; a date the source states by its
 * span reads as one ("1880s", "12th century"), an approximate one with "c.",
 * a year before the common era with "BC" and one under 1000 with "AD"; a
 * span the year does not fit reads "about" the year (`readsAbout`, all of it
 * `@tyr/shared/dateWords`, which the backend's sentences read too). A work's made date reads by the
 * same rule (`madeWords`). How it ended is `ENDING_WORDS`
 * (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { readsAbout, spanWords } from '@tyr/shared/dateWords';
import { ENDING_WORDS, type PlaceEnding } from '@tyr/shared/lifetime';
import type { HeldPeriod } from '../../api/curation';
import { dayWords } from './DayChoice';

export type Period = HeldPeriod['proposed'][number];
export type PeriodDate = NonNullable<Period['from']>;

/**
 * A date's own words, its circa left out: "1880s", "12th century", "10th
 * millennium BC", "about 1503" (`@tyr/shared/dateWords`), a day in the
 * reader's locale.
 */
export function dateCoreWords(date: Pick<PeriodDate, 'year' | 'month' | 'day' | 'span'>): string {
  return spanWords(date) ?? dayWords(date);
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

/** Whose periods a list of lines reads: the place's standing, its standing in one kind, or an institution's founding. */
type RowsOf = 'place' | 'kind' | 'founding';

const STARTS: Record<RowsOf, readonly [string, string]> = {
  place: ['Built', 'Rebuilt'], kind: ['Opened', 'Reopened'], founding: ['Founded', 'Founded'],
};

/**
 * A place's standing periods as lines: its first start is when it was built,
 * or, for its standing in one kind (a museum in Art Museums), when it opened,
 * a later one when it was rebuilt, and each end says how it ended. An
 * institution's founding (#3105) reads as when it was founded. A date not
 * known reads as "No date"; a start not known is left out.
 */
export function standingRows(periods: readonly Period[], of: RowsOf = 'place'): DateRow[] {
  const [first, again] = STARTS[of];
  return periods.flatMap((period, index) => [
    ...(period.from ? [{ label: index === 0 ? first : again, when: periodDateWords(period.from) }] : []),
    ...(period.ended ? [{ label: endingWord(period.ending), when: period.until ? periodDateWords(period.until) : 'No date' }] : []),
  ]);
}
