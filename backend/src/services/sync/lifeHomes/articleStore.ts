/**
 * The articles a run of Famous people's houses reads, and whom the titles they
 * link are about: out of the copy a dump build keeps of them
 * (`dumps/houseArticles/`, ADR-0300) and the local Wikidata copy. Nothing here
 * asks Wikipedia, and a run without a whole copy does not start (`service.ts`).
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { HouseArticleLinksRow, HouseArticlesRow } from '../../../db/schema.generated.js';
import { HOUSE_EDITIONS } from '../../dumps/houseArticles/editions.js';
import type { HomePlace } from './choice.js';

/** The edition an article is read in, and its title there. */
export interface HomeEdition {
  wiki: string;
  title: string;
}

/** An article as the copy holds it. */
export interface HomeArticle extends HomeEdition {
  item: string;
  /** Its opening, as much of it as is sent; empty where it has none. */
  opening: string;
  /** The first of the whole article. */
  further: string;
  /** The titles it links and its texts name. */
  links: string[];
}

/** What a linked title is about, as the Wikidata copy has it. */
export interface LinkedItem {
  wikidata: string;
  name: string;
  /** Whether it is a person; null where the copy does not hold it, so that nobody can say (ADR-0300 decision 5). */
  human: boolean | null;
}

export interface ArticleStore {
  /** The article of each place the copy has one of. */
  articles(items: readonly string[]): Promise<Map<string, HomeArticle>>;
  /** The item of each title of an edition that leads to one. */
  linked(wiki: string, titles: readonly string[]): Promise<Map<string, LinkedItem>>;
}

/** Which of its articles a place is read by, or null where none of the editions read has one (ADR-0300 decision 2). */
export function articleOf(titles: Readonly<Record<string, string>>): HomeEdition | null {
  const wiki = HOUSE_EDITIONS.find(edition => titles[edition]);
  return wiki === undefined ? null : { wiki, title: titles[wiki] };
}

/** The article each place is read by, of those that have one and are no tomb. */
export function editionsOf(places: readonly HomePlace[]): Map<string, HomeEdition> {
  const editions = new Map<string, HomeEdition>();
  for (const { item, titles, tomb } of places) {
    const edition = tomb ? null : articleOf(titles);
    if (edition) editions.set(item, edition);
  }
  return editions;
}

const HUMAN = 'Q5';

export const databaseArticles: ArticleStore = {
  async articles(items) {
    const { rows } = await pool.query<Omit<HouseArticlesRow, 'revision'>>(
      'SELECT item, wiki, title, opening, further, links FROM house_articles WHERE item = ANY($1::text[])', [items],
    );
    return new Map(rows.map(row => [row.item, row]));
  },
  async linked(wiki, titles) {
    const { rows } = await pool.query<Pick<HouseArticleLinksRow, 'title' | 'item'> & { held: boolean; human: boolean; name: string | null }>(
      `SELECT l.title, l.item, e.id IS NOT NULL AS held,
              EXISTS (SELECT 1 FROM wikidata_claims c WHERE c.subject = l.item AND c.property = 'P31' AND c.value_item = $3 AND c.rank >= 0) AS human,
              (SELECT n.label FROM wikidata_labels n
                WHERE n.id = l.item AND n.language IN ('en', 'mul') AND n.label <> '' ORDER BY n.language LIMIT 1) AS name
         FROM house_article_links l LEFT JOIN wikidata_entities e ON e.id = l.item
        WHERE l.wiki = $1 AND l.title = ANY($2::text[])`,
      [wiki, titles, HUMAN],
    );
    return new Map(rows.map(({ title, item, name, held, human }) =>
      [title, { wikidata: item, name: name ?? title.split('(')[0].trim(), human: held ? human : null }]));
  },
};
