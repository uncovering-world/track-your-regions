/**
 * The articles of a run of Famous people's houses, read from Wikipedia and kept
 * (`articleStore.ts`, ADR-0293 decision 4).
 *
 * - **An article is read once and then only after an edit.** What was read
 *   today is taken as it is; of the rest the run asks for the revision, fifty at
 *   a time, and reads again only those that moved.
 * - **What was never read comes first**, so a run cut off goes on from there
 *   the next time.
 * - **An edition that refuses, or answers nobody, costs its own articles and no
 *   more.** They are unread this run: a held house stands by them. A run whose
 *   patience is spent (`WaitBudget`), or that failed `FAILURES_IN_A_ROW` times
 *   running, asks nothing further and goes on with what it holds.
 */

import { pool } from '../../../db/index.js';
import { RobotsRefusal } from '../../robots/robotsSignals.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import type { ArticleStore, HomeArticle, HomeEdition, LinkedPerson } from './articleStore.js';
import { peopleAmong } from './statements.js';
import {
  ITEMS_AN_ASK, LINKED_ARTICLES_AN_ASK, OPENINGS_AN_ASK, REVISIONS_AN_ASK, readFurther, readItems, readLinks, readOpenings, readRevisions, type WikipediaDoor,
} from './wikipedia.js';

/** An article asked about within this long is taken as it was read. */
const FRESH_MS = 20 * 60 * 60 * 1000;
const FAILURES_IN_A_ROW = 5;
const KEPT_AN_ASK = 5000;
/** Titles looked up before what was found of them is kept. */
const TITLES_LOOKED_UP = 1000;

/** What reading the articles needs. */
export interface ArticleReading {
  store: ArticleStore;
  door: WikipediaDoor;
  /** Wikidata, live: which of the linked articles are of people. */
  wikidata: QueryRunner;
  onPhase: (message: string) => void;
}

/** Wikipedia as one run asks it: what it could not read is counted, and never thrown past the run's own cancel. */
export class ArticleReader {
  private failuresInARow = 0;
  private readonly refused = new Set<string>();
  /** Whether anything was left unread for a failure or a refusal. */
  failed = false;

  constructor(private readonly with_: ArticleReading) {}

  private get stopped(): boolean {
    return this.failuresInARow >= FAILURES_IN_A_ROW || this.with_.door.budget.remainingMs === 0;
  }

  /** One ask of an edition, or null where it was not answered or not sent. */
  private async asked<T>(wiki: string, ask: () => Promise<T>): Promise<T | null> {
    if (this.with_.door.isCancelled?.()) throw new Error('Sync cancelled');
    if (this.stopped || this.refused.has(wiki)) {
      this.failed = true;
      return null;
    }
    try {
      const answer = await ask();
      this.failuresInARow = 0;
      return answer;
    } catch (error) {
      if (this.with_.door.isCancelled?.()) throw new Error('Sync cancelled');
      this.failed = true;
      if (error instanceof RobotsRefusal) this.refused.add(wiki);
      else this.failuresInARow += 1;
      console.warn('[Famous People\'s Houses Sync] %s was not read:', wiki, error);
      return null;
    }
  }

  /** The article of each place, as it stands today; a place whose article could not be read is absent. */
  async articles(editions: ReadonlyMap<string, HomeEdition>): Promise<Map<string, HomeArticle>> {
    const kept = await this.kept(editions);
    const old = [...kept.values()].filter(({ checkedAt }) => Date.now() - checkedAt.getTime() > FRESH_MS);
    const news = [...editions].filter(([item]) => !kept.has(item)).map(([item, edition]) => ({ item, ...edition }));
    await this.read(news, kept, 'Reading the openings of the articles');
    await this.read(await this.edited(old), kept, 'Reading the articles edited since');
    return kept;
  }

  /** What is kept of the places, of those still read in the same article. */
  private async kept(editions: ReadonlyMap<string, HomeEdition>): Promise<Map<string, HomeArticle>> {
    const kept = new Map<string, HomeArticle>();
    for (const batch of chunk([...editions.keys()], KEPT_AN_ASK)) {
      for (const [item, article] of await this.with_.store.articles(batch)) {
        const edition = editions.get(item);
        if (edition?.wiki === article.wiki && edition.title === article.title) kept.set(item, article);
      }
    }
    return kept;
  }

  /** Those of the articles whose edition is at another revision now. */
  private async edited(articles: readonly HomeArticle[]): Promise<HomeArticle[]> {
    const moved: HomeArticle[] = [];
    let done = 0;
    for (const [wiki, batch] of batchesByWiki(articles, REVISIONS_AN_ASK)) {
      this.with_.onPhase(`Asking which articles were edited: ${done} of ${articles.length}`);
      const now = await this.asked(wiki, () => readRevisions(this.with_.door, wiki, batch.map(({ title }) => title)));
      done += batch.length;
      if (now === null) continue;
      const same = batch.filter(({ title, revision }) => now.has(title) && now.get(title) === revision);
      await this.with_.store.unchanged(same.map(({ item }) => item));
      moved.push(...batch.filter(({ title, revision }) => now.has(title) && now.get(title) !== revision));
    }
    return moved;
  }

  private async read(places: ReadonlyArray<HomeEdition & { item: string }>, into: Map<string, HomeArticle>, saying: string): Promise<void> {
    let done = 0;
    for (const [wiki, batch] of batchesByWiki(places, OPENINGS_AN_ASK)) {
      this.with_.onPhase(`${saying}: ${done} of ${places.length}`);
      const read = await this.asked(wiki, () => readOpenings(this.with_.door, wiki, batch.map(({ title }) => title)));
      done += batch.length;
      for (const { item, title } of read === null ? [] : batch) {
        const opening = read?.get(title);
        if (opening) await this.keep({ item, wiki, title, ...opening, further: null, links: null }, into);
      }
    }
  }

