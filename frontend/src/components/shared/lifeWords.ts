/**
 * What a famous person did at the place their marker stands on, and when, in
 * words (ADR-0279, ADR-0280): "was born here in 1883", "lived, worked and died
 * here", or "lived near here" where the inscription speaks of a house near the
 * marker. On a card it is written round the name, so the name can be a link:
 * `before` it and `after` it. Where a place is shown by itself and has a name of
 * its own, the line under the name says whose life it was part of; where its name
 * already says so, the line says who they were and when (`subtitleOf`).
 * In a list by the person a row opens with the house's name, or else its address, and says neither the person's name nor who they were (`wordsUnderPerson`).
 */

import { actWords, isMadeOfLives, LIFE_ACTS, lifePlaceName, SPENT_TIME, subjectLineParts, type LifeAct, type SubjectLinePart } from '@tyr/shared/commemorates';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { Experience } from '../../api/experiences';
import { addressText } from '../../utils/placeAddress';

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

/** The one year of a birth or of a death that is all they did there, null where none is said; null itself for anything else. */
function momentOf(acts: readonly LifeAct[], { from, until }: LifeSaid): { year: number | null } | null {
  if (acts.length !== 1) return null;
  if (acts[0] === 'born') return { year: from ?? until ?? null };
  return acts[0] === 'died' ? { year: until ?? from ?? null } : null;
}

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
  const did = (some: readonly LifeAct[]) => `${actWords(some)} ${here}`;
  const { from, until } = said;
  const moment = momentOf(acts, said);
  if (moment) return did(acts) + (moment.year ? ` in ${moment.year}` : '');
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

/**
 * Who somebody was, as a reader reads Wikidata's words (#3363): with a capital,
 * and the dash of a span of years, "First President of Austria (1870–1950)".
 */
export function whoWords(description: string): string {
  return (description.charAt(0).toUpperCase() + description.slice(1)).replace(/(\d)-(?=\d)/g, '$1–');
}

/** When they were there, after who they were: "here 1812–1813", "here in 1828", "died in 1929". Null where no year is said. */
function whenHere(said: LifeSaid): string | null {
  const line = yearsLine(said);
  if (line === null) return null;
  const words = line.charAt(0).toLowerCase() + line.slice(1);
  if (/^(born|died) /.test(words)) return words;
  return `${said.near ? 'near here' : 'here'} ${/^\d+$/.test(words) ? 'in ' : ''}${words}`;
}

/**
 * When it was, under a name that already says what happened (ADR-0281): "1904–1908",
 * "1828", "From 1945", "Until 1903". Where the year is of one of several acts, the
 * line says which: "Died in 1929". Null where no year is said.
 */
function yearsLine(said: LifeSaid): string | null {
  const { acts = [], from, until } = said;
  const moment = momentOf(acts, said);
  if (moment) return moment.year ? String(moment.year) : null;
  if (from && until) return from === until ? String(from) : `${from}–${until}`;
  if (from) return acts.includes('born') ? `Born in ${from}` : `From ${from}`;
  if (until) return acts.includes('died') ? `Died in ${until}` : `Until ${until}`;
  return null;
}

/** Whose life a marker marks, as a list's row carries it (ADR-0280). */
type MarkedLife = NonNullable<Experience['marked_lives']>[number];

/** The line under a place's name, and whether it says who a person was, which takes two lines where another is cut to one. */
export interface PlaceLine {
  subtitle: string | null;
  saysWho: boolean;
}

/** How many people a line under a place's name tells of by what they did; of more it gives the first names and a count. */
const TOLD_IN_FULL = 2;

/** Whose life a place was part of, in one line: "Isaac Newton: born here", or "Anne, Queen of Great Britain; William III of England and 4 others". */
function peopleOf(lives: readonly MarkedLife[]): string | null {
  if (lives.length <= TOLD_IN_FULL) return lifePlaceName(lives);
  const others = lives.length - TOLD_IN_FULL;
  // A semicolon, since a name may hold a comma of its own.
  return `${lives.slice(0, TOLD_IN_FULL).map(({ label }) => label).join('; ')} and ${others} ${others === 1 ? 'other' : 'others'}`;
}

/**
 * The line under a place's name in a list and on a hover card: its subtitle, or
 * on a famous person's place who they were and when they were there, "Austrian
 * dramatist and poet, here 1812–1813" (#3363). The years tell apart two places
 * where Kurt Gödel lived. Only in Famous people's places: Casa Azul's row among
 * the art museums is of a museum.
 *
 * There a place with a name of its own is called by it (ADR-0331), so the line says
 * whose place it is before anything else: Kensington Palace's says "Anne, Queen of
 * Great Britain; William III of England and 4 others". Where the name is made of
 * lives it says that already, so the line names a person only where two people
 * are there and who they were is not known of each, or of none and their years differ.
 */
