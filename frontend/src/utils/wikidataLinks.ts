/**
 * Where a Wikidata id and a stored article can take a curator or a reader,
 * built in one place.
 *
 * Every museum, monument and work in the catalogue is known to its source by a
 * Wikidata item id, and the next move on a curator's screen is almost always to
 * open what the source actually says. Two pages answer that: the item itself,
 * and the Wikipedia article the catalogue stores for it, English where the item
 * has one and otherwise in another language it links (#2717, #1964). A stored
 * article is linked as it is stored, and its words name its language where it
 * is not English. An item with no article stored gets no Wikipedia link: no
 * address is built from the item to guess one.
 *
 * Built only from an id that *is* a QID. The other ids in the catalogue are a
 * World Heritage number (`738`) and a curator-created row's own, and a template
 * literal over `external_id` would turn either into an address that is not a
 * page. Lived as two private copies (`fieldMeaning.tsx`, `WorksPreview.tsx`)
 * and one unguarded template literal over a model-supplied id (the import
 * tree's AI enrichment, `ImportTreeDialogs.tsx`) until the id chip needed a
 * fourth (#806).
 */

import { articleEdition } from '@tyr/shared/wikipedia';
import { ownLanguageName } from './readingLanguages';

const QID = /^Q\d+$/;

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

/** A language in its own name where it is not English: `tr` is "Türkçe"; null for English or none. */
function languageWords(language: string | undefined): string | null {
  return language && language !== 'en' ? ownLanguageName(language) : null;
}

/**
 * A Wikipedia link's words: "Wikipedia" for an English article, "Wikipedia
 * (Deutsch)" for one in another language, named in that language (#2717). The
 * reader's edition where one was found, else the stored article's own. Here
 * rather than beside the reader's-edition hook, so a curator's screen that
 * only names a stored article does not load the hook with it.
 */
export function wikipediaWords(edition: { language: string } | null, stored?: string | null): string {
  const language = languageWords(edition?.language ?? articleEdition(stored)?.language);
  return language ? `Wikipedia (${language})` : 'Wikipedia';
}

/**
 * A stored article as a curator weighs it: its title, and the language it is
 * in where that is not English, the way its link's words name it. Ephesus's
 * site article is "Efes (Dünya Mirası) · Türkçe", Riesi's "Riesi (Seengen)".
 * The address itself where it names no article.
 */
export function wikipediaTitleWords(url: string): string {
  const article = articleEdition(url);
  if (!article) return url;
  const language = languageWords(article.language);
  return language ? `${article.title} · ${language}` : article.title;
}

/**
 * A Wikipedia article's title out of its address, as a reader names it:
 * `https://en.wikipedia.org/wiki/Statue_of_Liberty` is "Statue of Liberty". The
 * address itself where it is no article's, or where its title does not decode.
 */
export function wikipediaArticleTitle(url: string): string {
  return articleEdition(url)?.title ?? url;
}
