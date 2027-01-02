/**
 * The places of a famous person's life that their biographies tell of
 * (ADR-0336): every building or site the kept articles link
 * (`biographyPlaces.ts`), the passages that name it (`biographyText.ts`), and
 * what Jev reads in them (`reading.ts`). The articles are of the people of the
 * world list alone, two of a person at most, and a place both articles name is
 * asked about once, over the passages of both, the longer article's first.
 *
 * They are joined with the houses once those are read: who lived there is then
 * chosen over all that is said of the place (`choice.ts`).
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { UnreadWhy } from '../../jev/askPairs.js';
import type { BiographyReading } from '../../jev/biographyQuestion.js';
import { usdOfTokens } from '../../jev/jevSpend.js';
import type { LifeBiographiesTally } from '../types.js';
import { chunk } from '../wikidataQueries.js';
import { biographiesOf, describedSites, itemsOfTitles, sitesAmong, titlesOfSites, type Biography } from './biographyPlaces.js';
import { BiographyText, PASSAGES, sharedWords } from './biographyText.js';
import type { BiographyLife, ChosenHome, HeldHomes, HomeLife, HomePlace, ToldOfPlace } from './choice.js';
import { keyOfHome } from './homeText.js';
import { homePlaces } from './places.js';
import type { HeldFromBiography } from './pool.js';
import { readBiographies, type BiographyPair, type HomeReadOptions } from './reading.js';

/** An article may hold some megabytes of text, so the texts of a few people at a time are in memory. */
const PEOPLE_A_READ = 20;

/**
 * A word that this share of the places' titles in an edition have names no one of them. Over the titles of
 * some 3,000 known buildings an edition it takes in castle, palace, cathedral and museum in each of the ten (2026-12-27).
 */
export const SHARED_AT = 0.01;

/** The titles by which a person's articles link a place, by edition, the longer article's first. */
type TitlesOfPlace = Map<string, Set<string>>;

/** What the articles link: the places, each person's titles of them, and whose articles were read. */
export interface LinkedPlaces {
  places: HomePlace[];
  byPerson: ReadonlyMap<string, ReadonlyMap<string, TitlesOfPlace>>;
  people: ReadonlySet<string>;
}

/** Does something with each article of the people, in turn. */
async function eachBiography(people: Iterable<string>, read: (biography: Biography, text: BiographyText) => void): Promise<void> {
  for (const batch of chunk([...people], PEOPLE_A_READ)) {
    for (const biography of await biographiesOf(batch)) read(biography, new BiographyText(biography.wikitext));
  }
}

/** The buildings and sites the people's articles link, but for tombs. */
export async function linkedPlaces(people: readonly string[]): Promise<LinkedPlaces> {
  const articles: { person: string; wiki: string; titles: Set<string> }[] = [];
  await eachBiography(people, ({ person, wiki }, text) => { articles.push({ person, wiki, titles: text.titles() }); });
  const items = new Map<string, Map<string, string>>();
  for (const wiki of new Set(articles.map(article => article.wiki))) {
    items.set(wiki, await itemsOfTitles(wiki, new Set(articles.filter(article => article.wiki === wiki).flatMap(({ titles }) => [...titles]))));
  }
  const sites = await sitesAmong([...items.values()].flatMap(byTitle => [...byTitle.values()]));
  const places = (await homePlaces(sites, new Map())).filter(({ tomb }) => !tomb);
  const kept = new Set(places.map(({ item }) => item));
  const byPerson = new Map<string, Map<string, TitlesOfPlace>>();
  for (const { person, wiki, titles } of articles) {
    const theirs = byPerson.get(person) ?? new Map<string, TitlesOfPlace>();
    byPerson.set(person, theirs);
    for (const title of titles) {
      const item = items.get(wiki)!.get(title);
      if (item === undefined || !kept.has(item)) continue;
      const named = theirs.get(item) ?? new Map<string, Set<string>>();
      theirs.set(item, named.set(wiki, (named.get(wiki) ?? new Set()).add(title)));
    }
  }
  return { places, byPerson, people: new Set(byPerson.keys()) };
}

/** What Jev is asked: of each person and each place their articles link, the passages that name it. */
export async function biographyPairs({ places, byPerson }: LinkedPlaces, listed: ReadonlyMap<string, Pick<ListedPerson, 'name'>>): Promise<BiographyPair[]> {
  const items = places.map(({ item }) => item);
  const shared = new Map([...await titlesOfSites(items)].map(([wiki, titles]) => [wiki, sharedWords(titles, SHARED_AT)]));
  const linkedAs = new Map<string, string>();
  for (const theirs of byPerson.values()) {
    for (const [item, named] of theirs) linkedAs.set(item, linkedAs.get(item) ?? [...named.values()][0].values().next().value!);
  }
  const described = await describedSites(items, item => linkedAs.get(item)!);
  const passages = new Map<string, Map<string, string[]>>();
  await eachBiography(byPerson.keys(), ({ person, wiki }, text) => {
    const theirs = passages.get(person) ?? new Map<string, string[]>();
    passages.set(person, theirs);
    for (const [item, named] of byPerson.get(person) ?? []) {
      const titles = named.get(wiki);
      if (titles) theirs.set(item, [...(theirs.get(item) ?? []), ...text.passages(titles, shared.get(wiki)!)].slice(0, PASSAGES));
    }
  });
  return [...passages].flatMap(([person, theirs]) => [...theirs].filter(([, read]) => read.length > 0).map(([item, read]) =>
    ({ person, name: listed.get(person)!.name, item, article: { place: described.get(item)!, text: read.join('\n\n') } })));
}

