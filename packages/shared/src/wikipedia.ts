/**
 * Which Wikipedia edition an article's address is in, read once for every side
 * that reads one (#1964): the label a link is marked with ("Wikipedia
 * (Türkçe)"), the editions a reader's language is answered from
 * (`wikipedia_editions`), the wiki a coordinate or a category is asked of.
 *
 * An edition has three names. Its host is what its pages answer on
 * (`de.wikipedia.org`, `be-tarask.wikipedia.org`); its site is how Wikidata's
 * sitelinks key it (`dewiki`, `be_x_oldwiki`); its language is the one its
 * articles are written in, which is the host save for two: Simple English is
 * English, and Alemannic's `als` is Albanian's tag, which a browser would name
 * as Albanian. Every other old host a browser cannot name (`zh-min-nan`,
 * `roa-tara`) stays its own code, which is the edition's own name for itself.
 *
 * The address is read, never fetched: `http:` reads as well as `https:`, the
 * mobile site (`de.m.wikipedia.org`) is the same edition, and a section or a
 * query after the title names the same article.
 */

/** What an article's address says about its edition and its page. */
export interface ArticleEdition {
  /** The host before `.wikipedia.org`, the mobile `m.` left out: `de`, `be-tarask`, `simple`. */
  host: string;
  /** The language the article is written in: `de`, `be-tarask`, `en` for `simple`, `gsw` for `als`. */
  language: string;
  /** The edition as Wikidata's sitelinks name it: `dewiki`, `be_x_oldwiki`, `simplewiki`. */
  wiki: string;
  /** The page's title as the edition writes it, decoded, with spaces: `Kölner Dom`. */
  title: string;
}

/** An article's address: the edition's host, the mobile site's `m.`, and the page under `/wiki/`; a section or a query after the title is left unread. */
const ARTICLE = /^https?:\/\/([a-z][a-z-]{1,15})\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i;

/** The two hosts whose language is not their own code. */
const HOST_LANGUAGE: ReadonlyMap<string, string> = new Map([['simple', 'en'], ['als', 'gsw']]);

/** The edition a host names, as Wikidata's sitelinks name it: `ru` → `ruwiki`, `zh-min-nan` → `zh_min_nanwiki`, `be-tarask` → `be_x_oldwiki`. */
export function wikiOfHost(host: string): string {
  return host === 'be-tarask' ? 'be_x_oldwiki' : `${host.replace(/-/g, '_')}wiki`;
}

/** The host an edition answers on, before `.wikipedia.org`: `zh_classicalwiki` → `zh-classical`, `be_x_oldwiki` → `be-tarask`; `wikiOfHost` turned round. */
export function editionHost(wiki: string): string {
  const site = wiki.replace(/wiki$/, '');
  return site === 'be_x_old' ? 'be-tarask' : site.replace(/_/g, '-');
}

/**
 * The edition and the title of a Wikipedia article's address, or null for any
 * other address: another site, a page that is not under `/wiki/`, a title that
 * does not decode, or one that is no single page (a pipe would ask the API for
 * two, a slash-led path is none).
 */
export function articleEdition(url: string | null | undefined): ArticleEdition | null {
  const match = url ? ARTICLE.exec(url.trim()) : null;
  if (!match) return null;
  let title: string;
  try {
    title = decodeURIComponent(match[2]).replace(/_/g, ' ').trim();
  } catch {
    return null;
  }
  if (!title || title.includes('|') || title.startsWith('/')) return null;
  const host = match[1].toLowerCase();
  return { host, language: HOST_LANGUAGE.get(host) ?? host, wiki: wikiOfHost(host), title };
}
