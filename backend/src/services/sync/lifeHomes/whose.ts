/**
 * Whose home each place's article says it was (ADR-0293 decision 3): the opening
 * first, and the first of the whole article where the opening admits nobody.
 * Read further, an article names many who only passed through it (a director who
 * filmed in the palace), so there it admits a listed person, or somebody the
 * place itself is named after, and nobody else is asked about.
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { ReadArticle } from '../../jev/homeQuestion.js';
import type { UnreadWhy } from '../../jev/askPairs.js';
import type { ArticleReader } from './articles.js';
import { articleOf, type HomeArticle, type HomeEdition, type LinkedPerson } from './articleStore.js';
import { KNOWN_HOUSE_WIKIS, namedAfter } from './candidates.js';
import { wikisOf, type ArticleLives, type HomePlace } from './choice.js';
import { homeKey, type HomePair } from './homeText.js';
import { askedAbout, ListedNames, titlesNamed } from './named.js';
import { admitsHome, readHomes, type HomeReadOptions } from './reading.js';
import type { NamesByLanguage } from './statements.js';

export interface WhoseOptions {
  reader: ArticleReader;
  listed: ReadonlyMap<string, ListedPerson>;
  /** What the listed people are called in each edition's language. */
  names: NamesByLanguage;
  jev: Omit<HomeReadOptions, 'onAsked'>;
  onPhase: (message: string) => void;
}

/** What was read of the articles, and what left any unread. */
export interface WhoseHomes {
  /** By item; a place with no article is absent. */
  read: Map<string, ArticleLives>;
  /** Articles read, whatever they said. */
  articles: number;
  why: UnreadWhy | null;
}

/** The language of an edition's articles, as Wikidata's labels name it. */
export const languageOfWiki = (wiki: string): string => {
  const code = wiki.replace(/wiki$/, '').replaceAll('_', '-');
  return ({ simple: 'en', 'be-x-old': 'be-tarask', 'zh-classical': 'lzh', 'zh-min-nan': 'nan', 'zh-yue': 'yue', no: 'nb' } as Record<string, string>)[code] ?? code;
};

/** The article each place is read by, of those that have one and are no tomb. */
export function editionsOf(places: readonly HomePlace[]): Map<string, HomeEdition> {
  const editions = new Map<string, HomeEdition>();
  for (const { item, titles, tomb } of places) {
    const edition = tomb ? null : articleOf(titles);
    if (edition) editions.set(item, edition);
  }
  return editions;
}

/** One text of one place, and everybody it is asked about. */
interface Asked { place: HomePlace; article: ReadArticle; people: Array<{ wikidata: string; name: string }> }

class Whose {
  private readonly namesOf = new Map<string, ListedNames>();
  private readonly people = new Map<string, Map<string, LinkedPerson>>();

  constructor(private readonly options: WhoseOptions, private readonly articles: Map<string, HomeArticle>) {}

  private listedIn(wiki: string, text: string) {
    const language = languageOfWiki(wiki);
    let names = this.namesOf.get(language);
    if (!names) {
      names = new ListedNames(this.options.listed.values(), this.options.names, language);
      this.namesOf.set(language, names);
    }
    return names.in(text);
  }

  /** Whom each linked title the texts name is about. */
  private async lookUp(texts: ReadonlyArray<{ article: HomeArticle; text: string }>): Promise<void> {
    const wanted = new Map<string, Set<string>>();
    for (const { article, text } of texts) {
      const known = this.people.get(article.wiki);
      const titles = titlesNamed(text, article.links ?? []).filter(title => !known?.has(title));
      wanted.set(article.wiki, new Set([...(wanted.get(article.wiki) ?? []), ...titles]));
    }
    for (const [wiki, found] of await this.options.reader.people(wanted)) {
      this.people.set(wiki, new Map([...(this.people.get(wiki) ?? []), ...found]));
    }
  }

