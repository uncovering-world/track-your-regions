/**
 * Where a place's claims name each subject (#2650): the property each list of
 * its claims is read from, and the best-rank statement that names an item under
 * it, which the subject's row keeps (`experience_subjects.statement`). Read
 * alike from the subset and the live service, so it sits apart from both.
 */

import type { ClaimList, SubjectClaims } from './commemorates.js';

/** The properties a place's claims name its subjects by. */
export type SubjectProperty = 'P547' | 'P921' | 'P138' | 'P180' | 'P793';

/** The property each list of a place's claims is read from. */
export const CLAIM_PROPERTIES: Readonly<Record<ClaimList, SubjectProperty>> = {
  commemorates: 'P547', mainSubjects: 'P921', namedAfter: 'P138', depicts: 'P180', significantEvents: 'P793',
};

/**
 * The claims with the statement that names an item under a property, the first
 * one where several do. An early statement's id begins with a lower-case `q`
 * (`q42$…`), written as the item is.
 */
export function withStatement(claims: SubjectClaims, property: SubjectProperty, item: string, statement: string): void {
  const named = claims.statements?.[property] ?? {};
  if (Object.hasOwn(named, item)) return;
  claims.statements = { ...claims.statements, [property]: { ...named, [item]: statement.replace(/^q/, 'Q') } };
}
