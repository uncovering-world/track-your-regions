/**
 * What a famous person did at the place their marker stands on, in words
 * (ADR-0279): "was born here", "lived, worked and died here", or "lived near
 * here" where the inscription speaks of a house near the marker. Written round
 * the name, so the name can be a link: `before` it and `after` it.
 */

import { LIFE_ACTS, type LifeAct } from '@tyr/shared/commemorates';

const VERBS: Record<LifeAct, string> = {
  born: 'was born', lived: 'lived', studied: 'studied', worked: 'worked', died: 'died',
};

/** The words round a person's name; with no act read, that the place belongs to their life and no more. */
export function lifeWords(acts: readonly LifeAct[], near = false): { before: string; after: string } {
  const verbs = LIFE_ACTS.filter(act => acts.includes(act)).map(act => VERBS[act]);
  if (verbs.length === 0) return { before: 'A place in the life of ', after: '' };
  const said = verbs.length === 1 ? verbs[0] : `${verbs.slice(0, -1).join(', ')} and ${verbs[verbs.length - 1]}`;
  return { before: '', after: ` ${said} ${near ? 'near here' : 'here'}` };
}
