/**
 * What a run of Famous people's houses keeps of the Wikipedia articles it read
 * (`workbench.life_home_articles`) and of whom the titles they link are about
 * (`workbench.life_home_links`, `db/init/15-life-markers.sql`). No dump held
 * here carries an article's text, so it is read live, and what is kept lets the
 * next run read only what was edited since (ADR-0293 decision 4).
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { LifeHomeArticlesRow, LifeHomeLinksRow } from '../../../db/schema.generated.js';

/** The edition an article is read in, and its title there. */
export interface HomeEdition {
  wiki: string;
  title: string;
}

/** An article as it is kept. */
export interface HomeArticle extends HomeEdition {
  item: string;
  /** Null where the edition holds no such page. */
  revision: number | null;
  /** Its opening, as much of it as is sent. */
  opening: string;
  /** The first of the whole article; null where it was never read. */
  further: string | null;
  /** The titles it links; null where they were never asked. */
  links: string[] | null;
  /** When it was last asked whether it was edited. */
  checkedAt: Date;
}

/** The person a linked title is about, or null for a title that is no person. */
export type LinkedPerson = { wikidata: string; name: string } | null;

export interface ArticleStore {
  articles(items: readonly string[]): Promise<Map<string, HomeArticle>>;
  /** Keep an article whole, over what was kept of the place. */
  keep(article: Omit<HomeArticle, 'checkedAt'>): Promise<void>;
  /** The article was not edited since. */
  unchanged(items: readonly string[]): Promise<void>;
  /** Whom each of an edition's titles is about, of those already looked up. */
  links(wiki: string, titles: readonly string[]): Promise<Map<string, LinkedPerson>>;
  keepLinks(wiki: string, links: ReadonlyMap<string, LinkedPerson>): Promise<void>;
}

/**
 * The editions an article is read in, in order (ADR-0293 decision 3 was measured
 * on these); a place in none of them is read in the first it has.
 */
const EDITIONS = ['enwiki', 'ruwiki', 'eswiki', 'frwiki', 'dewiki', 'ptwiki', 'plwiki', 'trwiki'];

/** Which of its articles a place is read by, or null where it has none. */
export function articleOf(titles: Readonly<Record<string, string>>): HomeEdition | null {
  const wiki = EDITIONS.find(edition => titles[edition]) ?? Object.keys(titles).sort()[0];
  return wiki === undefined ? null : { wiki, title: titles[wiki] };
}

export const databaseArticles: ArticleStore = {
  async articles(items) {
    const { rows } = await pool.query<LifeHomeArticlesRow>(
      `SELECT item, wiki, title, revision, opening, further, links, read_at, checked_at
         FROM life_home_articles WHERE item = ANY($1::text[])`,
      [items],
    );
    return new Map(rows.map(({ item, wiki, title, revision, opening, further, links, checked_at }) => [item, {
      item, wiki, title, revision: revision === null ? null : Number(revision), opening, further, links, checkedAt: checked_at,
    }]));
  },
  async keep({ item, wiki, title, revision, opening, further, links }) {
    await pool.query(
      `INSERT INTO workbench.life_home_articles (item, wiki, title, revision, opening, further, links)
       VALUES ($1, $2, $3, $4, $5, $6, $7::text[])
       ON CONFLICT (item) DO UPDATE
          SET wiki = EXCLUDED.wiki, title = EXCLUDED.title, revision = EXCLUDED.revision, opening = EXCLUDED.opening,
              further = EXCLUDED.further, links = EXCLUDED.links, read_at = now(), checked_at = now()`,
      [item, wiki, title, revision, opening, further, links],
    );
  },
  async unchanged(items) {
    await pool.query('UPDATE workbench.life_home_articles SET checked_at = now() WHERE item = ANY($1::text[])', [items]);
  },
  async links(wiki, titles) {
    const { rows } = await pool.query<Pick<LifeHomeLinksRow, 'title' | 'person' | 'name'>>(
      'SELECT title, person, name FROM life_home_links WHERE wiki = $1 AND title = ANY($2::text[])', [wiki, titles],
    );
    return new Map(rows.map(({ title, person, name }) => [title, person !== null && name !== null ? { wikidata: person, name } : null]));
  },
  async keepLinks(wiki, links) {
    const known = [...links];
    await pool.query(
      `INSERT INTO workbench.life_home_links (wiki, title, person, name)
       SELECT $1, l.title, l.person, l.name FROM unnest($2::text[], $3::text[], $4::text[]) AS l(title, person, name)
       ON CONFLICT (wiki, title) DO UPDATE SET person = EXCLUDED.person, name = EXCLUDED.name, resolved_at = now()`,
      [wiki, known.map(([title]) => title), known.map(([, person]) => person?.wikidata ?? null), known.map(([, person]) => person?.name ?? null)],
    );
  },
};
