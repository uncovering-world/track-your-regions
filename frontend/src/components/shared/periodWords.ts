/**
 * A place's periods in words (#2649): the dates the curate dialog's Dates
 * section and the held-period card print. "Built 1808", "Opened 5 July 2012"
 * (`startWord`, `@tyr/shared/lifetime`), "Destroyed 8 March 1966", "Rebuilt
 * 19 August 2000"; a date the source states by its
 * span reads as one ("1880s", "12th century"), an approximate one with "c.",
 * a year before the common era with "BC" and one under 1000 with "AD"; a
 * span the year does not fit reads "about" the year (`readsAbout`, all of it
 * `@tyr/shared/dateWords`, which the backend's sentences read too). A work's made date reads by the
 * same rule (`madeWords`). How it ended is `ENDING_WORDS`
 * (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { madeDateWords, readsAbout, spanWords, type MadeDateSaid } from '@tyr/shared/dateWords';
import { comparePlaceDates, ENDING_WORDS, samePlaceDate, startWord, type PlaceDate, type PlaceEnding, type StartOf } from '@tyr/shared/lifetime';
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
 * When a work was made, as a reader reads it (#2651, #3354): "1503", "16th
 * century", "about 100 BC", "1494–1498" (`madeDateWords`). As precisely as its
 * source states it, never more: a work dated to its century reads the century.
 * Null where it holds none.
 */
export function madeWords(made: MadeDateSaid | null | undefined): string | null {
  return made ? madeDateWords(made, dayWords) : null;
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

/**
 * One line of a place's dates: what happened, and when. `starts` is, on the
 * start of the place's own standing, the period that starts then, where a
 * curator may say whether it is an opening (#3355): not one known to a decade
 * or coarser, which never is.
 */
export interface DateRow { label: string; when: string; starts?: Period }

/**
 * A place's standing periods as lines: its first start is when it was built,
 * or opened, a later one when it was rebuilt, or reopened (`startWord`), and
 * each end says how it ended. An institution's founding (#3105) reads as when
 * it was founded, or opened. A date not known reads as "No date"; a start not
 * known is left out.
 */
export function standingRows(periods: readonly Period[], of: StartOf = 'place'): DateRow[] {
  return periods.flatMap((period, index) => [
    ...(period.from ? [{
      label: startWord(of, period.from, index > 0), when: periodDateWords(period.from),
      ...(of === 'place' && period.from.span === null ? { starts: period } : {}),
    }] : []),
    ...(period.ended ? [{ label: endingWord(period.ending), when: period.until ? periodDateWords(period.until) : 'No date' }] : []),
  ]);
}

/**
 * A place's standing beside the founding of the institution it is (#3105,
 * #3174), as the card's dates line and the curate dialog's Dates section
 * both read it: a first start that is the founding's says nothing more, one
 * later than the founding is when the museum came to this building
 * (`arrived`), and every one earlier is its building's own date and stays a
 * start, of when it was built: the Albertinum, a museum founded in 1887 in an
 * arsenal of 1563, did not open in 1563 (#3355). Two openings that may be the same day
 * are one: a museum that opened in 1902 does not open again on 5 May 1902.
 * The Gemäldegalerie, founded in 1830 and at the Kulturforum since 1998,
 * reads "Founded in 1830. In this building since 1998."; founded in 1830 and
 * standing from 1830, it reads "Founded in 1830." alone. `stood` is the
 * standing with that first start left out.
 */
export function besideFounding<D extends PlaceDate & { opening?: boolean }, P extends { from: D | null }>(
  founded: D | null | undefined, stood: readonly P[],
): { arrived: D | null; stood: readonly P[] } {
  const [first] = stood;
  const ofBuilding = (one: P): P => (founded && one.from && comparePlaceDates(one.from, founded) < 0 ? { ...one, from: { ...one.from, opening: false } } : one);
  const apart = { arrived: null, stood: stood.map(ofBuilding) };
  if (!founded || !first?.from) return apart;
  const order = comparePlaceDates(first.from, founded);
  const arrived = order > 0 ? first.from : null;
  const oneEvent = samePlaceDate(first.from, founded) || (first.from.opening && founded.opening && order === 0);
  if (!arrived && !oneEvent) return apart;
  return { arrived, stood: [{ ...first, from: null }, ...stood.slice(1)] };
}

/**
 * The place's own dates as the Dates section's lines (#3174): the founding
 * of the institution it is first ("Founded 1830", "Opened 1902"), then its
 * standing as it reads beside the founding (`besideFounding`): "In this
 * building since 1998" where the museum came later, and no "Built 1830" where
 * the standing starts on the founding. The founding words the start beside
 * it, so that one is no curator's to word.
 */
export function placeDateRows(periods: readonly Period[], founded: PeriodDate | null): DateRow[] {
  const { arrived, stood } = besideFounding(founded, periods);
  return [
    ...(founded ? [{ label: startWord('founding', founded), when: periodDateWords(founded) }] : []),
    ...(arrived ? [{ label: periods[0].ended ? 'In this building from' : 'In this building since', when: periodDateWords(arrived) }] : []),
    ...standingRows(stood).map(({ starts, ...row }) => (starts && periods.includes(starts) ? { ...row, starts } : row)),
  ];
}
