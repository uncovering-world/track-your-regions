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
 * - **Nor is it the house of whoever has only a post there (ADR-0327).** The article of a museum
 *   names its director, and that of a governor's mansion the governor. Of somebody
 *   on no list who only worked there and is not said to have died, or who holds an
 *   office now, it tells nothing a traveller comes for, unless the house bears
 *   their name.
 * - **A house nobody of a list is at has to draw a traveller by one of its people (ADR-0328):** somebody
 *   known for what they did, for whom one would come. Kelmscott Manor is William Morris's; Woburn Abbey is not
 *   visited for the present duke. One such person keeps the house for everybody it was read for. Beside a listed
 *   person whom their biography alone brings there, each of the others has to draw one by themselves.
 * - **Somebody whose own statement names the house is no namesake,** whatever
 *   the article is read as. One whose biography tells of it stays by the biography
 *   alone (ADR-0336): the house's article may mean another, and their own does not.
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
import { wordsOf } from './words.js';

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
  /** How many times somebody on no list was refused a house, as there for a post alone. */
  posts: number;
  /** Houses left out, as no list names anybody there and none of them draws a traveller. */
  undrawn: number;
  /** People of the chosen houses, there by their own statement or biography, whose article was not read for what they did. */
  actsUnread: number;
  /** Why any answer did not come, of either question: the latest cause, so the limit that ended the asking and not a call that failed before it. */
  why: UnreadWhy | null;
}

/** Whether the article says the house was theirs and no statement does, so that it may mean a namesake. */
const byArticleAlone = ({ article, statements }: HomeLife): boolean => article !== null && statements.length === 0;

/** Whether nothing but an article that may mean a namesake speaks for them. */
const needsCheck = (life: HomeLife): boolean => byArticleAlone(life) && life.biography === undefined;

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
    const pairs = lives.flatMap(({ person, name, article, list }): AdmittedPair[] =>
      (article ? [{ person, name, article, onList: list !== null, who: this.who.get(person)?.description ?? null }] : []))
      .filter(pair => !this.asked.has(keyOfHome(pair)));
    const { byPair, why } = await readHomeActs(pairs, this.options);
    for (const pair of pairs) this.asked.add(keyOfHome(pair));
    for (const [key, reading] of byPair) this.acts.set(key, reading);
    this.why = why ?? this.why;
  }
}

/** Words of Wikidata's that say a person's life is over: "(1865–1931)", "died 1900", "16th century"; of the 20th many are alive. */
const DIED = [/\d{3,4} ?[-–—] ?(?:ca?\. ?)?\d{2}/u, /\bdied\b/iu, /\bd\. ?\d/u, /\b1?\d(?:st|nd|rd|th)[- ]century/iu];
/** Words that say an office is held now: "Governor of Texas since 2015", and not "painter active since 1960". */
const OFFICE = /\b(?:king|queen|emperor|emir|sultan|pope|president|governor|leader|minister|chancellor|mayor|ambassador|director|head)\b/iu;
const SINCE = /\bsince \d{4}\b/iu;

/** Whether one of the place's titles has a word that begins with a word of the name, or with its last two as one: "Ann" is not in Hannover, and Jacques Le Ber is in LeBer-LeMoyne House. */
function bearsNameOf(name: string, titles: readonly string[]): boolean {
  const inTitles = wordsOf(titles.join(' '));
  const words = wordsOf(name);
  return [...words, words.slice(-2).join('')].some(word => [...word].length > 2 && inTitles.some(one => one.startsWith(word)));
}

/** Whether the person is there for a post they hold or held, and nobody's life is told by the house. */
export function byTheirPost(
  { name, list }: Pick<HomeLife, 'name' | 'list'>, { acts, likely }: Pick<HomeActsReading, 'acts' | 'likely'>, description: string | null, titles: readonly string[],
): boolean {
  if (list !== null || bearsNameOf(name, titles)) return false;
  const words = description ?? '';
  return (OFFICE.test(words) && SINCE.test(words)) || (!likely && acts.length === 1 && acts[0] === 'worked' && !DIED.some(said => said.test(words)));
}

