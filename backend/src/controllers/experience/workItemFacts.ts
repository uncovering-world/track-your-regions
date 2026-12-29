/**
 * What Wikidata says of one work, read while a curator waits (#3741): its name,
 * what it is, its makers, when it was made and its picture, each by the reader
 * a run reads the same statement with, so a work added by hand and one a run
 * brought hold the same values.
 *
 * Two requests to Wikidata's Action API in the process's turn for it
 * (`askWikidata`), under one deadline: the item, then the names of its makers
 * and its classes.
 *
 * And what tells a person or an animal from a work, for the search a curator
 * finds the item by (`readNatures`).
 */

import { z } from 'zod/v4';
import type { MadeDate } from '@tyr/shared/lifetime';
import { wikiMap } from '../../services/actionApiAnswer.js';
import { compactEntity, type CompactEntity, type DumpEntity } from '../../services/dumps/wikidata/compactEntity.js';
import { madeDatesOf } from '../../services/sync/statedDate.js';
import { NOT_WIKIPEDIA } from '../../services/sync/subset/kit.js';
import { statedDateOf } from '../../services/sync/subset/standing.js';
import { articleUrl, bestStatements, itemOf, itemsOf, natureOf, pictureOf } from '../../services/sync/subset/values.js';
import { creatorsOfStatements } from '../../services/sync/museum/workCreators.js';
import { LABEL_LANGS } from '../../services/sync/wikidataUtils.js';
import { askWikidata } from './commemorationSearch.js';

/** How long the two requests may take together. */
const FACTS_TIMEOUT_MS = 10000;
/** The most ids one request takes; no work names as many makers and classes. */
const MOST_IDS = 50;
/** What a work of no named class is called. */
export const UNNAMED_TYPE = 'artwork';
const LANGUAGES = LABEL_LANGS.split(',');

const labelsSchema = wikiMap(z.record(z.string(), z.object({ value: z.string() })).optional());
const entitySchema = z.looseObject({ id: z.string().optional(), missing: z.unknown().optional(), labels: labelsSchema });
const answerSchema = z.object({ entities: z.record(z.string(), entitySchema).optional() });

export interface WorkFacts {
  item: string;
  name: string;
  type: string;
  notWork: NotWork;
  makers: string[];
  attributedMakers: string[];
  made: MadeDate | null;
  imageUrl: string | null;
  /** How many Wikipedias have an article about it. */
  sitelinks: number;
  /** Its English article. */
  wikipediaUrl: string | null;
}

/** The label in the first of the catalogue's languages that has one, else in any. */
const nameIn = (labels: Record<string, { value: string }> | undefined): string | null =>
  [...LANGUAGES, ...Object.keys(labels ?? {})].map((language) => labels?.[language]?.value.trim()).find(Boolean) ?? null;

/** Why an item is no work: a person or an animal, or a page that lists what shares a name. */
export type NotWork = 'living' | 'namesakes' | null;

const HUMAN = 'Q5';
/** A page of Wikipedia's that lists what shares a name, and one that lists the people who do. */
const DISAMBIGUATIONS = ['Q4167410', 'Q22808320'];

/**
 * Why the item is no work, null where nothing says so. A person, a god or an
 * animal is a human or whatever has a sex (P21). One that a collection (P195) or
 * a place (P276) holds is on show itself: Lindow Man in the British Museum is
 * typed as a human.
 */
function notWork({ P31, P21, P195, P276 }: CompactEntity['claims']): NotWork {
  const classes = itemsOf(bestStatements(P31));
  if (classes.some((cls) => DISAMBIGUATIONS.includes(cls))) return 'namesakes';
  const living = classes.includes(HUMAN) || bestStatements(P21).length > 0;
  return living && bestStatements(P195).length + bestStatements(P276).length === 0 ? 'living' : null;
}

/** The facts of a read item; `names` holds its makers' and classes' names. */
export function factsOfEntity(entity: CompactEntity, name: string, names: ReadonlyMap<string, string>): WorkFacts {
  const { claims, sitelinks } = entity;
  const { creators, attributedCreators = [] } = creatorsOfStatements(bestStatements(claims.P170).map((statement) => {
    const item = itemOf(statement.value);
    return { item, label: item && names.get(item), nature: natureOf(statement) };
  }));
  return {
    item: entity.id,
    name,
    type: itemsOf(bestStatements(claims.P31)).map((cls) => names.get(cls)).find(Boolean) ?? UNNAMED_TYPE,
    notWork: notWork(claims),
    makers: creators,
    attributedMakers: attributedCreators,
    made: madeDatesOf(bestStatements(claims.P571).map(statedDateOf))[0] ?? null,
    imageUrl: pictureOf(claims.P18),
    sitelinks: Object.keys(sitelinks).filter((site) => site.endsWith('wiki') && !NOT_WIKIPEDIA.includes(site)).length,
    wikipediaUrl: sitelinks.enwiki ? articleUrl(sitelinks.enwiki) : null,
  };
}

type Ask = (ids: readonly string[], props: string, languages?: string) => Promise<Record<string, z.output<typeof entitySchema>>>;

/** Reads items under one deadline for all of its requests. */
function asker(): Ask {
  const signal = AbortSignal.timeout(FACTS_TIMEOUT_MS);
  return async (ids, props, languages) => (ids.length === 0 ? {} : (await askWikidata({
    action: 'wbgetentities', ids: ids.join('|'), props, ...(languages ? { languages } : {}),
  }, signal, answerSchema)).entities ?? {});
}

/** The names of `ids`, by id; one with no name is left out. */
async function namesOf(ask: Ask, ids: readonly string[]): Promise<Map<string, string>> {
  const read = await ask([...new Set(ids)].slice(0, MOST_IDS), 'labels', LANGUAGES.join('|'));
  return new Map(Object.entries(read).flatMap(([id, { labels }]) => {
    const label = nameIn(labels);
    return label ? [[id, label] as const] : [];
  }));
}

/**
 * Which of the found items are no works (`notWork`), and what those with no
 * description are: "painting", so that three of one name can be told apart.
 * Throws where Wikidata does not answer.
 */
export async function readNatures(
  found: ReadonlyArray<{ item: string; description: string | null }>,
): Promise<Map<string, { notWork: NotWork; type: string | null }>> {
  const ask = asker();
  const read = await ask(found.map(({ item }) => item), 'claims');
  const natures = found.map(({ item, description }) => {
    const claims = read[item]?.id ? compactEntity(read[item] as unknown as DumpEntity).claims : {};
    const why = notWork(claims);
    return { item, why, cls: description === null && !why ? itemsOf(bestStatements(claims.P31))[0] : undefined };
  });
  const names = await namesOf(ask, natures.flatMap(({ cls }) => cls ?? []));
  return new Map(natures.map(({ item, why, cls }) => [item, { notWork: why, type: (cls && names.get(cls)) ?? null }]));
}

/** The work the item is, or null where Wikidata holds no such item or gives it no name. Throws where Wikidata does not answer. */
export async function readWorkFacts(item: string): Promise<WorkFacts | null> {
  const ask = asker();
  const [read] = Object.values(await ask([item], 'labels|claims|sitelinks'));
  if (!read?.id || read.missing !== undefined) return null;
  const name = nameIn(read.labels);
  if (!name) return null;
  // PHP writes an empty map as a list, which holds nothing to read either way.
  const entity = compactEntity(read as unknown as DumpEntity);
  const names = await namesOf(ask, [...itemsOf(bestStatements(entity.claims.P31)), ...itemsOf(bestStatements(entity.claims.P170))]);
  return factsOfEntity(entity, name, names);
}
