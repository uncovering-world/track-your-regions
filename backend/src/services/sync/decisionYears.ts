/**
 * The years UNESCO decided on a World Heritage site, off its dataset: the
 * inscription (`date_inscribed`) and every year after it (`secondary_dates`).
 * The dataset never says what a later decision did: added parts, moved a
 * boundary or gave a criterion (#2662, #3562).
 */

/** The years of a site's decisions. */
export interface DecisionYears {
  inscribed: number;
  /** The years after the inscription, in order; none for a site of one decision. */
  later: number[];
}

/** The years a field of the dataset names ("1993, 2015"). */
const yearsIn = (value: unknown): number[] => [...String(value ?? '').matchAll(/\b\d{4}\b/g)].map(([found]) => Number(found));

/**
 * The site's decisions, or undefined where the record does not tell them: it
 * names no year of inscription, or it comes without `secondary_dates`, a copy
 * taken before the run asked for the field.
 */
export function decisionYears(record: { date_inscribed?: string | number; secondary_dates?: string | null }): DecisionYears | undefined {
  const [inscribed] = yearsIn(record.date_inscribed);
  if (record.secondary_dates === undefined || inscribed === undefined) return undefined;
  const later = [...new Set(yearsIn(record.secondary_dates))].filter((year) => year > inscribed).sort((a, b) => a - b);
  return { inscribed, later };
}
