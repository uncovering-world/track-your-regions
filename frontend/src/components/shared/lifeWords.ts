/**
 * What a famous person did at the place their marker stands on, and when, in
 * words (ADR-0279, ADR-0280): "was born here in 1883", "lived, worked and died
 * here", or "lived near here" where the inscription speaks of a house near the
 * marker. On a card it is written round the name, so the name can be a link:
 * `before` it and `after` it. In a list it stands under the marker's name alone.
 */

import { LIFE_ACTS, subjectLineParts, type LifeAct, type SubjectLinePart } from '@tyr/shared/commemorates';
import type { Experience } from '../../api/experiences';

const VERBS: Record<LifeAct, string> = {
  born: 'was born', lived: 'lived', studied: 'studied', worked: 'worked', died: 'died',
};

/** What a marker says of one person: the acts, whether near it, and the years. */
export interface LifeSaid {
  acts?: readonly LifeAct[];
  near?: boolean;
  from?: number | null;
  until?: number | null;
}

/** The years after what they did: ", 1904–1908", " in 1828", " from 1945" or " until 1903"; nothing where none is said. */
function when({ from, until }: LifeSaid): string {
  if (from && until) return from === until ? ` in ${from}` : `, ${from}–${until}`;
  if (from) return ` from ${from}`;
  return until ? ` until ${until}` : '';
}

const listed = (words: readonly string[]): string =>
  (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/**
 * What they did, where and when, or null where no act was read: "lived here,
 * 1904–1908". A birth or a death alone has one year. Where one of the two is
 * all that is dated, the year is said of it and never of the living: "lived
 * here and died here in 1929", since nobody dies until a year.
 */
function deeds(said: LifeSaid): string | null {
  const acts = LIFE_ACTS.filter(act => said.acts?.includes(act));
  if (acts.length === 0) return null;
  const here = said.near ? 'near here' : 'here';
  const did = (some: readonly LifeAct[]) => `${listed(some.map(act => VERBS[act]))} ${here}`;
  const { from, until } = said;
  if (acts.length === 1 && (acts[0] === 'born' || acts[0] === 'died')) {
    const year = acts[0] === 'born' ? from ?? until : until ?? from;
    return did(acts) + (year ? ` in ${year}` : '');
  }
  if (until && !from && acts.includes('died')) return `${did(acts.filter(act => act !== 'died'))} and ${did(['died'])} in ${until}`;
  if (from && !until && acts.includes('born')) return `${did(['born'])} in ${from} and ${did(acts.filter(act => act !== 'born'))}`;
  return did(acts) + when(said);
}

/** The words round a person's name; with no act read, that the place belongs to their life and no more. */
export function lifeWords(said: LifeSaid): { before: string; after: string } {
  const did = deeds(said);
  return did === null ? { before: 'A place in the life of ', after: when(said).replace(/^ in /, ', ') } : { before: '', after: ` ${did}` };
}

/** The whole line as plain text, where the name is no link: "Ada Lovelace lived near here". */
export function lifeLine(name: string, said: LifeSaid): string {
  const { before, after } = lifeWords(said);
  return `${before}${name}${after}`;
}

/** The line with no name, under a marker that carries it: "Lived here, 1904–1908", "Here, 1832–1833", or null where nothing is said. */
function unnamedLine(said: LifeSaid): string | null {
  const did = deeds(said) ?? (when(said) && `here${when(said)}`);
  if (!did) return null;
  const words = did.replace(/^was /, '');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Whose life a marker marks, as a list's row carries it (ADR-0280). */
export type MarkedLife = NonNullable<Experience['marked_lives']>[number];

/**
 * The line under a place's name in a list and on a hover card: its subtitle, or
 * on a famous person's marker what they did there and when, which tells apart
 * the six Franz Schubert plaques of Vienna. The marker's name names them, so the
 * line does only where two people are said to have done different things there.
 */
export function subtitleOf(place: Pick<Experience, 'subtitle' | 'marked_lives'>): string | null {
  if (place.subtitle?.trim()) return place.subtitle;
  const lives = (place.marked_lives ?? []).map(({ label, acts, near, from_year: from, until_year: until }) => ({ label, said: { acts, near, from, until } }));
  const lines = new Set(lives.map(({ said }) => unnamedLine(said)));
  if (lines.size <= 1) return [...lines][0] ?? null;
  return lives.filter(({ said }) => unnamedLine(said) !== null).map(({ label, said }) => lifeLine(label, said)).join('; ');
}

/**
 * A list of subjects as a curator's page and the history word it: each person
 * at a marker by what they did there, then the others as `subjectLineParts`
 * groups them. A life's role is on no card, so only the history says it
 * (`withRoles`): a change of it alone would otherwise read there as no change.
 */
export function markedLineParts<T extends { role?: string | null; acts?: readonly LifeAct[]; near?: boolean; fromYear?: number; untilYear?: number }>(
  subjects: readonly T[], withRoles = false,
): SubjectLinePart<T>[] {
  const lives = subjects.filter(subject => subject.acts);
  const others = subjectLineParts(subjects.filter(subject => !subject.acts));
  const said = lives.flatMap((subject, i): SubjectLinePart<T>[] => {
    const { before, after } = lifeWords({ acts: subject.acts, near: subject.near, from: subject.fromYear, until: subject.untilYear });
    const role = withRoles && subject.role ? `, as ${subject.role}` : '';
    return [{ text: (i > 0 ? '; ' : '') + before }, { subject }, { text: after + role }];
  });
  return [...said, ...(said.length > 0 && others.length > 0 ? [{ text: '; ' }] : []), ...others];
}
