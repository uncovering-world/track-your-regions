/**
 * The words of a work's departure as a review row (#2622, mock C2): what a
 * reader sees of the work at the museum now and what the run read, where it
 * read it, and the two answers. *The Concert* at the Isabella Stewart Gardner
 * Museum reads "Here | Left 18 March 1990, location since then: unknown |
 * Wikidata, The Concert, location (P276), ended | Keep it here, It left".
 *
 * Pure, over the value the run filed (`LINK_PERIODS_FIELD`): a link's periods
 * in time order, each end with the property and statement it was read from.
 */

import { LINK_ENDINGS, type LinkEnding } from '@tyr/shared/lifetime';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { periodDateWords, type PeriodDate } from '../shared/periodWords';
import { propertyWords, type ReadFrom } from './fieldRowWords';

/** One end of a period, with where the run read it. */
interface LinkDate extends PeriodDate {
  property: string | null;
  statement: string | null;
}

/** One period of the work at the museum, as the run filed it. */
export interface LinkPeriodValue {
  from: LinkDate | null;
  ended: boolean;
  until: LinkDate | null;
  ending: LinkEnding | null;
}

const isDate = (value: unknown): value is LinkDate =>
  typeof value === 'object' && value !== null && typeof (value as { year?: unknown }).year === 'number';

/** The periods a filed value holds; none for null, and none for anything that is not a list of periods. */
export function linkPeriodsOf(value: unknown): LinkPeriodValue[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): LinkPeriodValue[] => {
    const period = item as Partial<Record<keyof LinkPeriodValue, unknown>> | null;
    if (!period || typeof period.ended !== 'boolean') return [];
    const ending = LINK_ENDINGS.find(word => word === period.ending) ?? null;
    return [{
      from: isDate(period.from) ? period.from : null,
      ended: period.ended,
      until: isDate(period.until) ? period.until : null,
      ending,
    }];
  });
}

/** Whether a work with these periods is here today: with none, or with one still open. */
export const hereBy = (periods: readonly LinkPeriodValue[]): boolean =>
  periods.length === 0 || periods.some(period => !period.ended);

/** What the property a departure was read from holds: a work's location, its collection. */
const HELD_BY: Record<string, string> = { P276: 'location', P195: 'collection' };

/** The note under a departure: where the work is since, as far as the source says. */
function sinceNote(period: LinkPeriodValue): string | null {
  const what = HELD_BY[period.until?.property ?? ''] ?? 'whereabouts';
  if (period.ending === 'lost') return `${what} since then: unknown`;
  if (period.ending === 'moved') return `${what} since then: another place`;
  if (period.ending === 'stolen') return 'stolen';
  if (period.ending === 'destroyed') return 'destroyed';
  return null;
}

/** One side's value and the note under it: "Here", "Here since 1892", "Left 18 March 1990". */
export function linkSideWords(periods: readonly LinkPeriodValue[]): { value: string; note: string | null } {
  const last = periods.at(-1);
  if (!last) return { value: 'Here', note: null };
  if (!last.ended) return { value: last.from ? `Here since ${periodDateWords(last.from)}` : 'Here', note: null };
  return { value: last.until ? `Left ${periodDateWords(last.until)}` : 'Left', note: sinceNote(last) };
}

/**
 * Where the run read the change: the work's item, and the property its last
 * period's end, or its start, was read from, "ended" where the end is the
 * statement's own end time rather than the start of the one after it.
 */
export function linkReadFrom(work: { ref: string | null; name: string }, periods: readonly LinkPeriodValue[]): ReadFrom[] {
  const last = periods.at(-1);
  const date = last?.ended ? last.until : last?.from;
  if (!date?.property) return [];
  const ownEnd = Boolean(last?.ended && date.statement && date.statement === last.from?.statement);
  return [{
    label: `Wikidata, ${work.name}`,
    href: wikidataItemUrl(work.ref),
    detail: `${propertyWords(date.property)}${ownEnd ? ', ended' : ''}`,
  }];
}

/** The two answers, current first: a departure is kept here or taken as left; any other change kept or used. */
export function linkAnswerWords(now: readonly LinkPeriodValue[], proposed: readonly LinkPeriodValue[]): { keep: string; take: string } {
  return hereBy(now) && !hereBy(proposed) ? { keep: 'Keep it here', take: 'It left' } : { keep: 'Keep', take: 'Use new dates' };
}
