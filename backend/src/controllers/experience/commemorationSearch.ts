/**
 * A curator's search for whom or what a place commemorates (#2144): the
 * Wikidata items a name finds, for the "Add a person or event" field of the
 * curation dialog, each with its English label and description, so two people
 * of one name can be told apart, and its English Wikipedia article, which the
 * card links the name to.
 *
 * Requests to Wikidata's Action API, as the curator's other lookups make
 * them (`lookupByName` and `lookupByQid` in `geocodeController.ts`): the search
 * by name (`wbsearchentities`), then the candidates' English labels,
 * descriptions and English Wikipedia sitelinks in one read (`wbgetentities`),
 * and between them, for a work, the full-text search where no name was found
 * (`searchWords`). All are sent in the process's turn for that API (`actionApiFetch`), under
 * the product's User-Agent without the bot marker, since a curator is waiting
 * on them, and under one deadline for them all. The read of the items is not
 * optional: a candidate stored without the article it has would be a card line
 * with a name and no link, so a failure of any answers no candidates.
 */

import { z } from 'zod/v4';
import type { CommemorationCandidate, CommemorationCandidates } from '../../api/responses/curation.js';
import { userAgent } from '../../config/userAgent.js';
import { failure } from '../../middleware/errorHandler.js';
import { readActionApiAnswer, wikiMap } from '../../services/actionApiAnswer.js';
import { ANSWER_MEGABYTES } from '../../services/outsideAnswer.js';
import { actionApiFetch } from '../../services/wikimediaApi.js';
import { articleUrl } from '../../services/sync/subset/values.js';
import type { commemorationSearchQuerySchema } from '../../types/index.js';