  /**
   * The places' texts with everybody each is asked about; a place whose links
   * or linked people could not be read is `unread` instead.
   */
  async asked(
    places: readonly HomePlace[], textOf: (article: HomeArticle) => string,
    askable: (place: HomePlace, person: { wikidata: string; name: string }) => boolean = () => true,
  ): Promise<{ asked: Asked[]; unread: string[] }> {
    const known = places.filter(place => wikisOf(place) >= KNOWN_HOUSE_WIKIS && textOf(this.articles.get(place.item)!) !== '');
    await this.options.reader.links(known.map(({ item }) => item), this.articles);
    await this.lookUp(known.map(({ item }) => this.articles.get(item)!).map(article => ({ article, text: textOf(article) })));
    const linking = new Set(known.map(({ item }) => item));
    const asked: Asked[] = [];
    const unread: string[] = [];
    for (const place of places) {
      const article = this.articles.get(place.item)!;
      const text = textOf(article);
      if (text === '') continue;
      const titles = linking.has(place.item) ? titlesNamed(text, article.links ?? []) : [];
      const linked = titles.map(title => ({ title, person: this.people.get(article.wiki)?.get(title) }));
      if (linking.has(place.item) && (article.links === null || linked.some(({ person }) => person === undefined))) {
        unread.push(place.item);
        continue;
      }
      const people = askedAbout(text, this.listedIn(article.wiki, text), linked.flatMap(({ title, person }) => (person ? [{ ...person, title }] : [])))
        .filter(person => askable(place, person));
      asked.push({ place, article: { place: article.title, text }, people });
    }
    return { asked, unread };
  }
}

/** What Jev reads of each text; a place with a person left unread is unread. */
async function answered(
  asked: readonly Asked[], jev: HomeReadOptions, into: Map<string, ArticleLives>,
): Promise<UnreadWhy | null> {
  const pairs: HomePair[] = asked.flatMap(({ article, people }) =>
    people.map(({ wikidata, name }) => ({ person: wikidata, name, article })));
  const { byPair, why } = await readHomes(pairs, jev);
  for (const { place, article, people } of asked) {
    const read = people.map(person => ({ person, reading: byPair.get(homeKey(person.wikidata, article)) }));
    into.set(place.item, read.some(({ reading }) => reading === undefined) ? 'unread'
      : read.filter(({ reading }) => admitsHome(reading)).map(({ person }) => ({ person: person.wikidata, name: person.name, article })));
  }
  return why;
}

/** What a run shows while it asks: how many answers it has, from how many articles, and about what they cost, from the first call on. */
function asking(what: string, onPhase: (message: string) => void): Pick<HomeReadOptions, 'onCalls' | 'onAsked'> {
  let planned = '';
  return {
    onCalls: ({ calls, aboutUsd }) => {
      planned = `, from ${calls} article${calls === 1 ? '' : 's'} for about $${aboutUsd.toFixed(2)}`;
      onPhase(`Reading what ${what} of each person${planned}`);
    },
    onAsked: (asked, of) => onPhase(`Reading what ${what} of each person: ${asked} of ${of} answers${planned}`),
  };
}

/** Whose home every place's article says it was. */
export async function whoseHomes(places: readonly HomePlace[], options: WhoseOptions): Promise<WhoseHomes> {
  const { reader, listed, jev, onPhase } = options;
  const editions = editionsOf(places);
  const articles = await reader.articles(editions);
  const read = new Map<string, ArticleLives>();
  for (const item of editions.keys()) if (!articles.has(item)) read.set(item, 'unread');
  const withArticle = places.filter(({ item, tomb }) => !tomb && articles.has(item));
  const whose = new Whose(options, articles);

  const openings = await whose.asked(withArticle, ({ opening }) => opening);
  for (const item of openings.unread) read.set(item, 'unread');
  const why = await answered(openings.asked, {
    ...jev, ...asking('the openings say', onPhase),
  }, read);

  // Nobody: the opening admits no one, or names no one at all.
  const nobody = withArticle.filter(({ item }) => (read.get(item) ?? []).length === 0);
  await reader.further(nobody.map(({ item }) => item), articles);
  const further = nobody.filter(({ item }) => articles.get(item)?.further !== null && articles.get(item)?.revision !== null);
  for (const { item } of nobody) if (articles.get(item)?.further === null && articles.get(item)?.revision !== null) read.set(item, 'unread');
  const texts = await whose.asked(further, article => article.further ?? '', (place, person) =>
    listed.has(person.wikidata) || (wikisOf(place) >= KNOWN_HOUSE_WIKIS && namedAfter(person.name, Object.values(place.titles))));
  for (const item of texts.unread) read.set(item, 'unread');
  const furtherWhy = await answered(texts.asked, {
    ...jev, ...asking('the articles say further', onPhase),
  }, read);
  if (jev.isCancelled?.()) throw new Error('Sync cancelled');
  return { read, articles: articles.size, why: why ?? furtherWhy };
}
