/** How a run reads its places' articles for the years they were finished (#3477): its pace, its patience and where it says what it does. */

import type { SyncProgress } from '../types.js';
import type { SparqlFn } from '../wikidataQueries.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, waitMessage, WIKIDATA_USER_AGENT } from '../wikidataUtils.js';
import type { ArticleYearsRun } from './reading.js';

/** The step's options for the run `progress` is of, asking Wikidata through the run's own door. */
export function articleYearsRun(sparql: SparqlFn, progress: SyncProgress): ArticleYearsRun {
  const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  return {
    sparql, budget, userAgent: WIKIDATA_USER_AGENT,
    isCancelled: () => progress.cancel,
    pause: () => delay(SPARQL_DELAY_MS),
    onWait: (wait) => { progress.statusMessage = waitMessage('Wikipedia', wait, budget); },
    onStep: (message) => { progress.statusMessage = message; },
  };
}