/** What the answers tell of each place asked about. */
export function toldOf(pairs: readonly BiographyPair[], byPair: ReadonlyMap<string, BiographyReading>): Map<string, ToldOfPlace> {
  const told = new Map<string, { lives: BiographyLife[]; unread: boolean }>();
  for (const pair of pairs) {
    const reading = byPair.get(keyOfHome(pair));
    const place = told.get(pair.item) ?? { lives: [], unread: false };
    told.set(pair.item, place);
    if (!reading) place.unread = true;
    else if (reading.life) place.lives.push({ person: pair.person, acts: reading.acts, passages: pair.article });
  }
  return told;
}

export interface BiographyOptions extends HomeReadOptions {
  listed: ReadonlyMap<string, ListedPerson>;
  held: HeldHomes;
  heldFrom: ReadonlyMap<string, HeldFromBiography>;
  /** Whether the copy of the articles is in place. */
  readable: boolean;
  onPhase: (message: string) => void;
}

/** The places with what the biographies tell of each, and how the reading went; no tally where there is no copy to read. */
export interface ToldPlaces {
  places: HomePlace[];
  tally: LifeBiographiesTally | null;
  why: UnreadWhy | null;
}

/**
 * The places read so far with what the biographies tell of each, and the places
 * they alone tell of. A place held for somebody whose biography is not there to
 * be read stands, as one Jev did not answer of does.
 */
export async function toldByBiographies(places: readonly HomePlace[], { listed, held, heldFrom, readable, onPhase, ...jev }: BiographyOptions): Promise<ToldPlaces> {
  const world = [...listed.values()].filter(({ list }) => list === 'world').map(({ wikidata }) => wikidata);
  onPhase(readable ? 'Reading which places the biographies of famous people name...'
    : 'The biographies of famous people are not read: their copy is not built under Public Dumps. The places held by them stay...');
  const linked = await linkedPlaces(readable ? world : []);
  const pairs = await biographyPairs(linked, listed);
  const before = jev.spend?.inputTokens ?? 0;
  const { byPair, why } = await readBiographies(pairs, {
    ...jev, onAsked: (asked, of) => onPhase(`Reading what the biographies tell of each place: ${asked} of ${of}`),
  });
  if (jev.isCancelled?.()) throw new Error('Sync cancelled');

  const told = toldOf(pairs, byPair);
  const onWorld = new Set(world);
  for (const [item, { people }] of heldFrom) {
    if (held.has(item) && people.some(person => onWorld.has(person) && !linked.people.has(person))) {
      told.set(item, { lives: told.get(item)?.lives ?? [], unread: true });
    }
  }
  // A place no biography is read as a life at, or left unread, is of no use beside those read already.
  const counts = (item: string) => held.has(item) || told.get(item)?.unread || (told.get(item)?.lives.length ?? 0) > 0;
  const known = new Set(places.map(({ item }) => item));
  const sites = linked.places.filter(({ item }) => !known.has(item) && counts(item));
  for (const { item } of sites) known.add(item);
  const others = await homePlaces([...heldFrom.keys()].filter(item => held.has(item) && !known.has(item)), new Map());
  return {
    places: [...places, ...sites, ...others].map(place => ({ ...place, ...(told.has(place.item) ? { biographies: told.get(place.item) } : {}) })),
    tally: !readable ? null : {
      pairs: pairs.length,
      taken: [...told.values()].reduce((sum, { lives }) => sum + lives.length, 0),
      unread: pairs.filter(pair => !byPair.has(keyOfHome(pair))).length,
      usd: usdOfTokens((jev.spend?.inputTokens ?? 0) - before),
    },
    why,
  };
}

/** Whether nothing but their biography says that the place was part of their life. */
const byBiographyAlone = ({ article, statements, biography }: HomeLife): boolean => biography !== undefined && article === null && statements.length === 0;

/**
 * The place a person is told of at instead of `item`, over the places that name them: one that gives way to none
 * further on, and not back to `item`. Places said to be in each other in a circle have none, so all of them stay.
 */
function insteadOf(item: string, person: string, givingWay: ReadonlyMap<string, readonly string[]>, at: ReadonlyMap<string, readonly string[]>): string | undefined {
  const onwardFrom = (from: string): Set<string> => {
    const onward = new Set<string>();
    const turns = [from];
    for (const turn of turns) {
      const next = (givingWay.get(turn) ?? []).filter(other => !onward.has(other) && at.get(other)?.includes(person));
      for (const other of next) onward.add(other);
      turns.push(...next);
    }
    return onward;
  };
  return [...onwardFrom(item)].find((other) => {
    const onward = onwardFrom(other);
    return !onward.has(item) && [...onward].every(further => onwardFrom(further).has(other));
  });
}

/**
 * The houses without a person at one that gives way to another they are told of
 * too: Michelangelo is at the Sistine Chapel, and not at its ceiling beside it.
 * `givingWay` is what each gives way to (`givingWayAmong`), and `at` whom each place will name
 * once the run has written, a curator's own list and a house left standing included. One whom an
 * article about the house or a statement names stays at both.
 * `gaveWay` is the place each house left with nobody gave way to.
 */
export function withoutParts<H extends ChosenHome>(
  homes: readonly H[], givingWay: ReadonlyMap<string, readonly string[]>, at: ReadonlyMap<string, readonly string[]>,
): { items: H[]; gaveWay: Map<string, string> } {
  const gaveWay = new Map<string, string>();
  const items = homes.flatMap((home) => {
    const { item } = home.place;
    const insteadFor = (life: HomeLife) => (byBiographyAlone(life) ? insteadOf(item, life.person, givingWay, at) : undefined);
    const lives = home.lives.filter(life => insteadFor(life) === undefined);
    if (lives.length > 0) return [{ ...home, lives }];
    gaveWay.set(item, insteadFor(home.lives[0])!);
    return [];
  });
  return { items, gaveWay };
}
