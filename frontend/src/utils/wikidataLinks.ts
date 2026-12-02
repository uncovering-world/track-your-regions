/**
 * Where a Wikidata id can take a curator, built in one place.
 *
 * Every museum, monument and work in the catalogue is known to its source by a
 * Wikidata item id, and the next move on a curator's screen is almost always to
 * open what the source actually says. Two pages answer that: the item itself,
 * and the Wikipedia article Wikidata links it to — which the catalogue stores
 * in English for a place, and for a work in the language its run chose
 * (`treasures.wikipedia_url`, #2717). Wikidata's own redirect answers for any
 * language without anything being stored:
 * `Special:GoToLinkedPage/<lang>wiki/<QID>` is a 302 to the article when the
 * sitelink exists, and Wikidata's own "no page found for that combination"
 * form when it does not — a page that says so, not a 404.
 *
 * Built only from an id that *is* a QID. The other ids in the catalogue are a
 * World Heritage number (`738`) and a curator-created row's own, and a template
 * literal over `external_id` would turn either into an address that is not a
 * page. Lived as two private copies (`fieldMeaning.tsx`, `WorksPreview.tsx`)
 * and one unguarded template literal over a model-supplied id (the import
 * tree's AI enrichment, `ImportTreeDialogs.tsx`) until the id chip needed a
 * fourth (#806).
 */

import { ownLanguageName } from './readingLanguages';

const QID = /^Q\d+$/;

/** A wiki's language code as it appears in a site id: `en`, `zh-min-nan`, `be-tarask`. */
// eslint-disable-next-line security/detect-unsafe-regex -- every repeated group opens on a literal `-` that the class before it cannot match, so no input matches two ways and the match is linear
const LANGUAGE_CODE = /^[a-z]+(-[a-z]+)*$/;

/**
 * The item's own page, or nothing for an id that is not a Wikidata item.
 *
 * `unknown` rather than `string`, because one caller reads the id out of a
 * proposed value a run filed as JSON (`fieldMeaning.tsx`), and the check that
 * it is a string belongs with the check that it is a QID.
 */
export function wikidataItemUrl(id: unknown): string | null {
  return typeof id === 'string' && QID.test(id) ? `https://www.wikidata.org/wiki/${id}` : null;
}

/**
 * The Wikipedia article for an item in a language, resolved by Wikidata at the
 * time of the click rather than stored: blind, since an item with no article in
 * that language lands on Wikidata's "no page found" form.
 *
 * Read by a point's card alone, for a point whose place stores no article. A
 * work never links it: its run stores the article it has, in its own language
 * (#2717), and a work with none shows no link.
 */
export function wikipediaArticleUrl(id: unknown, lang = 'en'): string | null {
  if (typeof id !== 'string' || !QID.test(id) || !LANGUAGE_CODE.test(lang)) return null;
  return `https://www.wikidata.org/wiki/Special:GoToLinkedPage/${lang}wiki/${id}`;
}

/** A Wikipedia article's address: the edition's host and the page. */
const WIKIPEDIA_ARTICLE = /^https:\/\/([a-z][a-z-]{1,15})\.(?:m\.)?wikipedia\.org\/wiki\/[^?#]+$/;

/**
 * The language a Wikipedia article is written in, read off its edition's host:
 * `https://de.wikipedia.org/wiki/…` is `de`. Null for any other address. Two
 * hosts are not their language's tag: Simple English, and Alemannic's `als`,
 * which a browser would name as Albanian. Every other old host a browser
 * cannot name (`zh-min-nan`, `roa-tara`) is shown by its code
 * (`ownLanguageName`), which is the edition's own name for itself.
 */
export function articleLanguage(url: string | null | undefined): string | null {
  const host = url ? WIKIPEDIA_ARTICLE.exec(url)?.[1] : undefined;
  if (host === 'simple') return 'en';
  if (host === 'als') return 'gsw';
  return host ?? null;
}

/**
 * A Wikipedia link's words: "Wikipedia" for an English article, "Wikipedia
 * (Deutsch)" for one in another language, named in that language (#2717). The
 * reader's edition where one was found, else the stored article's own. Here
 * rather than beside the reader's-edition hook, so a curator's screen that
 * only names a stored article does not load the hook with it.
 */
export function wikipediaWords(edition: { language: string } | null, stored?: string | null): string {
  const language = edition?.language ?? articleLanguage(stored);
  return language && language !== 'en' ? `Wikipedia (${ownLanguageName(language)})` : 'Wikipedia';
}

/**
 * A Wikipedia article's title out of its address, as a reader names it:
 * `https://en.wikipedia.org/wiki/Statue_of_Liberty` is "Statue of Liberty". The
 * address itself where it names no article.
 */
export function wikipediaArticleTitle(url: string): string {
  try {
    const { pathname } = new URL(url);
    if (!pathname.startsWith('/wiki/') || pathname.length === '/wiki/'.length) return url;
    return decodeURIComponent(pathname.slice('/wiki/'.length)).replaceAll('_', ' ');
  } catch {
    return url;
  }
}
