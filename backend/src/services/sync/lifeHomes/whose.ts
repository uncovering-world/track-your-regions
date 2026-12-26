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
import { editionsOf, type ArticleStore, type HomeArticle } from './articleStore.js';
import { KNOWN_HOUSE_WIKIS, namedAfter } from './candidates.js';
import { wikisOf, type ArticleLives, type HomePlace } from './choice.js';
import { homeKey, type HomePair } from './homeText.js';
import { askedAbout, ListedNames, titlesNamed } from './named.js';
import { admitsHome, readHomes, type HomeReadOptions } from './reading.js';
import type { NamesByLanguage } from './statements.js';

export interface WhoseOptions {
  store: ArticleStore;
  listed: ReadonlyMap<string, ListedPerson>;
  /** What the listed people are called in the languages asked of, those the articles read are in. */
  namesIn: (languages: readonly string[]) => Promise<NamesByLanguage>;
  jev: Omit<HomeReadOptions, 'onAsked'>;
  onPhase: (message: string) => void;
}

/** What was read of the articles, and what left any unread. */
export interface WhoseHomes {
  /** By item; a place with no article anywhere is absent. */
  read: Map<string, ArticleLives>;
  /** Articles read, whatever they said. */
  articles: number;
  /** Linked items the Wikidata copy does not hold and no list names, which nobody was asked about. */
  unknown: ReadonlySet<string>;
  /** Why anybody was left unread: the latest cause, so the limit that ended the asking and not a call that failed before it. */
  why: UnreadWhy | null;
}

/** The language of an edition's articles, as Wikidata's labels name it. */
export const languageOfWiki = (wiki: string): string => {
  const code = wiki.replace(/wiki$/, '').replaceAll('_', '-');
  return ({ simple: 'en', 'be-x-old': 'be-tarask', 'zh-classical': 'lzh', 'zh-min-nan': 'nan', 'zh-yue': 'yue', no: 'nb' } as Record<string, string>)[code] ?? code;
};

interface Person { wikidata: string; name: string }

/** One text of one place, and everybody it is asked about. */
interface Asked { place: HomePlace; article: ReadArticle; people: Person[] }

class Whose {
  /** The linked items met that neither the Wikidata copy nor a list holds. */
  readonly unknown = new Set<string>();
  private readonly namesOf = new Map<string, ListedNames>();

  constructor(
    private readonly options: WhoseOptions, private readonly articles: ReadonlyMap<string, HomeArticle>, private readonly names: NamesByLanguage,
  ) {}

  private listedIn(wiki: string, text: string) {
    const language = languageOfWiki(wiki);
    let names = this.namesOf.get(language);
    if (!names) {
      names = new ListedNames(this.options.listed.values(), this.names, language);
      this.namesOf.set(language, names);
    }
    return names.in(text);
  }

  /** The people among the titles the texts name, by edition and title: whom a list names, and whom the Wikidata copy says is one. */
  private async linkedIn(texts: ReadonlyArray<{ wiki: string; titles: readonly string[] }>): Promise<Map<string, Map<string, Person>>> {
    const wanted = new Map<string, Set<string>>();
    for (const { wiki, titles } of texts) wanted.set(wiki, new Set([...(wanted.get(wiki) ?? []), ...titles]));
    const byWiki = new Map<string, Map<string, Person>>();
    for (const [wiki, titles] of wanted) {
      const people = new Map<string, Person>();
      for (const [title, { wikidata, name, human }] of await this.options.store.linked(wiki, [...titles])) {
        const listed = this.options.listed.get(wikidata);
        if (listed) people.set(title, { wikidata, name: listed.name });
        else if (human) people.set(title, { wikidata, name });
        else if (human === null) this.unknown.add(wikidata);
      }
      byWiki.set(wiki, people);
    }
    return byWiki;
  }

  /** The places' texts, each with everybody it is asked about: at a place few Wikipedias write about, the listed people alone. */
  async asked(
    places: readonly HomePlace[], textOf: (article: HomeArticle) => string,
    askable: (place: HomePlace, person: Person) => boolean = () => true,
  ): Promise<Asked[]> {
    const texts = places.flatMap((place) => {
      const article = this.articles.get(place.item)!;
      const text = textOf(article);
      if (text === '') return [];
      return [{ place, article, text, wiki: article.wiki, titles: wikisOf(place) >= KNOWN_HOUSE_WIKIS ? titlesNamed(text, article.links) : [] }];
    });
    const linked = await this.linkedIn(texts);
    return texts.map(({ place, article, text, wiki, titles }) => {
      const people = titles.flatMap((title) => {
        const person = linked.get(wiki)?.get(title);
        return person ? [{ ...person, title, onList: this.options.listed.has(person.wikidata) }] : [];
      });
      return {
        place, article: { place: article.title, text },
        people: askedAbout(text, this.listedIn(wiki, text), people, person => askable(place, person)),
      };
    });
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
  const { store, listed, jev, onPhase } = options;
  const editions = editionsOf(places);
  const articles = await store.articles([...editions.keys()]);
  // A place with an article in none of the editions read is absent here: its people's statements alone decide it.
  const without = places.filter(({ item, tomb }) => !tomb && editions.has(item) && !articles.has(item));
  const read = new Map<string, ArticleLives>(without.map(({ item }) => [item, 'no-article']));
  const withArticle = places.filter(({ item, tomb }) => !tomb && articles.has(item));
  // By the articles as they were kept: a place may have gained one in an earlier edition since.
  const languages = [...new Set([...articles.values()].map(({ wiki }) => languageOfWiki(wiki)))].sort();
  const whose = new Whose(options, articles, await options.namesIn(languages));

  onPhase('Reading whom the articles name...');
  const why = await answered(await whose.asked(withArticle, ({ opening }) => opening), {
    ...jev, ...asking('the openings say', onPhase),
  }, read);

  // Nobody: the opening admits no one, or names no one at all.
  const nobody = withArticle.filter(({ item }) => (read.get(item) ?? []).length === 0);
  const furtherWhy = await answered(await whose.asked(nobody, ({ further }) => further, (place, person) =>
    listed.has(person.wikidata) || (wikisOf(place) >= KNOWN_HOUSE_WIKIS && namedAfter(person.name, Object.values(place.titles)))), {
    ...jev, ...asking('the articles say further', onPhase),
  }, read);
  if (jev.isCancelled?.()) throw new Error('Sync cancelled');
  return { read, articles: articles.size, unknown: whose.unknown, why: furtherWhy ?? why };
}
