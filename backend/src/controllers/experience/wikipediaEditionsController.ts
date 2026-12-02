/**
 * Which edition each article opens in for a reader's languages (#2209):
 * GET /api/experiences/wikipedia-editions.
 *
 * The catalogue links one article per place, part and work, English for a
 * place and, for a work with no English one, the edition its run chose
 * (#2717), and keeps every edition of the item behind it
 * (`wikipedia_editions`, written at the end of every run). A reader names
 * their languages ahead of English, first choice first; each article is
 * answered with the first of them its item has an article in, and an article
 * whose item has none of them is left out, so the link stands as it is. The
 * item is the linked article's own, so a reader's language never moves a link
 * to another item's article (#1963, #1964).
 *
 * Public: a visitor who is not signed in reads in the browser's languages.
 */

import type { z } from 'zod/v4';
import type { WikipediaEditions } from '../../api/responses/experiences.js';
import { pool } from '../../db/index.js';
import { failure } from '../../middleware/errorHandler.js';
import { articleOf } from '../../services/wikipediaCoordinate.js';
import type { wikipediaEditionsQuerySchema } from '../../types/index.js';
import { editionUrl, wikiOfHost, wikiOfLanguage } from '../../services/wikipediaEditionNames.js';

export async function getWikipediaEditions(
  { query: { articles, languages } }: { query: z.output<typeof wikipediaEditionsQuerySchema> },
): Promise<WikipediaEditions> {
  // English closes every reader's list, and an English link is what it falls back to: only languages ahead of it are asked.
  const ahead = languages.slice(0, languages.includes('en') ? languages.indexOf('en') : languages.length);
  // Two spellings of one article (`Altes_Museum`, `Altes%20Museum`) are one title, and each is answered.
  const titled = new Map<string, { wiki: string; title: string; spellings: string[] }>();
  for (const article of articles) {
    const parsed = articleOf(article);
    if (!parsed) continue;
    const wiki = wikiOfHost(parsed.wiki);
    const key = `${wiki}|${parsed.title}`;
    const linked = titled.get(key) ?? { wiki, title: parsed.title, spellings: [] };
    linked.spellings.push(article);
    titled.set(key, linked);
  }
  if (ahead.length === 0 || titled.size === 0) return { editions: [] };

  const wikis = ahead.map(wikiOfLanguage);
  const linked = [...titled.values()];
  let rows: Array<{ linked_wiki: string; linked_title: string; wiki: string; title: string }>;
  try {
    rows = (await pool.query<{ linked_wiki: string; linked_title: string; wiki: string; title: string }>(
      `SELECT e.wiki AS linked_wiki, e.title AS linked_title, c.wiki, c.title
         FROM unnest($1::text[], $2::text[]) AS a(wiki, title)
         JOIN wikipedia_editions e ON e.wiki = a.wiki AND e.title = a.title
         JOIN wikipedia_editions c ON c.item = e.item AND c.wiki = ANY($3::text[])`,
      [linked.map(article => article.wiki), linked.map(article => article.title), wikis],
    )).rows;
  } catch (error) {
    console.error('Error reading Wikipedia editions:', error);
    throw failure('Failed to read Wikipedia editions', 500);
  }

  const editions: WikipediaEditions['editions'] = [];
  for (const { wiki, title, spellings } of linked) {
    const held = new Map(rows.filter(row => row.linked_wiki === wiki && row.linked_title === title).map(row => [row.wiki, row.title]));
    const index = wikis.findIndex(site => held.has(site));
    if (index === -1) continue;
    const url = editionUrl(wikis[index], held.get(wikis[index])!);
    for (const article of spellings) editions.push({ article, url, language: ahead[index] });
  }
  return { editions };
}