// No bot marker: a curator is waiting on the dialog.
const USER_AGENT = userAgent();
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
/** How many candidates a search answers: a list a curator reads at a glance. */
export const SUBJECT_CANDIDATES = 8;
/** How long the requests of one search may take together: past this the curator has typed on. */
const SUBJECT_SEARCH_TIMEOUT_MS = 10000;
/** A Wikidata item's id, the only kind of entity a subject is. */
const ITEM = /^Q[1-9]\d*$/;
/** What a curator pastes for one item: its id, or a link to its page. */
const PASTED_ITEM = /^(?:https?:\/\/(?:www\.|m\.)?wikidata\.org\/(?:wiki|entity)\/)?(Q[1-9]\d{0,11})(?:[?#].*)?$/i;

/** A text of either answer; that it is one is tested where it is read (`textOf`). */
const text = z.object({ value: z.unknown().optional() }).optional();

/** One hit of `wbsearchentities`, as far as it is read. */
const searchHitSchema = z.object({
  id: z.unknown().optional(),
  label: z.unknown().optional(),
  description: z.unknown().optional(),
  display: wikiMap(z.object({ label: text, description: text }).optional()),
});
type SearchHit = z.output<typeof searchHitSchema>;

/** One entity of `wbgetentities`, as far as it is read. */
const itemFactsSchema = z.object({
  labels: wikiMap(z.record(z.string(), text).optional()),
  descriptions: wikiMap(z.object({ en: text }).optional()),
  sitelinks: wikiMap(z.object({ enwiki: z.object({ title: z.unknown().optional() }).optional() }).optional()),
});
type ItemFacts = z.output<typeof itemFactsSchema>;

const wordsAnswerSchema = z.object({ query: z.object({ search: z.array(z.object({ title: z.unknown().optional() })).optional() }).optional() });
const searchAnswerSchema = z.object({ search: z.array(searchHitSchema).optional() });
const factsAnswerSchema = z.object({ entities: z.record(z.string(), itemFactsSchema).optional() });

const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** One Action API answer, read whole; anything but a 200 is a failure of the search. */
export async function askWikidata<S extends z.ZodType>(params: Record<string, string>, signal: AbortSignal, schema: S): Promise<z.output<S>> {
  const url = new URL(WIKIDATA_API);
  for (const [name, value] of Object.entries({ ...params, format: 'json' })) url.searchParams.set(name, value);
  const response = await actionApiFetch(url.toString(), { headers: { 'User-Agent': USER_AGENT }, signal }, {});
  if (!response.ok) throw new Error(`Wikidata answered ${response.status}`);
  return readActionApiAnswer(response, { service: 'Wikidata', schema, megabytes: ANSWER_MEGABYTES.actionApi });
}

/** The items the name finds, best match first, at most `limit`. */
async function searchItems(name: string, limit: number, signal: AbortSignal): Promise<Array<SearchHit & { id: string }>> {
  const data = await askWikidata({
    action: 'wbsearchentities', search: name, type: 'item',
    language: 'en', uselang: 'en', limit: String(limit),
  }, signal, searchAnswerSchema);
  return (data.search ?? [])
    .filter((hit): hit is SearchHit & { id: string } => typeof hit.id === 'string' && ITEM.test(hit.id))
    .slice(0, limit);
}

/**
 * The items that hold every word of the name, in any order, at most `limit`:
 * `wbsearchentities` finds only a name that begins with what was typed, so
 * "Tutankhamun mask" finds no Mask of Tutankhamun there.
 */
async function searchWords(name: string, limit: number, signal: AbortSignal): Promise<Array<SearchHit & { id: string }>> {
  const data = await askWikidata({
    action: 'query', list: 'search', srsearch: name, srnamespace: '0', srlimit: String(limit),
  }, signal, wordsAnswerSchema);
  return (data.query?.search ?? []).flatMap(({ title }) => (typeof title === 'string' && ITEM.test(title) ? [{ id: title, display: undefined }] : []));
}

/** What a name finds; where that is nothing and `anyOrder` asks, what its words find in any order. */
async function hitsOf(q: string, limit: number, anyOrder: boolean, signal: AbortSignal): Promise<Array<SearchHit & { id: string }>> {
  const named = await searchItems(q, limit, signal);
  return named.length === 0 && anyOrder && /\S\s+\S/.test(q) ? searchWords(q, limit, signal) : named;
}

/**
 * The English label, description and English Wikipedia sitelink of each item, by its id;
 * `everyLanguage` reads its labels in all of them, for an item no search has named.
 */
async function factsOf(items: readonly string[], signal: AbortSignal, everyLanguage = false): Promise<Record<string, ItemFacts>> {
  if (items.length === 0) return {};
  const data = await askWikidata({
    action: 'wbgetentities', ids: items.join('|'),
    props: 'sitelinks|labels|descriptions', ...(everyLanguage ? {} : { languages: 'en' }), sitefilter: 'enwiki',
  }, signal, factsAnswerSchema);
  return data.entities ?? {};
}

/**
 * One candidate, or null where nothing names it: the English label, else the
 * label the search showed (an item with none in English is still the person
 * the curator typed); the article is the English sitelink, spelled as a run
 * spells it (`articleUrl`).
 */
export function candidateOf(hit: SearchHit & { id: string }, facts: ItemFacts | undefined): CommemorationCandidate | null {
  const label = textOf(facts?.labels?.en?.value) ?? textOf(hit.display?.label?.value) ?? textOf(hit.label);
  if (!label) return null;
  const description = textOf(facts?.descriptions?.en?.value) ?? textOf(hit.display?.description?.value)
    ?? textOf(hit.description);
  const title = textOf(facts?.sitelinks?.enwiki?.title);
  return { item: hit.id, label, description, articleUrl: title ? articleUrl(title) : null };
}

/** The item whose id, or a link that holds it, was typed; null for a name. */
export const pastedItem = (q: string): string | null => PASTED_ITEM.exec(q.trim())?.[1].toUpperCase() ?? null;

/**
 * The Wikidata items a name finds, best match first, each with its English
 * label, description and article, for a curator who names one: whom a place
 * commemorates, or the place a famous work is shown at (#1751). A Wikidata id,
 * or a link that holds one, finds that item. Where no name
 * begins so, `anyOrder` finds the words in any order, for one request more.
 */
export async function wikidataItemsNamed(q: string, limit = SUBJECT_CANDIDATES, anyOrder = false): Promise<CommemorationCandidate[]> {
  const signal = AbortSignal.timeout(SUBJECT_SEARCH_TIMEOUT_MS);
  const pasted = pastedItem(q);
  const hits: Array<SearchHit & { id: string }> = pasted ? [{ id: pasted, display: undefined }] : await hitsOf(q, limit, anyOrder, signal);
  const unnamed = hits.some((hit) => hit.label === undefined);
  const facts = await factsOf(hits.map((hit) => hit.id), signal, unnamed);
  // A pasted item and one its words found come with no name: with none in English, its name for every language, else its first.
  const named = (id: string) => {
    const labels = facts[id]?.labels ?? {};
    return (labels.mul ?? Object.values(labels)[0])?.value;
  };
  return hits
    .map((hit) => candidateOf({ ...hit, label: hit.label ?? named(hit.id) }, facts[hit.id]))
    .filter((candidate): candidate is CommemorationCandidate => candidate !== null);
}

/**
 * GET /api/experiences/commemorates/search?q=
 * The Wikidata items a name finds, for a curator's list of whom a place
 * commemorates. 502 where Wikidata does not answer within the deadline.
 */
export async function searchCommemorationSubjects(
  { query: { q } }: { query: z.output<typeof commemorationSearchQuerySchema> },
): Promise<CommemorationCandidates> {
  try {
    return { candidates: await wikidataItemsNamed(q) };
  } catch (error) {
    console.error('Commemorated subject search error:', error);
    throw failure('Wikidata search failed', 502);
  }
}
