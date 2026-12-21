/**
 * The Wikipedia article a work links (#2717), chosen by the run and stored on
 * the work (`treasures.wikipedia_url`), so the arrival table and the works
 * list read one answer and never a blind redirect. The choice is the one a
 * place's is (`articleChoice.ts`): the English article, else the one its
 * readers read most. A work's article is chosen anew on every run, with no
 * held article kept and no stand-in, so only those two steps decide it. A work
 * with no article keeps none, and no link is shown for it.
 */

import { chosenArticles } from '../articleChoice.js';
import type { ProcessedContent } from '../types.js';
import { unique, type QueryRunner } from '../wikidataQueries.js';

/**
 * Sets every work's `wikipediaUrl` to the article it links, `null` where it
 * has none. Asked of the contents of the admitted places once those are
 * settled, so of the works a card will show, the objects the venue-side read
 * brought (#890) included, and of nothing else in the pool.
 */
export async function withArticles(run: QueryRunner, works: readonly ProcessedContent[]): Promise<void> {
  const qids = unique(works.map((work) => work.externalId));
  if (!qids.length) return;
  run.phase(`Reading the Wikipedia articles of ${qids.length} works...`);
  const chosen = await chosenArticles(run, qids);
  for (const work of works) work.wikipediaUrl = chosen.get(work.externalId) ?? null;
}
