/**
 * Which houses become places, and whose they are (ADR-0293 decisions 2 and 3).
 *
 * - **A listed person is enough**, named by their own statement or by the
 *   house's article.
 * - **Anybody else needs a house known of its own**, with an article in
 *   `KNOWN_HOUSE_WIKIS` Wikipedias or more.
 * - **Where a listed person is among them, the house is theirs alone.** Sabarmati
 *   Ashram is Gandhi's, though his family lived there too.
 * - **A tomb is no such place**, whatever names it.
 * - **A house whose article could not be read stands where the source holds it.**
 *   A new one enters by a person's statement alone, and waits where it has none.
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { ReadArticle } from '../../jev/homeQuestion.js';
import { KNOWN_HOUSE_WIKIS, namedAfter } from './candidates.js';
import type { LifeStatement } from './statements.js';

/** A place that may be a home, as the subset and the people's statements know it. */
export interface HomePlace {
  item: string;
  /** The titles of its Wikipedia articles, by edition. */
  titles: Readonly<Record<string, string>>;
  tomb: boolean;
  /** A museum, of any class of one. */
  museum: boolean;
  statements: readonly LifeStatement[];
}

/** Somebody whose life the place was part of. */
export interface HomeLife {
  person: string;
  name: string;
  list: ListedPerson['list'] | null;
  statements: readonly LifeStatement[];
  /** The text that says so; null where only their statement does. */
  article: ReadArticle | null;
}

/** Whom an article says the place was part of the life of, in the order it was asked; `unread` where that is not known. */
export type ArticleLives = 'unread' | ReadonlyArray<Pick<HomeLife, 'person' | 'name'> & { article: ReadArticle }>;

export interface ChosenHome {
  place: HomePlace;
  lives: HomeLife[];
}

export interface HomeChoice {
  chosen: ChosenHome[];
  /** Held houses that could not be read: they stand. */
  standing: HomePlace[];
  /** New houses that could not be read: they wait for the next run. */
  waiting: number;
}

/** As many Wikipedias write about the place. */
export const wikisOf = (place: Pick<HomePlace, 'titles'>): number => Object.keys(place.titles).length;

/** Whether the place is the museum of somebody whose life it was part of: a museum named after them. */
export const isTheirMuseum = ({ place, lives }: ChosenHome): boolean =>
  place.museum && lives.some(({ name }) => namedAfter(name, Object.values(place.titles)));

const LIST_ORDER = ['world', 'local', null];

/** Everyone the place was part of the life of, once each: the listed ones alone where there are any. */
function livesOf(place: HomePlace, read: Exclude<ArticleLives, 'unread'>, listed: ReadonlyMap<string, ListedPerson>): HomeLife[] {
  const said = new Map<string, HomeLife>();
  for (const { person, name, article } of read) said.set(person, { person, name, article, list: null, statements: [] });
  for (const statement of place.statements) {
    const known = said.get(statement.person);
    said.set(statement.person, {
      person: statement.person, name: statement.person, article: null, ...known, list: null,
      statements: [...(known?.statements ?? []), statement],
    });
  }
  const everyone = [...said.values()].map(life => {
    const person = listed.get(life.person);
    return person ? { ...life, name: person.name, list: person.list } : life;
  });
  const famous = everyone.filter(({ list }) => list !== null)
    .sort((a, b) => LIST_ORDER.indexOf(a.list) - LIST_ORDER.indexOf(b.list));
  if (famous.length > 0) return famous;
  return wikisOf(place) >= KNOWN_HOUSE_WIKIS ? everyone : [];
}

/**
 * The houses that become places, given what each article was read as (`read`, by
 * item; a place with no article is absent) and the items the source holds.
 */
export function chooseHomes(
  places: readonly HomePlace[], read: ReadonlyMap<string, ArticleLives>,
  listed: ReadonlyMap<string, ListedPerson>, held: ReadonlySet<string>,
): HomeChoice {
  const choice: HomeChoice = { chosen: [], standing: [], waiting: 0 };
  for (const place of places) {
    if (place.tomb) continue;
    const said = read.get(place.item) ?? [];
    if (said === 'unread' && held.has(place.item)) {
      choice.standing.push(place);
      continue;
    }
    const lives = livesOf(place, said === 'unread' ? [] : said, listed);
    if (lives.length > 0) choice.chosen.push({ place, lives });
    else if (said === 'unread') choice.waiting += 1;
  }
  return choice;
}
