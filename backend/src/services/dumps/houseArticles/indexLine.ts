/**
 * One line of a wiki's search index (Wikimedia's CirrusSearch dumps, ADR-0300)
 * as the build of the houses' articles reads it. The index writes two lines a
 * page: which page it is (`{"index":{"_id":…}}`), and the page as JSON. A
 * redirect with a line of its own is no article, and neither is a page of
 * another namespace, which a wiki may count as content.
 */

import type { DumpShape } from '../shapeCheck.js';

/** An article of the index, with everything the build asks of it. */
export interface IndexedArticle {
  /** Its Wikidata item. */
  item: string;
  title: string;
  /** The titles that redirect to it. */
  redirects: string[];
  revision: number;
  /** Its opening and its whole text without tables and captions, as plain text; empty where the index gives none. */
  opening: string;
  text: string;
  /** The titles it links, as a reader reads them. */
  links: string[];
}

type Page = Record<string, unknown>;

const isPageId = (line: string): boolean => line.startsWith('{"index":');
const isItem = (value: unknown): value is string => typeof value === 'string' && /^Q[1-9]\d*$/.test(value);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The page a line holds, or null for a line that holds none. */
function pageOf(line: string): Page | null {
  if (line === '' || isPageId(line)) return null;
  return JSON.parse(line) as Page;
}

const isArticle = (page: Page): boolean => page.namespace === 0 && page.redirect_target === undefined;

/** The titles of the redirects from the articles' own namespace. */
function redirectsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return (value as Page[]).flatMap(({ namespace, title }) => (namespace === 0 && typeof title === 'string' ? [title] : []));
}

/** The article a line of the index holds, or null where it holds none or one of no Wikidata item. */
export function articleOfLine(line: string): IndexedArticle | null {
  const page = pageOf(line);
  if (page === null || !isArticle(page) || !isItem(page.wikibase_item) || typeof page.title !== 'string') return null;
  const links = Array.isArray(page.outgoing_link) ? page.outgoing_link.filter(link => typeof link === 'string') : [];
  return {
    item: page.wikibase_item, title: page.title, redirects: redirectsOf(page.redirect), revision: Number(page.version),
    opening: textOf(page.opening_text), text: textOf(page.text), links: links.map(link => link.replaceAll('_', ' ')),
  };
}

/** A rule on the pages that are articles; a line that is no JSON holds nothing. */
const ofArticles = (holds: (page: Page) => boolean) => (line: string): boolean | null => {
  let page: Page | null;
  try {
    page = pageOf(line);
  } catch {
    return false;
  }
  return page === null || page.redirect_target !== undefined ? null : holds(page);
};

/**
 * What the build leans on, checked on the file's first pages before anything
 * is kept (`shapeChecked`). An index that renamed a field would otherwise read as one
 * whose articles have no text. Fewer lines than other dumps' samples: a page of
 * English Wikipedia is some 50 KB, held back until judged.
 */
export const INDEX_SHAPE: DumpShape = {
  sample: 1000,
  tolerance: 0.02,
  rules: [
    {
      missing: "a page's title, namespace or revision is not where the build reads it",
      holds: ofArticles(({ title, namespace, version }) => typeof title === 'string' && typeof namespace === 'number' && Number.isInteger(version)),
    },
    {
      missing: "a page's text, links or redirects are not where the build reads them",
      holds: ofArticles(({ text, outgoing_link: links, redirect }) => typeof text === 'string' && Array.isArray(links) && Array.isArray(redirect)),
    },
  ],
};