  private async keep(article: Omit<HomeArticle, 'checkedAt'>, into: Map<string, HomeArticle>): Promise<void> {
    await this.with_.store.keep(article);
    into.set(article.item, { ...article, checkedAt: new Date() });
  }

  /** The titles the articles link, asked where they are not kept and written into `articles`. */
  async links(items: readonly string[], articles: Map<string, HomeArticle>): Promise<void> {
    const unasked = items.map(item => articles.get(item)).filter(article => article !== undefined)
      .filter(({ links, opening }) => links === null && opening !== '');
    let done = 0;
    for (const [wiki, batch] of batchesByWiki(unasked, LINKED_ARTICLES_AN_ASK)) {
      this.with_.onPhase(`Reading whom the articles link: ${done} of ${unasked.length}`);
      const read = await this.asked(wiki, () => readLinks(this.with_.door, wiki, batch.map(({ title }) => title)));
      done += batch.length;
      if (read === null) continue;
      for (const article of batch) {
        const links = read.get(article.title);
        if (links) await this.keep({ ...article, links }, articles);
      }
    }
  }

  /** The first of each whole article, one an ask, written into `articles`. */
  async further(items: readonly string[], articles: Map<string, HomeArticle>): Promise<void> {
    const unread = items.map(item => articles.get(item)).filter(article => article !== undefined)
      .filter(({ further, revision }) => further === null && revision !== null);
    for (const [i, article] of unread.entries()) {
      this.with_.onPhase(`Reading further into the articles whose opening named nobody's home: ${i} of ${unread.length}`);
      const further = await this.asked(article.wiki, () => readFurther(this.with_.door, article.wiki, article.title));
      if (further !== null) await this.keep({ ...article, further }, articles);
    }
  }

  /** Whom each title of each edition is about; a title that could not be looked up is absent. */
  async people(titlesByWiki: ReadonlyMap<string, ReadonlySet<string>>): Promise<Map<string, Map<string, LinkedPerson>>> {
    const known = new Map<string, Map<string, LinkedPerson>>();
    for (const [wiki, titles] of titlesByWiki) {
      const links = new Map<string, LinkedPerson>();
      known.set(wiki, links);
      for (const batch of chunk([...titles], KEPT_AN_ASK)) {
        for (const [title, person] of await this.with_.store.links(wiki, batch)) links.set(title, person);
      }
      const left = [...titles].filter(title => !links.has(title));
      for (const [title, person] of await this.lookUp(wiki, left)) links.set(title, person);
    }
    return known;
  }

  private async lookUp(wiki: string, titles: readonly string[]): Promise<Map<string, LinkedPerson>> {
    const found = new Map<string, LinkedPerson>();
    for (const batch of chunk([...titles], TITLES_LOOKED_UP)) {
      const items = wiki === 'enwiki' ? await this.itemsInEnglish(batch) : await this.itemsOf(wiki, batch);
      const people = await peopleAmong(this.with_.wikidata, [...new Set([...items.values()].filter(item => item !== null))]);
      const links = new Map([...items].map(([title, item]): [string, LinkedPerson] => [title, item !== null && people.has(item)
        ? { wikidata: item, name: people.get(item) ?? title.split('(')[0].trim() } : null]));
      await this.with_.store.keepLinks(wiki, links);
      for (const [title, person] of links) found.set(title, person);
    }
    return found;
  }

  /**
   * The items of English titles, from the dumps held here first. Those keep no
   * redirect to a person ("Hayyim Nahman Bialik" leads to *Hayim Nahman Bialik*),
   * so a title they know nothing of is asked live.
   */
  private async itemsInEnglish(titles: readonly string[]): Promise<Map<string, string | null>> {
    const held = await itemsOfEnglish(titles);
    return new Map([...held, ...await this.itemsOf('enwiki', titles.filter(title => !held.has(title)))]);
  }

  /** The item of each title, null where it is about none; one that could not be asked is absent. */
  private async itemsOf(wiki: string, titles: readonly string[]): Promise<Map<string, string | null>> {
    const items = new Map<string, string | null>();
    for (const batch of chunk([...titles], ITEMS_AN_ASK)) {
      this.with_.onPhase(`Reading which items the linked articles in ${wiki} are of...`);
      const read = await this.asked(wiki, () => readItems(this.with_.door, wiki, batch));
      for (const [title, item] of read ?? []) items.set(title, item);
    }
    return items;
  }
}

/** The articles of each edition together, in batches of `size`. */
function batchesByWiki<T extends HomeEdition>(articles: readonly T[], size: number): Array<[string, T[]]> {
  const byWiki = new Map<string, T[]>();
  for (const article of articles) byWiki.set(article.wiki, [...(byWiki.get(article.wiki) ?? []), article]);
  return [...byWiki].flatMap(([wiki, of]) => chunk(of, size).map((batch): [string, T[]] => [wiki, batch]));
}

/** The item of each English title the dumps held here know a page of, redirects followed (ADR-0101): null where the page has none. */
async function itemsOfEnglish(titles: readonly string[]): Promise<Map<string, string | null>> {
  const { rows } = await pool.query<{ title: string; item: string | null }>(
    `SELECT asked.title, i.item
       FROM unnest($1::text[]) AS asked(title)
       LEFT JOIN wikipedia_redirects r ON r.site = 'enwiki' AND r.title = asked.title
       JOIN enwiki_pages p ON p.namespace = 0 AND p.title = replace(coalesce(r.target, asked.title), ' ', '_')
       LEFT JOIN enwiki_page_items i ON i.page = p.id`,
    [titles],
  );
  return new Map(rows.map(({ title, item }) => [title, item]));
}
