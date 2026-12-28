/**
 * What the component-item search (#1272) still asks of Wikidata's own API
 * (`wbgetentities`): the labels of the few items that stand close enough to
 * be candidates, in every language, every name of an item about to be refused
 * (ADR-0305), and the picture, the description, the article and the website of an
 * item a curator confirms. Everything else the search reads comes from the
 * local Wikidata subset (`subset/componentItems.ts`, #1435), which keeps
 * labels in eight languages only, while a component is often named in its
 * own: Romanian for Dacia's castra. Fifty items a request, one request at a
 * time with a pause between, as the API asks of a reader that is not a
 * person.
 */

import { z } from 'zod/v4';
import { wikiEnvelopeSchema, wikiMap } from '../actionApiAnswer.js';
import { ANSWER_MEGABYTES } from '../outsideAnswer.js';
import { otherLanguageArticles } from './articleChoice.js';
import { articleUrl, officialWebsiteOf, type StatedWebsite } from './subset/values.js';
import { askWikipediaOnce } from './wikipediaCategories.js';
import { delay, SPARQL_DELAY_MS, WIKIDATA_USER_AGENT, type SourceWait, type WaitBudget } from './wikidataUtils.js';

/** The most ids `wbgetentities` takes in one request. */
const ENTITY_BATCH = 50;
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

export interface QueryHooks {
  budget: WaitBudget;
  isCancelled?: () => boolean;
  /** Called after each request to Wikidata's API, so a pass can count the requests it sent (`ComponentItemReport.queries`). */
  onQuery?: () => void;
  /**
   * Called with how many of the asked-about items (or areas) an answer covered,
   * so a step can say how much of its own work is done (#1356).
   */
  onAnswered?: (count: number) => void;
  /** Called before a wait, so a job can say the service is holding it. */
  onWait?: (wait: SourceWait) => void;
}

/** Wikidata's texts of an item by language: its labels, its descriptions. */
const textsByLanguage = wikiMap(z.record(z.string(), z.object({ value: z.string() })).optional());

const labelsAnswerSchema = wikiEnvelopeSchema.extend({
  entities: z.record(z.string(), z.object({
    labels: textsByLanguage, aliases: wikiMap(z.record(z.string(), z.array(z.object({ value: z.string() }))).optional()),
  })).optional(),
});

/** An item's labels: every one, for matching, and the English one a curator reads the item by. */
export interface ItemLabels {
  all: string[];
  /** Every name it has, its aliases among them: those in English first, then its labels, then the other aliases. */
  everyName: string[];
  /**
   * The label in the product's language, or null where the item has none: its
   * English label, else its multilingual one (`mul`), which Wikidata uses for a
   * name every language spells alike and which often stands in for `en`.
   */
  english: string | null;
}

/**
 * Every label each item has, in every language: a component is often named in
 * its own (*Castrul roman de la Bologa*), and the item may carry that name only
 * there. The English label is kept apart as well: it is the one the card
 * names the item by (#1358), since the most name-alike label is whatever
 * language a trigram happened to favour. One request at a time, with a pause
 * between, as the API asks of a reader that is not a person.
 */
