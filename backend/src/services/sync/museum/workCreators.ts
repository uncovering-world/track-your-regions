/**
 * The makers a work's creator statements (`P170`) name, for both doors: the
 * live pool's rows (`queries.ts parsePool`) and the local subset
 * (`subset/museum.ts`), so the two read one rule.
 *
 * Deduped twice over. By item first: that is the statement's own identity. By
 * folded label as well, for the shape an item cannot catch: Q2415079 (*The
 * Washington Family*) names "Edward Savage" twice under two entities, and a card
 * reading "Edward Savage and Edward Savage" is the source's duplicate made ours.
 *
 * A statement that says its maker is an attribution marks them, and one that
 * takes the attribution back names nobody (`makerStanding`, ADR-0320). A maker
 * one statement names for certain is certain, whatever another says.
 */

import { foldLabel } from '@tyr/shared/labels';
import { makerStanding } from '@tyr/shared/makers';
import { isQid } from '../wikidataUtils.js';

/** One creator statement as a door reads it. */
export interface CreatorStatement {
  /** The maker's item; null where the answer carries only a name. */
  item: string | null;
  label: string | undefined | null;
  /** The values of the statement's `ATTRIBUTION_QUALIFIER_PROPERTIES`. */
  nature: readonly string[];
}

/** A work's makers in the order they were read, and those of them held by attribution, absent where nobody is. */
export interface WorkCreators {
  creators: string[];
  attributedCreators?: string[];
}

export function creatorsOfStatements(statements: readonly CreatorStatement[]): WorkCreators {
  const named: Array<{ keys: string[]; label: string; attributed: boolean }> = [];
  for (const { item, label, nature } of statements) {
    const standing = makerStanding(nature);
    // A label that *is* an item id is the label service answering for an item with no name: it names nobody.
    if (!label || isQid(label) || standing === 'none') continue;
    const keys = [`label:${foldLabel(label)}`, ...(item ? [`qid:${item}`] : [])];
    const held = named.find((maker) => maker.keys.some((key) => keys.includes(key)));
    if (!held) named.push({ keys, label, attributed: standing === 'attributed' });
    else if (standing === 'certain') held.attributed = false;
  }
  const attributedCreators = named.filter((maker) => maker.attributed).map((maker) => maker.label);
  return { creators: named.map((maker) => maker.label), ...(attributedCreators.length ? { attributedCreators } : {}) };
}
