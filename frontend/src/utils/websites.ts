/**
 * Which address of a place's official website a reader opens (#1799).
 *
 * A place shows one website, and Wikidata often states it once a language: the
 * Mauritshuis at `https://www.mauritshuis.nl` in Dutch and at `…/en/` in
 * English. The reads send those addresses as `websites`, and a link opens the
 * first in the reader's languages, the list a Wikipedia link opens in too
 * (`useReadingLanguages`), which ends in English. A website that stands in
 * none of them opens as the catalogue holds it, and so does one with a single
 * address. A curator's screens keep the held address, which is what they judge.
 */

import type { WebsiteAddress } from '../api/client.generated';
import { ownLanguageName } from './readingLanguages';

export interface OpenedWebsite {
  url: string;
  /** The language it opens in, or null where the catalogue does not know one to name. */
  language: string | null;
}

/** A language without its region or script: `pt-br` is `pt`. Wikimedia writes Norwegian as `no` and as `nb`, its written form. */
function plain(language: string): string {
  const primary = language.split('-')[0];
  return primary === 'nb' ? 'no' : primary;
}

/** The address to open of a website shown at `shown`, for the languages of `order`, first choice first. */
export function readerWebsite(shown: string, websites: readonly WebsiteAddress[] | undefined, order: readonly string[]): OpenedWebsite {
  const held = websites?.find(address => address.url === shown);
  if (!websites || !held) return { url: shown, language: null };
  // The shown address first, so a reader whose language it is in stays on it.
  const addresses = [held, ...websites.filter(address => address !== held)];
  for (const language of order) {
    const exact = addresses.find(({ languages }) => languages.includes(language));
    if (exact) return { url: exact.url, language };
    for (const { url, languages } of addresses) {
      const near = languages.find(own => plain(own) === plain(language));
      // Named as the address is: a reader of zh-hant sent to a zh-hans page is told so.
      if (near) return { url, language: near };
    }
  }
  // `mul` is Wikimedia's word for an address that serves many languages.
  return { url: shown, language: held.languages.find(language => language !== 'mul') ?? null };
}

/** The link's words, naming the language in its own name where it is known and not English: "Official website (Nederlands)". */
export function websiteWords(language: string | null): string {
  return language && plain(language) !== 'en' ? `Official website (${ownLanguageName(language)})` : 'Official website';
}
