/**
 * Which item the article a lead links is about, on an edition the copy of
 * English Wikipedia's structure does not answer for (#2491, #3439): from the
 * local copies (`subset/articleItems.ts`), then from what the edition said
 * before (`workbench.article_items`, ADR-0303), and only then asked of it.
 *
 * What a monument commemorates is a person, an event or a group, and the
 * subset keeps few of those, so about a third of the titles are asked: once,
 * "of no item" kept as an answer too, and renewed after ninety days, on a few
 * editions a run. A read that fails, or one past the run's share of requests,
 * throws, so the places it was asked for stay unread and keep their lines.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { ArticleItemsRow } from '../../../db/schema.generated.js';
import { subsetArticleItems } from '../subset/articleItems.js';
import { editionArticleItems } from '../wikipediaArticles.js';
import type { CategoryOptions } from '../wikipediaCategories.js';

/** An answer older than this is asked for again. */
export const ARTICLE_ITEM_KEPT_DAYS = 90;
/** On how many editions one run asks again about old answers alone. */
export const EDITIONS_RENEWED_PER_RUN = 5;

type Held = Pick<ArticleItemsRow, 'title' | 'item'> & { old: boolean };

async function readHeld(wiki: string, titles: readonly string[]): Promise<Held[]> {
  const { rows } = await pool.query<Held>(
    `SELECT title, item, read_at < now() - make_interval(days => $3) AS old
       FROM workbench.article_items WHERE wiki = $1 AND title = ANY($2::text[])`,
    [wiki, titles, ARTICLE_ITEM_KEPT_DAYS],
  );
  return rows;
}

async function keep(wiki: string, titles: readonly string[], items: ReadonlyMap<string, string>): Promise<void> {
  await pool.query(
    `INSERT INTO workbench.article_items (wiki, title, item, read_at)
     SELECT $1, a.title, a.item, now() FROM unnest($2::text[], $3::text[]) AS a(title, item)
     ON CONFLICT (wiki, title) DO UPDATE SET item = EXCLUDED.item, read_at = EXCLUDED.read_at`,
    [wiki, titles, titles.map((title) => items.get(title) ?? null)],
  );
}

/** A run's door to the items of an edition's articles, by the title asked; a title of no item is absent. */
export function articleItemsOfRun(options: CategoryOptions): (titles: readonly string[], wiki: string) => Promise<Map<string, string>> {
  let renewalsLeft = EDITIONS_RENEWED_PER_RUN;
  return async (titles, wiki) => {
    const local = await subsetArticleItems(titles.map((title) => `${wiki}:${title}`));
    const out = new Map([...local].map(([tag, item]) => [tag.slice(wiki.length + 1), item]));
    const left = [...new Set(titles)].filter((title) => !out.has(title));
    const held = await readHeld(wiki, left);
    for (const { title, item } of held) if (item) out.set(title, item);
    const known = new Set(held.map(({ title }) => title));
    const unread = left.filter((title) => !known.has(title));
    const old = held.filter((row) => row.old).map(({ title }) => title);
    // Old answers go with the unread in one ask; alone they cost one of the run's renewals.
    if (!unread.length && (!old.length || renewalsLeft-- <= 0)) return out;

    const asked = [...unread, ...old];
    const items = await editionArticleItems(wiki, asked, options);
    await keep(wiki, asked, items);
    for (const title of old) out.delete(title);
    for (const [title, item] of items) out.set(title, item);
    return out;
  };
}