export async function labelsOf(items: readonly string[], hooks: QueryHooks): Promise<Map<string, ItemLabels>> {
  const labels = new Map<string, ItemLabels>();
  for (let i = 0; i < items.length; i += ENTITY_BATCH) {
    if (hooks.isCancelled?.()) break;
    if (i > 0) await delay(SPARQL_DELAY_MS);
    const ids = items.slice(i, i + ENTITY_BATCH);
    const answer = await askWikipediaOnce(
      { action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases', format: 'json', formatversion: '2' },
      {
        userAgent: WIKIDATA_USER_AGENT, endpoint: WIKIDATA_API,
        isCancelled: hooks.isCancelled, onWait: hooks.onWait, budget: hooks.budget,
      },
      hooks.budget,
      `the labels of ${ids.length} candidate items`,
      labelsAnswerSchema,
    );
    hooks.onQuery?.();
    for (const [item, entity] of Object.entries(answer.entities ?? {})) {
      const all = [...new Set(Object.values(entity.labels ?? {}).map(label => label.value))];
      const { en = [], mul = [], ...others } = entity.aliases ?? {};
      const aliases = (some: typeof en) => some.map(alias => alias.value);
      labels.set(item, {
        all,
        everyName: [...new Set([...aliases([...en, ...mul]), ...all, ...aliases(Object.values(others).flat())])],
        english: entity.labels?.en?.value ?? entity.labels?.mul?.value ?? null,
      });
    }
    hooks.onAnswered?.(ids.length);
  }
  return labels;
}

/** What an item gives the component a curator confirms it is (#1272): its picture, its description, its article and its website. */
export interface ItemContent {
  /** The item's picture as a Commons file address, or null where it states none. */
  image: string | null;
  description: string | null;
  /**
   * The item's English Wikipedia article (#1963), else the one in another
   * language the chooser keeps (#1964), or null where it has none.
   */
  article: string | null;
  /** The item's official website (P856, #3650), or null where it states none. */
  website: string | null;
  /** The item's English label, else its label for every language, for a curator to see which item it is. */
  label: string | null;
  /** The item's coordinate (P625, the first not deprecated), for a curator to see how far it is from the part. */
  point: { lon: number; lat: number } | null;
}

const datavalueSchema = z.object({ value: z.unknown().optional() }).optional();

/** An item's statements of one property; what a value holds depends on the property and is tested where it is read. */
const statementsSchema = z.array(z.object({
  rank: z.string().optional(),
  mainsnak: z.object({ datavalue: datavalueSchema }).optional(),
  qualifiers: wikiMap(z.object({ P582: z.array(z.object({ snaktype: z.string().optional() })).optional(), P407: z.array(z.object({ datavalue: datavalueSchema })).optional() }).optional()),
})).optional();

const entityContentsSchema = z.object({
  labels: textsByLanguage,
  descriptions: textsByLanguage,
  sitelinks: wikiMap(z.object({ enwiki: z.object({ title: z.string().optional() }).optional() }).optional()),
  claims: wikiMap(z.object({ P18: statementsSchema, P625: statementsSchema, P856: statementsSchema }).optional()),
  /** Set on an id Wikidata does not have, which it answers as an empty entry rather than none. */
  missing: z.unknown().optional(),
});
type Entity = z.output<typeof entityContentsSchema>;

const contentsAnswerSchema = wikiEnvelopeSchema.extend({
  entities: z.record(z.string(), entityContentsSchema).optional(),
});

/**
 * A Commons file name as the catalogue stores a picture: the `Special:FilePath`
 * address the query service writes for P18, every character outside the
 * unreserved set percent-encoded — a space as `%20`, a parenthesis as `%28` —
 * so a file the run read through SPARQL and the same file read here are one
 * address, which is how a point takes the credit another point holds for it.
 */
export function commonsFilePath(name: string): string {
  const encoded = encodeURIComponent(name).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `http://commons.wikimedia.org/wiki/Special:FilePath/${encoded}`;
}

/** The addresses of the statements `wdt:` reads: the preferred ones where there are any, else the normal ones. An end time of no value is no end. */
function websitesStated(statements: z.output<typeof statementsSchema>): StatedWebsite[] {
  const all = statements ?? [];
  const preferred = all.filter(claim => claim.rank === 'preferred');
  return (preferred.length > 0 ? preferred : all.filter(claim => claim.rank !== 'deprecated'))
    .map(({ mainsnak, qualifiers }) => {
      const url = mainsnak?.datavalue?.value;
      return {
        url: typeof url === 'string' ? url : null,
        ended: (qualifiers?.P582 ?? []).some(({ snaktype }) => snaktype !== 'novalue'),
        languages: (qualifiers?.P407 ?? []).map(({ datavalue }) => (datavalue?.value as { id?: unknown } | undefined)?.id)
          .filter((id): id is string => typeof id === 'string'),
      };
    });
}

/** What one item gives a part, as `wbgetentities` states it. */
function contentOf(entity: Entity): ItemContent {
  const pictures = (entity.claims?.P18 ?? [])
    .filter(claim => claim.rank !== 'deprecated')
    .map(claim => claim.mainsnak?.datavalue?.value)
    .filter((value): value is string => typeof value === 'string' && value !== '')
    .map(commonsFilePath)
    .sort();
  const title = entity.sitelinks?.enwiki?.title;
  const at = (entity.claims?.P625 ?? [])
    .filter(claim => claim.rank !== 'deprecated')
    .map(claim => claim.mainsnak?.datavalue?.value as { latitude?: unknown; longitude?: unknown } | undefined)
    .find(value => typeof value?.latitude === 'number' && typeof value?.longitude === 'number');
  return {
    image: pictures[0] ?? null,
    description: entity.descriptions?.en?.value ?? null,
    article: title ? articleUrl(title) : null,
    website: officialWebsiteOf(websitesStated(entity.claims?.P856)),
    label: entity.labels?.en?.value ?? entity.labels?.mul?.value ?? null,
    point: at ? { lon: at.longitude as number, lat: at.latitude as number } : null,
  };
}

/**
 * The picture, the English description, the article, the official website, the label and the
 * coordinate of each item, read when a curator confirms a candidate or names a
 * part's item: the run's index knows only the items that carry a World
 * Heritage reference the reader matched, and a candidate is read here whatever
 * it carries. An item with no English article takes the one in another
 * language the chooser keeps for it out of the local subset
 * (`otherLanguageArticles`), as the run gives a part (#1964). One
 * picture per item, the first by its address (ADR-0085's rule), from the
 * statements that are not deprecated. Through the same API and at the same
 * pace as the labels.
 */
export async function contentsOf(items: readonly string[], hooks: QueryHooks): Promise<Map<string, ItemContent>> {
  const contents = new Map<string, ItemContent>();
  for (let i = 0; i < items.length; i += ENTITY_BATCH) {
    if (hooks.isCancelled?.()) break;
    if (i > 0) await delay(SPARQL_DELAY_MS);
    const ids = items.slice(i, i + ENTITY_BATCH);
    const answer = await askWikipediaOnce(
      {
        action: 'wbgetentities', ids: ids.join('|'), props: 'claims|descriptions|labels|sitelinks', languages: 'en|mul', sitefilter: 'enwiki',
        format: 'json', formatversion: '2',
      },
      {
        userAgent: WIKIDATA_USER_AGENT, endpoint: WIKIDATA_API,
        isCancelled: hooks.isCancelled, onWait: hooks.onWait, budget: hooks.budget, megabytes: ANSWER_MEGABYTES.wholeItems,
      },
      hooks.budget,
      `the pictures and descriptions of ${ids.length} confirmed items`,
      contentsAnswerSchema,
    );
    hooks.onQuery?.();
    for (const [item, entity] of Object.entries(answer.entities ?? {})) {
      // An id Wikidata does not have comes back marked missing, not left out.
      if (entity.missing === undefined) contents.set(item, contentOf(entity));
    }
  }
  // A chooser that cannot read drops only the articles in other languages,
  // never the pictures and descriptions Wikidata already answered.
  try {
    const others = await otherLanguageArticles([...contents].flatMap(([item, content]) => (content.article ? [] : [item])));
    for (const [item, article] of others) {
      const content = contents.get(item);
      if (content && article) contents.set(item, { ...content, article });
    }
  } catch (error) {
    console.warn('[Component items] The articles in other languages could not be chosen:', error);
  }
  return contents;
}
