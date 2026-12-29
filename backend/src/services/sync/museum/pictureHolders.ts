/**
 * What Commons files a picture under, read to tell whose sheet of a print it
 * shows (`workCopies.ts`, rule 3): Dürer's *St. Jerome in His Study* is pictured
 * by the file filed in `Engravings by Albrecht Dürer in the Cleveland Museum of
 * Art`. One request for fifty files, and a run asks only about the shared
 * pictures of the prints several museums hold, six of them in December 2026.
 */

import { WIKIDATA_USER_AGENT } from '../wikidataUtils.js';
import { batchTitles, commonsFileName } from '../imageCredit.js';
import { mayAskLive } from '../../liveRequests.js';
import type { WaitBudget } from '../sourceRetry.js';
import { askedTitles, askWikipediaOnce, nextContinuation, pagesOf } from '../wikipediaCategories.js';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** The categories of each picture's file, by its address; a picture whose file could not be read is absent. */
export type FileCategories = (urls: readonly string[]) => Promise<ReadonlyMap<string, readonly string[]>>;

export function commonsFileCategories(budget: WaitBudget, isCancelled: () => boolean): FileCategories {
  return async (urls) => {
    const found = new Map<string, string[]>();
    const byName = new Map(urls.flatMap((url) => { const name = commonsFileName(url); return name ? [[name, url] as const] : []; }));
    for (const batch of batchTitles([...byName.keys()])) {
      if (!mayAskLive()) break;
      try {
        for (const [name, categories] of await readBatch(batch, budget, isCancelled)) found.set(byName.get(name)!, categories);
      } catch (error) {
        if (isCancelled()) throw error;
        console.warn('[Commons] Whose sheet a print\'s picture shows could not be read:', error instanceof Error ? error.message : String(error));
      }
    }
    return found;
  };
}

async function readBatch(names: string[], budget: WaitBudget, isCancelled: () => boolean): Promise<Map<string, string[]>> {
  const what = `the categories of ${names.length} files`;
  const titles = names.map((name) => `File:${name}`);
  const found = new Map<string, string[]>();
  let next: Record<string, string> | undefined = {};
  let asks = 0;
  while (next) {
    asks += 1;
    const answer = await askWikipediaOnce({
      action: 'query', prop: 'categories', clshow: '!hidden', cllimit: 'max', format: 'json', formatversion: '2',
      titles: titles.join('|'), ...next,
    }, { userAgent: WIKIDATA_USER_AGENT, endpoint: COMMONS_API, isCancelled }, budget, what);
    const asked = askedTitles(titles, answer);
    for (const page of pagesOf(answer)) {
      if (page.missing) continue;
      const categories = (page.categories ?? []).flatMap((category) => (category.title ? [category.title.replace(/^Category:/, '')] : []));
      for (const title of asked.get(page.title ?? '') ?? []) {
        const name = title.slice('File:'.length);
        found.set(name, [...(found.get(name) ?? []), ...categories]);
      }
    }
    next = nextContinuation(answer, asks, what);
  }
  return found;
}
