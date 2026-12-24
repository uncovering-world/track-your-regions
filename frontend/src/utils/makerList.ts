/**
 * "Made by Daniel Chester French; Architect: Henry Bacon": a place's makers as
 * one sentence, for the surfaces that name them in a line rather than a list —
 * a review row's two sides and the curation trail (#2651). The card's own list
 * is `MakersList`, which shows the same groups as a two-column list.
 *
 * Each role is named as the card names it (`MAKER_ROLE_WORDS`), plural where it
 * holds several, and its names in the list's order, as the card lists them. A
 * maker held by attribution says so after the name: "Sōami (attributed)"
 * (ADR-0320).
 */

import { MAKER_ROLE_WORDS, makersByRole, makersOf, type MakerRole } from '@tyr/shared/makers';
import { ATTRIBUTED } from './creatorList';

/** A role's name over `count` makers: "Architect", "Architects". */
export function makerRoleName(role: MakerRole, count: number): string {
  return count > 1 ? MAKER_ROLE_WORDS[role].plural : MAKER_ROLE_WORDS[role].name;
}

/** A role's hint over `count` makers, as its name's hover shows it. */
export function makerRoleHint(role: MakerRole, count: number): string {
  return count > 1 ? MAKER_ROLE_WORDS[role].pluralHint : MAKER_ROLE_WORDS[role].hint;
}

/** A role's names in the list's order: "Jean Chalgrin, Louis-Robert Goust". */
export function makerNames(makers: readonly { label: string; attributed?: boolean }[]): string {
  return makers.map(maker => (maker.attributed ? `${maker.label} ${ATTRIBUTED}` : maker.label)).join(', ');
}

/** The sentence, or null where the value names no maker. */
export function makersSentence(value: unknown): string | null {
  const makers = makersOf(value);
  if (!makers || makers.length === 0) return null;
  return makersByRole(makers)
    .map(group => `${makerRoleName(group.role, group.makers.length)}: ${makerNames(group.makers)}`)
    .join('; ');
}
