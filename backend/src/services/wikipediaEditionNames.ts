/**
 * How a Wikipedia edition is named from a reader's language, and where its
 * article answers. A language code a reader or Wikidata's *Wikimedia language
 * code* (`P424`) gives names the site key Wikidata's sitelinks use (`ruwiki`),
 * and that key the host its pages answer on (`ru.wikipedia.org`). Read by a
 * reader's editions (`wikipediaEditionsController.ts`, #2209) and by the lead
 * of a place's article in its country's language (`places/ownLanguage.ts`,
 * #2491). A host and a site are turned into each other, and an article's
 * address read, by `@tyr/shared/wikipedia` (#1964).
 */

import { editionHost, wikiOfHost } from '@tyr/shared/wikipedia';

/**
 * The edition a language names, as Wikidata's sitelinks name it: `ru` →
 * `ruwiki`, `zh-classical` → `zh_classicalwiki`. A language is its edition's
 * host save for Norwegian Bokmål, whose edition is `no`.
 */
export function wikiOfLanguage(language: string): string {
  return language === 'nb' ? 'nowiki' : wikiOfHost(language);
}

/** The address of an edition's article: `ruwiki`, `Старый музей` → `https://ru.wikipedia.org/wiki/Старый_музей`, escaped. */
export function editionUrl(wiki: string, title: string): string {
  return `https://${editionHost(wiki)}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}