export function subtitleOf(place: Pick<Experience, 'kind_id' | 'name' | 'subtitle' | 'marked_lives'>): PlaceLine {
  const marked = place.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID ? place.marked_lives ?? [] : [];
  if (marked.length > 0 && !isMadeOfLives(place.name)) return { subtitle: peopleOf(marked), saysWho: true };
  if (place.subtitle?.trim()) return { subtitle: place.subtitle, saysWho: false };
  const lives = marked.map(({ label, who, acts, near, from_year: from, until_year: until }) =>
    ({ label, who, said: { acts, near, from, until } }));
  return lives.some(({ who }) => who) ? { subtitle: whoAndWhen(lives), saysWho: true } : { subtitle: whenAlone(lives), saysWho: false };
}

/**
 * The line under a place's name on its open card, where a line for each person
 * follows (`MarkedLives`): what the place is, "royal residence in London", so a
 * place with a name of its own has its people named once.
 */
export function cardSubtitleOf(place: Parameters<typeof subtitleOf>[0]): string | null {
  return isMadeOfLives(place.name) ? subtitleOf(place).subtitle : place.subtitle?.trim() || null;
}

/** A place's row under a person: what it opens with, and a second line where there is more to say. */
interface WordsUnderPerson {
  title: string;
  line: string | null;
  /** The row by itself, where nobody sees whom it stands under: "Vladimir Lenin: lived here, 1893–1894, Herrengasse 5". */
  name: string;
}

/**
 * What a place's row says under the person whose list of places it is in
 * (#3462). It opens with the house's own name, or else with its address: either
 * tells one of their places from another. The second line says what they did
 * there and when, "Lived here, 1893–1894", and with no act read "Spent time
 * here", then the address of a named house and the subtitle. A place with
 * neither opens with what they did. The person is named above it and never again.
 */
export function wordsUnderPerson(qid: string, place: Pick<Experience, 'name' | 'subtitle' | 'marked_lives' | 'address' | 'address_typed'>): WordsUnderPerson {
  const life = place.marked_lives?.find(person => person.qid === qid);
  const said = { acts: life?.acts, near: life?.near, from: life?.from_year, until: life?.until_year };
  const did = deeds(said)?.replace(/^was /, '') ?? `${SPENT_TIME} here${when(said)}`;
  const deed = did.charAt(0).toUpperCase() + did.slice(1);
  const name = `${life?.label ?? place.name}: ${did}`;
  const ownName = isMadeOfLives(place.name) ? null : place.name;
  const subtitle = place.subtitle?.trim();
  const address = addressText(place);
  if (ownName !== null) {
    return { title: ownName, line: [deed, addressBeside(ownName, address), subtitle].filter(Boolean).join(' · '), name: `${name}, ${ownName}` };
  }
  if (address === null) return { title: deed, line: subtitle || null, name };
  return { title: address, line: [deed, subtitle].filter(Boolean).join(' · '), name: `${name}, ${address}` };
}

/** The address beside the house's own name, without what the name says already: "Moyka Embankment 12" of "Volkonsky House, Moyka Embankment 12". */
function addressBeside(ownName: string, address: string | null): string | null {
  if (address === null) return null;
  // Between commas, so that a name with number 90 does not say number 9.
  if (`, ${ownName}, `.toLowerCase().includes(`, ${address}, `.toLowerCase())) return null;
  // Lower case may be longer than what it is made of, "İ" for one, so the start is cut off first.
  const start = address.slice(0, ownName.length + 2);
  return start.toLowerCase() === `${ownName}, `.toLowerCase() ? address.slice(start.length) : address;
}

interface ListedLife {
  label: string;
  who?: string;
  said: LifeSaid;
}

/** Who each was and when they were there, in the title's order, by name unless each is described. */
function whoAndWhen(lives: readonly ListedLife[]): string {
  const named = lives.some(({ who }) => !who);
  return lives.flatMap(({ label, who, said }) => {
    const line = [who ? whoWords(who) : null, whenHere(said)].filter(Boolean).join(', ');
    return line ? [named ? `${label}: ${line}` : line] : [];
  }).join('; ');
}

/** When they were there and no more, once where it is the same of all. */
function whenAlone(lives: readonly ListedLife[]): string | null {
  const lines = lives.map(({ label, said }) => ({ label, line: yearsLine(said) }));
  if (new Set(lines.map(({ line }) => line)).size <= 1) return lines[0]?.line ?? null;
  return lines.filter(({ line }) => line !== null)
    .map(({ label, line }) => `${label}: ${line!.charAt(0).toLowerCase()}${line!.slice(1)}`).join('; ');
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
