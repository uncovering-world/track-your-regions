/**
 * How well the reading of the parts' years agrees with the reference
 * (`reference.ts`), at each line and each chance of a part out of the order
 * (#3562, ADR-0322). Nothing is asked here: the answers are read once and
 * weighed at every setting.
 */

import { startsOf, type PartAnswers, type SitePlan } from './reading.js';
import { yearInReference, type ReferenceSite } from './reference.js';

/** A line and a chance of standing out of the order. */
export interface Setting { takenAt: number; outOfOrder: number }

/** What a setting makes of one part. */
export interface PartOutcome {
  site: string;
  ref: string;
  name: string;
  /** What dated it, or would have: a part only the articles can date is `article`, dated or not. */
  step: 'arrival' | 'number' | 'settled' | 'article';
  /** Null where it is not known. */
  year: number | null;
  /** Null where the reference does not date it. */
  reference: number | null;
  /** The reference's year is among the decisions UNESCO names. */
  possible: boolean;
  sure: number;
}

/** Counts of a set of outcomes. */
export interface Tally { parts: number; right: number; wrong: number; unknown: number; unchecked: number }

/** A site with its answers, ready to be weighed. */
export interface MeasuredSite { plan: SitePlan; answers: PartAnswers | null; reference: ReferenceSite }

/** Every part of `sites` at one setting. A part the reference does not hold is left out. */
export function outcomesAt(sites: readonly MeasuredSite[], setting: Setting): PartOutcome[] {
  return sites.flatMap(({ plan, answers, reference }) => {
    const years = [plan.decisions.inscribed, ...plan.decisions.later];
    return startsOf(plan, answers, setting).flatMap(({ part, start, sure }, at): PartOutcome[] => {
      const said = yearInReference(reference, part);
      if (said === undefined) return [];
      return [{
        site: plan.site.site, ref: part.ref, name: part.name, step: plan.parts[at].basis ?? 'article',
        year: start === 'not-known' ? null : start.year, reference: said, possible: said !== null && years.includes(said), sure,
      }];
    });
  });
}

/** Whether an outcome gives a year the reference does not. */
export const isWrong = ({ year, reference }: PartOutcome): boolean => year !== null && reference !== null && year !== reference;

export function tallyOf(outcomes: readonly PartOutcome[]): Tally {
  const dated = outcomes.filter(({ year }) => year !== null);
  const wrong = dated.filter(isWrong).length;
  const unchecked = dated.filter(({ reference }) => reference === null).length;
  return { parts: outcomes.length, right: dated.length - wrong - unchecked, wrong, unknown: outcomes.length - dated.length, unchecked };
}

/** How many parts left not known one wrong year is worth: a reader takes a year at its word, and sees that one is missing. */
export const WRONG_COSTS = 10;

/** The setting a set of sites would choose: the most parts dated right, less `WRONG_COSTS` for each dated wrong. The first of equals. */
export function chosenSetting(sites: readonly MeasuredSite[], settings: readonly Setting[]): Setting {
  const worth = settings.map((setting) => {
    const { right, wrong } = tallyOf(outcomesAt(sites, setting));
    return { setting, worth: right - WRONG_COSTS * wrong };
  });
  return worth.reduce((best, one) => (one.worth > best.worth ? one : best)).setting;
}

/** Each site at the setting all the others would choose, so no site has a say in how it is judged. */
export function leavingEachOut(
  sites: readonly MeasuredSite[], settings: readonly Setting[],
): { outcomes: PartOutcome[]; chosen: Map<string, number> } {
  const chosen = new Map<string, number>();
  const outcomes = sites.flatMap((site) => {
    const setting = chosenSetting(sites.filter((other) => other !== site), settings);
    const key = `${setting.takenAt} / ${setting.outOfOrder}`;
    chosen.set(key, (chosen.get(key) ?? 0) + 1);
    return outcomesAt([site], setting);
  });
  return { outcomes, chosen };
}
