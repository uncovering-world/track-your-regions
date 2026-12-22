/**
 * The one reader of the Wikimedia Action API's answers, whichever wiki gave
 * them, and what those answers have in common: the shape PHP gives an empty
 * map, a page's wikitext, and the name a wiki goes by in a message.
 *
 * The API refuses inside an HTTP 200, with an `error` and nothing of what was
 * asked. Read as an answer that is an empty one: a file with no credit, a
 * place with no photograph near it, a museum with no categories. So the
 * refusal is looked for before the answer is held to its client's schema.
 */

import { z } from 'zod/v4';
import { fitAnswer, OutsideAnswerError, readJsonAnswer, type AnswerLimits } from './outsideAnswer.js';
import { exponentialBackoff, RetrySignal } from './sync/sourceRetry.js';

/**
 * A map of the Action API's, which PHP writes as `[]` when it holds nothing: a
 * file with no `extmetadata` under the keys asked for, an item with no
 * statement. An empty list is therefore an empty map here, and any other list
 * is not one.
 */
export const wikiMap = <S extends z.ZodType>(schema: S) =>
  z.preprocess((value) => (Array.isArray(value) && value.length === 0 ? {} : value), schema);

/** A page's wikitext as `action=parse` answers it, in the API's first format; none for a page the wiki lacks. */
export const wikitextAnswerSchema = z.object({
  parse: z.object({
    title: z.string().optional(),
    wikitext: z.object({ '*': z.string() }).optional(),
  }).optional(),
});

/** What any answer may carry beside what was asked. */
export const wikiEnvelopeSchema = z.object({
  /** What to send back for the rest of the answer; some of it is numbers. */
  continue: z.record(z.string(), z.union([z.string(), z.number()]).transform(String)).optional(),
});
export type WikiEnvelope = z.output<typeof wikiEnvelopeSchema>;

const titleHops = z.array(z.object({ from: z.string(), to: z.string() })).optional();

/**
 * The answer to a question about pages, each page holding `fields`: what the
 * question's own reader takes from it. A page the wiki does not have carries
 * `missing` and none of them.
 */
export const pagesAnswerSchema = <F extends z.ZodRawShape>(fields: F) => {
  const page = z.object({ title: z.string().optional(), missing: z.unknown().optional(), ...fields });
  return wikiEnvelopeSchema.extend({
    query: z.object({
      /** An array under `formatversion=2`; an object keyed by page id under version 1, read as the array of its pages. */
      pages: z.preprocess(
        (pages) => (pages && typeof pages === 'object' && !Array.isArray(pages) ? Object.values(pages) : pages),
        z.array(page).optional(),
      ),
      redirects: titleHops,
      normalized: titleHops,
      /** What a `list=categorymembers` question answers with: the members themselves. */
      categorymembers: z.array(z.object({ title: z.string().optional() })).optional(),
    }).optional(),
  });
};

/** One page of an answer about pages. */
export type PageOf<A extends { query?: { pages?: unknown[] } }> = NonNullable<NonNullable<A['query']>['pages']>[number];

/** A Commons file's `extmetadata`: each field the request named and the file has, some of them written as numbers. */
export const extmetadataSchema = wikiMap(z.record(z.string(), z.object({
  value: z.union([z.string(), z.number().transform(String)]).optional(),
})).optional());

/** The wiki an Action API address asks, as a message names it. */
export function wikiAt(address: string | URL): string {
  const { hostname } = new URL(address);
  if (hostname.endsWith('.wikipedia.org')) return 'Wikipedia';
  if (hostname.endsWith('.wikivoyage.org')) return 'Wikivoyage';
  return hostname === 'www.wikidata.org' ? 'Wikidata' : 'Wikimedia Commons';
}

/** The refusals a later attempt may not meet, beside `internal_api_error_*`, which is a wiki's 500 inside a 200. */
const PASSING: ReadonlySet<string> = new Set([
  // The replication lag an unattended request asks to be refused on.
  'maxlag',
  // The search behind `geosearch` and `list=search` has no room for another question.
  'cirrussearch-too-busy-error',
  'ratelimited',
  'readonly',
]);

const passes = (code: string): boolean => PASSING.has(code) || code.startsWith('internal_api_error');

/** The code a refusal gives, or null for one that is not written as a code: it is the answer's own text, and goes into a message. */
function codeOf(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[\w-]{1,80}$/.test(code) ? code : null;
}

/** How one answer is read; a question asked once leaves `attempt`, `retries` and `ceilingMs` out. */
export interface ActionApiRead<S extends z.ZodType> extends AnswerLimits {
  schema: S;
  /** Which attempt this is, from 0, and how many may follow the first. */
  attempt?: number;
  retries?: number;
  /** The longest the client waits between two attempts. */
  ceilingMs?: number;
  /** Codes that answer the question rather than refuse it: `missingtitle` where a page that is not there is an answer. */
  answered?: readonly string[];
}

/**
 * An Action API answer, held to `schema` once it is known to be one.
 *
 * A refusal worth waiting out is a `RetrySignal` while the client has attempts
 * left, as a 503 is. Any other, or one met on the last attempt, is an
 * `OutsideAnswerError` of the kind `refused`, naming the wiki and the code.
 *
 * An answer with no `query` at all is not judged here. For a batch of titles
 * it is the same silence, and the caller says so; for a category that holds
 * nothing it is the whole truth.
 */
export async function readActionApiAnswer<S extends z.ZodType>(
  response: Response,
  { schema, attempt = 0, retries = 0, ceilingMs = 0, answered = [], ...limits }: ActionApiRead<S>,
): Promise<z.output<S>> {
  const { service } = limits;
  const body = await readJsonAnswer(response, { ...limits, schema: z.unknown() });
  const error = (body as { error?: unknown } | null)?.error ?? null;
  if (error !== null) {
    const code = codeOf(error);
    if (code && passes(code) && attempt < retries) {
      throw new RetrySignal(exponentialBackoff(attempt, ceilingMs), `${service} ${code}`);
    }
    if (!code || !answered.includes(code)) {
      throw new OutsideAnswerError(service, 'refused', code ? `a refusal: ${code}` : 'a refusal that names no code');
    }
  }
  return fitAnswer(body, { service, schema });
}
