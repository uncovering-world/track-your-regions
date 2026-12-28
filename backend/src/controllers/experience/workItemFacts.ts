/**
 * What Wikidata says of one work, read while a curator waits (#3741): its name,
 * what it is, its makers, when it was made and its picture, each by the reader
 * a run reads the same statement with, so a work added by hand and one a run
 * brought hold the same values.
 *
 * Two requests to Wikidata's Action API in the process's turn for it
 * (`askWikidata`), under one deadline: the item, then the names of its makers
 * and its classes.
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
    makers: creators,
    attributedMakers: attributedCreators,
    made: madeDatesOf(bestStatements(claims.P571).map(statedDateOf))[0] ?? null,
    imageUrl: pictureOf(claims.P18),
    sitelinks: Object.keys(sitelinks).filter((site) => site.endsWith('wiki') && !NOT_WIKIPEDIA.includes(site)).length,
    wikipediaUrl: sitelinks.enwiki ? articleUrl(sitelinks.enwiki) : null,
  };
}

/** The work the item is, or null where Wikidata holds no such item or gives it no name. Throws where Wikidata does not answer. */
export async function readWorkFacts(item: string): Promise<WorkFacts | null> {
  const signal = AbortSignal.timeout(FACTS_TIMEOUT_MS);
  const ask = async (ids: readonly string[], props: string, languages?: string) => (await askWikidata({
    action: 'wbgetentities', ids: ids.join('|'), props, ...(languages ? { languages } : {}),
  }, signal, answerSchema)).entities ?? {};
  const [read] = Object.values(await ask([item], 'labels|claims|sitelinks'));
  if (!read?.id || read.missing !== undefined) return null;
  const name = nameIn(read.labels);
  if (!name) return null;
  // PHP writes an empty map as a list, which holds nothing to read either way.
  const entity = compactEntity(read as unknown as DumpEntity);
  const named = [...new Set([...itemsOf(bestStatements(entity.claims.P31)), ...itemsOf(bestStatements(entity.claims.P170))])].slice(0, MOST_IDS);
  const labels = named.length > 0 ? await ask(named, 'labels', LANGUAGES.join('|')) : {};
  const names = new Map(Object.entries(labels).flatMap(([id, { labels: own }]) => {
    const label = nameIn(own);
    return label ? [[id, label] as const] : [];
  }));
  return factsOfEntity(entity, name, names);
}
