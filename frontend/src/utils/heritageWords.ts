/**
 * What the List says of a World Heritage Site, in the words a curator reads it
 * in (#2648): a stay on the Danger List as its two ends ("2004 – 2006", or
 * "Since 2013" for the stay the site is on today), an area in hectares, the
 * year a site was listed, and what a curator's criteria add to UNESCO's or
 * take out of them. The arrival card, the correction dialog, the conflict card
 * and the place's history read these, so one fact reads one way on each.
 */

import type { HERITAGE_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { formatApproximateDate } from './dateFormat';
import { criterionLabel } from './unescoCriteria';

/** Why a World Heritage fact is corrected, where these words say it closer than the shared ones: the codes a query groups by stay the shared ones. */
export const HERITAGE_REASON_WORDS: Partial<Record<(typeof HERITAGE_CORRECTION_REASON_CODES)[number], string>> = {
  'source-page': 'UNESCO’s own page says otherwise',
  'source-text': 'UNESCO’s data can’t be used as written',
};

/** One end of a period as a read sends it: a year, maybe its month and day. */
export interface HeritageDay { year: number; month: number | null; day: number | null }

/** A period on a list: when it began, whether it ended, and when. */
export interface HeritageSpan { from: HeritageDay | null; ended: boolean; until: HeritageDay | null }

const dayText = (date: HeritageDay | null, alwaysYear = false): string => (date ? formatApproximateDate(date, alwaysYear) : 'not known');

/**
 * "2004 – 21 Jul 2021": a period's two ends, an open one as "Since 1987". Where
 * both ends show, each names its year, or a bare "9 Feb" reads as the other end's.
 */
export function spanText(period: HeritageSpan): string {
  if (!period.ended) return `Since ${dayText(period.from)}`;
  return `${dayText(period.from, true)} – ${dayText(period.until, true)}`;
}

/**
 * A site's stays on the Danger List, one after another, or that none is
 * recorded: an empty record proves nothing, since UNESCO's data states none of
 * Cologne Cathedral's 2004 to 2006 stay.
 */
export function staysText(stays: readonly HeritageSpan[] | null | undefined, none = 'None recorded'): string {
  return !stays || stays.length === 0 ? none : stays.map(spanText).join('. ');
}

const hectares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

/** An inscribed area as "12 ha", or that the List gives none. */
export function areaText(areaHa: number | null | undefined): string {
  return areaHa === null || areaHa === undefined ? 'Not given' : `${hectares.format(areaHa)} ha`;
}

/** The year the site was listed, off its last listing, or null where none gives one. */
export function listedSince(listings: ReadonlyArray<{ from: HeritageDay | null }>): number | null {
  return listings.at(-1)?.from?.year ?? null;
}

/** The criteria one list holds that the other does not, each by its label. */
export function criteriaApart(theirs: readonly string[] | null, others: readonly string[] | null): string[] {
  return (theirs ?? []).filter((code) => !(others ?? []).includes(code)).map(criterionLabel);
}

/** Labels as a list in words: "A", "A and B", "A, B and C". */
export function inWords(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

/** A World Heritage fact's value as the place's history writes it: criteria by their labels, an area, the stays. */
export function heritageValueText(field: string, value: unknown): string | null {
  if (field === 'heritage.criteria') {
    return Array.isArray(value) && value.length > 0 ? value.map((code) => criterionLabel(String(code))).join(', ') : 'Not given';
  }
  if (field === 'heritage.area') return areaText(typeof value === 'number' ? value : null);
  if (field === 'heritage.danger') return staysText(Array.isArray(value) ? value as HeritageSpan[] : null);
  return null;
}
