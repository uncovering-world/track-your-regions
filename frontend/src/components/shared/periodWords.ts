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
import { comparePlaceDates, ENDING_WORDS, samePlaceDate, type PlaceDate, type PlaceEnding } from '@tyr/shared/lifetime';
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

/**
 * A place's standing beside the founding of the institution it is (#3105,
 * #3174), as the card's dates line and the curate dialog's Dates section
 * both read it: a first start that is the founding's says nothing more, one
 * later than the founding is when the museum came to this building
 * (`arrived`), and one earlier is its building's own date and stays a start.
 * The Gemäldegalerie, founded in 1830 and at the Kulturforum since 1998,
 * reads "Founded in 1830. In this building since 1998."; founded in 1830 and
 * standing from 1830, it reads "Founded in 1830." alone. `stood` is the
 * standing with that first start left out.
 */
export function besideFounding<D extends PlaceDate, P extends { from: D | null }>(
  founded: D | null | undefined, stood: readonly P[],
): { arrived: D | null; stood: readonly P[] } {
  const [first] = stood;
  if (!founded || !first?.from) return { arrived: null, stood };
  const arrived = comparePlaceDates(first.from, founded) > 0 ? first.from : null;
  if (!arrived && !samePlaceDate(first.from, founded)) return { arrived: null, stood };
  return { arrived, stood: [{ ...first, from: null }, ...stood.slice(1)] };
}

/**
 * The place's own dates as the Dates section's lines (#3174): the founding
 * of the institution it is first ("Founded 1830"), then its standing as it
 * reads beside the founding (`besideFounding`): "In this building since
 * 1998" where the museum came later, and no "Built 1830" where the standing
 * starts on the founding.
 */
export function placeDateRows(periods: readonly Period[], founded: PeriodDate | null): DateRow[] {
  const { arrived, stood } = besideFounding(founded, periods);
  return [
    ...(founded ? [{ label: STARTS.founding[0], when: periodDateWords(founded) }] : []),
    ...(arrived ? [{ label: periods[0].ended ? 'In this building from' : 'In this building since', when: periodDateWords(arrived) }] : []),
    ...standingRows(stood),
  ];
}
