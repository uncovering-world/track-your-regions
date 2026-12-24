/**
 * Whose house each place is once a namesake is told from the person (ADR-0317).
 *
 * A listed person is asked about wherever their name stands in an article, and
 * the first question gives the name alone, so it admits the musician Prince at
 * the palaces of princes. The question of what each admitted person did there is
 * told who they were, and says too whether the text means them. This is where
 * that answer is weighed, before a house is written:
 *
 * - **A house that loses a namesake goes to whoever else it was read for,** by
 *   the rules of `chooseHomes`, and they are asked the same in their turn. Where
 *   nobody is left it is no home, and a held one leaves by the ordinary sweep.
 * - **Somebody whose own statement names the house is no namesake,** whatever
 *   the article is read as.
 * - **An answer that did not come is neither yes nor no.** Until it does, a held
 *   house stands, and a new one is given to the others it was read for, or waits
 *   where there are none.
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { UnreadWhy } from '../../jev/askPairs.js';
import type { HomeActsReading } from '../../jev/homeActsQuestion.js';
import type { WhoTheyWere } from '../places/whoTheyWere.js';
import { chooseHomes, type ArticleLives, type ChosenHome, type HeldHomes, type HomeChoice, type HomeLife, type HomePlace } from './choice.js';
import { homeKey, keyOfHome } from './homeText.js';
import { readHomeActs, type AdmittedPair, type HomeReadOptions } from './reading.js';

/** What the articles were read as, and whom the houses are held for. */
export interface ReadHomes {
  read: ReadonlyMap<string, ArticleLives>;
  listed: ReadonlyMap<string, ListedPerson>;
  held: HeldHomes;
  unknown: ReadonlySet<string>;
  /** Why any article was left unread. */
  why: UnreadWhy | null;
}

export interface CheckOptions extends HomeReadOptions {
  whoTheyWere: (people: readonly string[]) => Promise<ReadonlyMap<string, WhoTheyWere>>;
}

/** The houses chosen, with what was read of their people on the way. */
export interface CheckedHomes extends HomeChoice {
  /** What each person did at their house, by `homeKey`. */
  acts: ReadonlyMap<string, HomeActsReading>;
  /** Who each person was, by item. */
  who: ReadonlyMap<string, WhoTheyWere>;
  /** How many times a person was refused a house as a namesake. */
  namesakes: number;
  /** People of the chosen houses, there by their own statement, whose article was not read for what they did. */
  actsUnread: number;
  /** Why any answer did not come, of either question: the latest cause, so the limit that ended the asking and not a call that failed before it. */
  why: UnreadWhy | null;
}

/** Whether only the article says the house was theirs, so that it may mean a namesake. */
const byArticleAlone = ({ article, statements }: HomeLife): boolean => article !== null && statements.length === 0;

const readingOf = ({ person, article }: HomeLife, acts: ReadonlyMap<string, HomeActsReading>) =>
  (article ? acts.get(homeKey(person, article)) : undefined);

/** Reads who the people of `chosen` not asked about yet were, and what their articles say of them. */
class Asking {
  readonly acts = new Map<string, HomeActsReading>();
  readonly who = new Map<string, WhoTheyWere>();
  private readonly asked = new Set<string>();

  constructor(private readonly options: CheckOptions, public why: UnreadWhy | null) {}

  async about(chosen: readonly ChosenHome[]): Promise<void> {
    const lives = chosen.flatMap(home => home.lives);
    const strangers = lives.map(({ person }) => person).filter(person => !this.who.has(person));
    for (const [person, who] of await this.options.whoTheyWere(strangers)) this.who.set(person, who);
    const pairs = lives.flatMap(({ person, name, article }): AdmittedPair[] =>
      (article ? [{ person, name, article, who: this.who.get(person)?.description ?? null }] : []))
      .filter(pair => !this.asked.has(keyOfHome(pair)));
    const { byPair, why } = await readHomeActs(pairs, this.options);
    for (const pair of pairs) this.asked.add(keyOfHome(pair));
    for (const [key, reading] of byPair) this.acts.set(key, reading);
    this.why = why ?? this.why;
  }
}

/** Takes the namesakes among the chosen out of `read`, and answers how many there were. */
function dropNamesakes(chosen: readonly ChosenHome[], acts: ReadonlyMap<string, HomeActsReading>, read: Map<string, ArticleLives>): number {
  let dropped = 0;
  for (const { place, lives } of chosen) {
    const namesakes = new Set(lives.filter(life => byArticleAlone(life) && readingOf(life, acts)?.namesake).map(({ person }) => person));
    const said = read.get(place.item);
    if (namesakes.size === 0 || said === undefined || typeof said === 'string') continue;
    read.set(place.item, said.filter(({ person }) => !namesakes.has(person)));
    dropped += namesakes.size;
  }
  return dropped;
}

/**
 * The choice without the people nobody could check: a new house is given to the others, and waits where there are
 * none; a held one stands as it is. Somebody there by their own statement needs no check.
 */
function withoutUnchecked({ chosen, ...choice }: HomeChoice, held: HeldHomes, acts: ReadonlyMap<string, HomeActsReading>): HomeChoice & { actsUnread: number } {
  const unread = (life: HomeLife) => life.article !== null && !readingOf(life, acts);
  const isUnchecked = (life: HomeLife) => byArticleAlone(life) && unread(life);
  const stand = chosen.filter(({ place, lives }) => held.has(place.item) && lives.some(isUnchecked)).map(({ place }) => place);
  const others = chosen.filter(({ place }) => !stand.includes(place))
    .map(({ place, lives }) => ({ place, lives: lives.filter(life => !isUnchecked(life)) }));
  const checked = others.filter(({ lives }) => lives.length > 0);
  return {
    chosen: checked,
    standing: [...choice.standing, ...stand],
    waiting: choice.waiting + others.length - checked.length,
    noArticle: choice.noArticle,
    actsUnread: checked.flatMap(({ lives }) => lives).filter(unread).length,
  };
}

/** The houses that become places, each person of them the one their article means. */
export async function chooseCheckedHomes(places: readonly HomePlace[], homes: ReadHomes, options: CheckOptions): Promise<CheckedHomes> {
  const { listed, held, unknown } = homes;
  const read = new Map(homes.read);
  const asking = new Asking(options, homes.why);
  let choice: HomeChoice;
  let dropped: number;
  let namesakes = 0;
  // Every turn but the last takes somebody out of what was read, so the turns end.
  do {
    choice = chooseHomes(places, read, listed, held, unknown);
    await asking.about(choice.chosen);
    dropped = dropNamesakes(choice.chosen, asking.acts, read);
    namesakes += dropped;
  } while (dropped > 0);
  const { acts, who, why } = asking;
  return { ...withoutUnchecked(choice, held, acts), acts, who, namesakes, why };
}
