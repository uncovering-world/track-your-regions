/**
 * What a famous person did at the place their marker stands on, in words
 * (ADR-0279): "was born here", "lived, worked and died here", or "lived near
 * here" where the inscription speaks of a house near the marker. Written round
 * the name, so the name can be a link: `before` it and `after` it.
 */

import { LIFE_ACTS, subjectLineParts, type LifeAct, type SubjectLinePart } from '@tyr/shared/commemorates';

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

/** The whole line as plain text, where the name is no link: "Ada Lovelace lived near here". */
export function lifeLine(name: string, acts: readonly LifeAct[], near = false): string {
  const { before, after } = lifeWords(acts, near);
  return `${before}${name}${after}`;
}

/**
 * A list of subjects as a curator's page and the history word it: each person
 * at a marker by what they did there, then the others as `subjectLineParts`
 * groups them. A life's role is on no card, so only the history says it
 * (`withRoles`): a change of it alone would otherwise read there as no change.
 */
export function markedLineParts<T extends { role?: string | null; acts?: readonly LifeAct[]; near?: boolean }>(
  subjects: readonly T[], withRoles = false,
): SubjectLinePart<T>[] {
  const lives = subjects.filter(subject => subject.acts);
  const others = subjectLineParts(subjects.filter(subject => !subject.acts));
  const said = lives.flatMap((subject, i): SubjectLinePart<T>[] => {
    const { before, after } = lifeWords(subject.acts ?? [], subject.near);
    const role = withRoles && subject.role ? `, as ${subject.role}` : '';
    return [{ text: (i > 0 ? '; ' : '') + before }, { subject }, { text: after + role }];
  });
  return [...said, ...(said.length > 0 && others.length > 0 ? [{ text: '; ' }] : []), ...others];
}
