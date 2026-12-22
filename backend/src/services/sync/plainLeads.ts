/**
 * The leads of many Wikipedia articles as plain text (`prop=extracts`), each
 * with the revision it was read from, for what a language model is asked about
 * an article: Jev's reading of a visit (`visit/visitReading.ts`, #1770) and
 * the check of a Commemorates line (`places/lineCheck.ts`, #3365). Every ask
 * is flagged as a model's input, which a host's `ai-input=no` refuses.
 */

import { z } from 'zod/v4';
import { pagesAnswerSchema, type PageOf } from '../actionApiAnswer.js';
import { mayAskLive } from '../liveRequests.js';
import { RobotsRefusal } from '../robots/robotsSignals.js';
import { WaitBudget } from './sourceRetry.js';
import { askedTitles, askWikipediaOnce, LOG_PREFIX, pagesOf, type CategoryOptions } from './wikipediaCategories.js';

/** How much of a lead a model is sent: the measurements' cut (#1768, #3365), enough for what a place is, what is left of it and whom it is for. */
export const LEAD_CHARS = 1500;

/** Titles per ask: the most extracts Wikipedia gives in one answer (`exlimit`). */
export const LEADS_AT_ONCE = 20;

/** The answer, each page with its lead in plain words and its latest revision. */
export const plainLeadAnswerSchema = pagesAnswerSchema({
  extract: z.string().optional(),
  revisions: z.array(z.object({ revid: z.number().optional() })).optional(),
});
type PlainLeadAnswer = z.output<typeof plainLeadAnswerSchema>;

/** The lead a page of the answer holds, cut to `LEAD_CHARS`, or null where the page is missing or holds none. */
export function leadOfPage(page: PageOf<PlainLeadAnswer> | undefined): string | null {
  const lead = page && !page.missing ? page.extract?.trim() : '';
  return lead ? lead.slice(0, LEAD_CHARS) : null;
}

/** An article's lead in plain words, and the revision it was read from. */
export interface PlainLead {
  text: string;
  /** Null where the answer names none. */
  revid: number | null;
}

/**
 * The leads read, by the title asked: null for a title with no article, or an
 * article with no lead. A title not read this time is absent and named in
 * `failed`, or in `refused` where the host refuses the ask, which asking again
 * does not change.
 */
export class PlainLeads extends Map<string, PlainLead | null> {
  readonly failed = new Set<string>();
  readonly refused = new Set<string>();
}

/**
 * The leads of the articles titled `titles` on the edition `options` names
 * (English Wikipedia unless `endpoint` says another), `LEADS_AT_ONCE` titles
 * per ask, one ask at a time with `options.pause` between, each retried as
 * Wikipedia asks (a 429's `Retry-After`) within `budget`. A run that has spent
 * its share of requests stops here (`liveRequests.ts`), every title it did not
 * reach among the failed. A Cancel rethrows.
 */
export async function fetchPlainLeads(
  titles: readonly string[], options: CategoryOptions, budget: WaitBudget = options.budget ?? new WaitBudget(0),
): Promise<PlainLeads> {
  const out = new PlainLeads();
  const asked = [...new Set(titles)];
  for (let i = 0; i < asked.length; i += LEADS_AT_ONCE) {
    if (!mayAskLive()) {
      for (const left of asked.slice(i)) out.failed.add(left);
      break;
    }
    if (i > 0) await options.pause?.();
    await askBatch(asked.slice(i, i + LEADS_AT_ONCE), options, budget, out);
  }
  return out;
}

/** One ask for a batch of titles, filed on `out`. */
async function askBatch(batch: string[], options: CategoryOptions, budget: WaitBudget, out: PlainLeads): Promise<void> {
  try {
    const answer = await askWikipediaOnce({
      action: 'query', prop: 'extracts|revisions', exintro: '1', explaintext: '1', exlimit: 'max', rvprop: 'ids', redirects: '1',
      titles: batch.join('|'), format: 'json', formatversion: '2',
    }, { ...options, modelInput: true }, budget, `the leads of ${batch.length} articles`, plainLeadAnswerSchema);
    // An answer with no pages, or one Wikipedia cut short, did not answer
    // every title: none is filed, so none is read as having no lead.
    if (answer.query && !(answer.continue && Object.keys(answer.continue).length > 0)) fileLeads(batch, answer, out);
    for (const title of batch) if (!out.has(title)) out.failed.add(title);
  } catch (error) {
    if (options.isCancelled?.()) throw error;
    const unread = error instanceof RobotsRefusal ? out.refused : out.failed;
    for (const title of batch) unread.add(title);
    console.error('%s %s', LOG_PREFIX, error instanceof Error ? error.message : String(error));
  }
}

/** A batch's answer filed by the titles asked, for the titles it holds a page for; one it holds none for stays out. */
function fileLeads(batch: string[], answer: PlainLeadAnswer, out: PlainLeads): void {
  const asked = askedTitles(batch, answer);
  for (const page of pagesOf(answer)) {
    if (!page.title) continue;
    const text = leadOfPage(page);
    const lead = text === null ? null : { text, revid: page.revisions?.[0]?.revid ?? null };
    for (const title of asked.get(page.title) ?? []) out.set(title, lead);
  }
}
