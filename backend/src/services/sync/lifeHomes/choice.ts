/**
 * Which houses become places, and whose they are (ADR-0293 decisions 2 and 3).
 *
 * - **A listed person is enough**, named by their own statement, by the
 *   house's article or by their biography (ADR-0336).
 * - **Anybody else needs a house known of its own**, with an article in
 *   `KNOWN_HOUSE_WIKIS` Wikipedias or more.
 * - **Where a listed person is among them, the house is theirs alone.** Sabarmati
 *   Ashram is Gandhi's, though his family lived there too. One whom their biography
 *   alone brings there joins the others and takes nobody's place.
 * - **A tomb is no such place**, whatever names it.
 * - **A house whose article could not be read stands where the source holds it,**
 *   and so does one held for somebody the Wikidata copy no longer knows, or whose
 *   biography went unread. A new one enters by a person's statement or biography
 *   alone, and waits where it has neither.
 */

import type { LifeAct } from '@tyr/shared/commemorates';
import type { ListedPerson } from '../../famousPeople/people.js';
import type { ReadArticle } from '../../jev/homeQuestion.js';
import { KNOWN_HOUSE_WIKIS, namedAfter } from './candidates.js';
import type { LifeStatement } from './statements.js';

/** What a person's biographies tell of a place: that their life went on there, and what they did. */
export interface BiographyLife {
  person: string;
  acts: readonly LifeAct[];
  /** The passages that say so, with the place as it was described beside them. */
  passages: ReadArticle;
}

/** What the biographies that name a place tell of it. */
export interface ToldOfPlace {
  lives: readonly BiographyLife[];
  /** Whether any of them went unread. */
  unread: boolean;
}

/** A place that may be a home, as the subset and the people's statements know it. */
export interface HomePlace {
  item: string;
  /** The titles of its Wikipedia articles, by edition. */
  titles: Readonly<Record<string, string>>;
  tomb: boolean;
  /** A museum, of any class of one. */
  museum: boolean;
  /** A castle, a fortress, a prison or a camp, where somebody may have been held against their will. */
  confines: boolean;
  statements: readonly LifeStatement[];
  /** Absent where no biography names it. */
  biographies?: ToldOfPlace;
}

/** Somebody whose life the place was part of. */
export interface HomeLife {
  person: string;
  name: string;
  list: ListedPerson['list'] | null;
  statements: readonly LifeStatement[];
  /** The text about the house that says so; null where only their statement or their biography does. */
  article: ReadArticle | null;
  /** What their biography tells of it; absent where it tells nothing. */
  biography?: BiographyLife;
}

/**
 * Whom an article says the place was part of the life of, in the order it was
 * asked. Where that is not known, `no-article` is a place whose article the copy
 * does not hold, and `unread` one Jev did not answer of.
 */
export type ArticleLives = 'no-article' | 'unread' | ReadonlyArray<Pick<HomeLife, 'person' | 'name'> & { article: ReadArticle }>;

/** The houses the source holds, by item, each with the people it is held for. */
export type HeldHomes = ReadonlyMap<string, readonly string[]>;

export interface ChosenHome {
  place: HomePlace;
  lives: HomeLife[];
}

export interface HomeChoice {
  chosen: ChosenHome[];
  /** Held houses that could not be read, or a biography that names them, or whose person the Wikidata copy no longer holds: they stand. */
  standing: HomePlace[];
  /** New houses Jev did not answer of: the next run asks again. */
  waiting: number;
  /** New houses the copy holds no article of: they wait for a build of it that does. */
  noArticle: number;
}

/** As many Wikipedias write about the place. */
export const wikisOf = (place: Pick<HomePlace, 'titles'>): number => Object.keys(place.titles).length;

/** Whether the place is the museum of somebody whose life it was part of: a museum named after them. */
export const isTheirMuseum = ({ place, lives }: ChosenHome): boolean =>
  place.museum && lives.some(({ name }) => namedAfter(name, Object.values(place.titles)));

const LIST_ORDER = ['world', 'local', null];

/**
 * Everyone the place was part of the life of, once each. Where the house's article or a statement names a listed
 * person, the listed ones alone; a biography adds its person and takes nobody off: Ivana Trump worked at Trump
 * Tower, and it stays Donald Trump's.
 */
function livesOf(place: HomePlace, read: Exclude<ArticleLives, string>, listed: ReadonlyMap<string, ListedPerson>): HomeLife[] {
  const said = new Map<string, HomeLife>();
  for (const { person, name, article } of read) said.set(person, { person, name, article, list: null, statements: [] });
  for (const statement of place.statements) {
    const known = said.get(statement.person);
    said.set(statement.person, {
      person: statement.person, name: statement.person, article: null, ...known, list: null,
      statements: [...(known?.statements ?? []), statement],
    });
  }
  for (const biography of place.biographies?.lives ?? []) {
    const { person } = biography;
    said.set(person, { person, name: person, article: null, list: null, statements: [], ...said.get(person), biography });
  }
  const everyone = [...said.values()].map(life => {
    const person = listed.get(life.person);
    return person ? { ...life, name: person.name, list: person.list } : life;
  });
  const famous = everyone.filter(({ list }) => list !== null)
    .sort((a, b) => LIST_ORDER.indexOf(a.list) - LIST_ORDER.indexOf(b.list));
  if (famous.some(({ article, statements }) => article !== null || statements.length > 0)) return famous;
  return [...famous, ...(wikisOf(place) >= KNOWN_HOUSE_WIKIS ? everyone.filter(({ list }) => list === null) : [])];
}

/**
 * The houses that become places, given what each article was read as (`read`, by
 * item; a place with no article in any edition read is absent), whom the source holds each of its
 * houses for, and the linked items the Wikidata copy does not hold (`unknown`).
 */
export function chooseHomes(
  places: readonly HomePlace[], read: ReadonlyMap<string, ArticleLives>,
  listed: ReadonlyMap<string, ListedPerson>, held: HeldHomes, unknown: ReadonlySet<string>,
): HomeChoice {
  const choice: HomeChoice = { chosen: [], standing: [], waiting: 0, noArticle: 0 };
  for (const place of places) {
    if (place.tomb) continue;
    const said = read.get(place.item) ?? [];
    const unread = typeof said === 'string';
    const unheard = place.biographies?.unread ?? false;
    const heldFor = held.get(place.item);
    // Whoever else the article names: a house held for somebody the copy no longer knows is not read whole.
    if (heldFor && (unread || unheard || heldFor.some(person => unknown.has(person)))) {
      choice.standing.push(place);
      continue;
    }
    const lives = livesOf(place, unread ? [] : said, listed);
    if (lives.length > 0) choice.chosen.push({ place, lives });
    else if (said === 'unread' || unheard) choice.waiting += 1;
    else if (said === 'no-article') choice.noArticle += 1;
  }
  return choice;
}