/** Takes the namesakes among the chosen out of `read`, and those there by their post, and answers how many there were of each. */
function dropStrangers(chosen: readonly ChosenHome[], { acts, who }: Asking, read: Map<string, ArticleLives>): { namesakes: number; posts: number } {
  const dropped = { namesakes: 0, posts: 0 };
  for (const { place, lives } of chosen) {
    const said = read.get(place.item);
    if (said === undefined || typeof said === 'string') continue;
    const titles = Object.values(place.titles);
    const out = new Set<string>();
    for (const life of lives.filter(byArticleAlone)) {
      const reading = readingOf(life, acts);
      if (!reading) continue;
      if (reading.namesake) dropped.namesakes += 1;
      else if (byTheirPost(life, reading, who.get(life.person)?.description ?? null, titles)) dropped.posts += 1;
      else continue;
      out.add(life.person);
    }
    if (out.size > 0) read.set(place.item, said.filter(({ person }) => !out.has(person)));
  }
  return dropped;
}

/**
 * The choice without the houses no traveller would come to for anybody of them (ADR-0328). A listed person is
 * asked nothing of this, and somebody there by their own statement alone has no article to be asked by. Where
 * an answer that could keep the house did not come, a held one stands and a new one waits. Beside a listed person
 * only those who draw one stay (`chooseHomes` leaves others there only where a biography brought the listed one).
 */
function withoutUndrawn({ chosen, ...choice }: HomeChoice, held: HeldHomes, acts: ReadonlyMap<string, HomeActsReading>): HomeChoice & { undrawn: number } {
  const left: HomeChoice = { ...choice, chosen: [], standing: [...choice.standing] };
  let undrawn = 0;
  for (const home of chosen) {
    const draws = home.lives.map(life => life.list !== null || life.article === null || (readingOf(life, acts)?.draws ?? undefined));
    const isListed = home.lives.some(({ list }) => list !== null);
    if (isListed && draws.includes(undefined) && held.has(home.place.item)) left.standing.push(home.place);
    else if (isListed) left.chosen.push({ ...home, lives: home.lives.filter((_, n) => draws[n] === true) });
    else if (draws.includes(true)) left.chosen.push(home);
    else if (!draws.includes(undefined)) undrawn += 1;
    else if (held.has(home.place.item)) left.standing.push(home.place);
    else left.waiting += 1;
  }
  return { ...left, undrawn };
}

/**
 * The choice without the people nobody could check: a new house is given to the others, and waits where there are
 * none; a held one stands as it is. Somebody there by their own statement or biography needs no check, and a house
 * held for one their biography tells of stands all the same until the article is read for what they did.
 */
function withoutUnchecked({ chosen, ...choice }: HomeChoice, held: HeldHomes, acts: ReadonlyMap<string, HomeActsReading>): HomeChoice & { actsUnread: number } {
  const unread = (life: HomeLife) => life.article !== null && !readingOf(life, acts);
  const isUnchecked = (life: HomeLife) => needsCheck(life) && unread(life);
  const stand = chosen.filter(({ place, lives }) => held.has(place.item) && lives.some(life => byArticleAlone(life) && unread(life))).map(({ place }) => place);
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
  let dropped: { namesakes: number; posts: number };
  let [namesakes, posts] = [0, 0];
  // Every turn but the last takes somebody out of what was read, so the turns end.
  do {
    choice = chooseHomes(places, read, listed, held, unknown);
    await asking.about(choice.chosen);
    dropped = dropStrangers(choice.chosen, asking, read);
    namesakes += dropped.namesakes;
    posts += dropped.posts;
  } while (dropped.namesakes + dropped.posts > 0);
  const { acts, who, why } = asking;
  const { undrawn, ...drawing } = withoutUndrawn(choice, held, acts);
  return { ...withoutUnchecked(drawing, held, acts), acts, who, namesakes, posts, undrawn, why };
}
