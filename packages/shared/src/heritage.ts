/**
 * What UNESCO's list says of a World Heritage Site (#2648): the four facts its
 * World Heritage membership holds, by the names a run's change record and a
 * curator's claim give them, and the criteria's vocabulary in the List's order.
 *
 * The schema states the vocabulary too, in the CHECK on
 * `record_heritage_inscriptions.criteria` (`db/init/10-world-heritage.sql`),
 * held to this list by `backend/src/db/heritageWriter.db.test.ts`.
 */

/**
 * The year the World Heritage Convention was adopted: no stay on its lists
 * begins before it. A curator's correction is refused a stay that does (#2648).
 */
export const FIRST_LIST_YEAR = 1972;

/** UNESCO's ten selection criteria as the List writes them, in its order: (i)-(vi) cultural, (vii)-(x) natural. */
export const HERITAGE_CRITERIA = ['(i)', '(ii)', '(iii)', '(iv)', '(v)', '(vi)', '(vii)', '(viii)', '(ix)', '(x)'] as const;
export type HeritageCriterion = (typeof HERITAGE_CRITERIA)[number];

/** The four facts, as a change record and a claim (`curated_fields`) name them. */
export const HERITAGE_FIELDS = {
  /** The criteria the site is inscribed under, a set. */
  criteria: 'heritage.criteria',
  /** The inscribed property's area in hectares, never its buffer zone's. */
  area: 'heritage.area',
  /** The stays on the List of World Heritage in Danger, a list of periods. */
  danger: 'heritage.danger',
  /** The periods the site is on the List, a list of periods. */
  listing: 'heritage.listing',
} as const;
export type HeritageField = (typeof HERITAGE_FIELDS)[keyof typeof HERITAGE_FIELDS];

const isCriterion = (code: string): code is HeritageCriterion => (HERITAGE_CRITERIA as readonly string[]).includes(code);

/**
 * The criteria a list names, each once and in the List's order, or null where
 * it names none: a statement of (ii) twice is one criterion, and (iv)(ii) is
 * stored as (ii)(iv). A code outside the ten is left out.
 */
export function criteriaSet(codes: readonly string[]): HeritageCriterion[] | null {
  const named = new Set(codes.map((code) => code.trim().toLowerCase()).filter(isCriterion));
  const set = HERITAGE_CRITERIA.filter((code) => named.has(code));
  return set.length > 0 ? set : null;
}

/**
 * The criteria a text names as bracketed numerals, any case, the way UNESCO's
 * dataset writes them: "(i)(ii)(iv)" for Cologne Cathedral. Null where it
 * names none.
 */
export function criteriaOfText(text: string | null | undefined): HeritageCriterion[] | null {
  return criteriaSet((text ?? '').match(/\([ivx]+\)/gi) ?? []);
}
