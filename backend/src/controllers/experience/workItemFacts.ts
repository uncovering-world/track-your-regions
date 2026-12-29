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
 * And what tells a work from what is none, for the search a curator finds the
 * item by (`readNatures`).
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

/** Why an item is no work: a person or an animal, a page that lists what shares a name, or a firm, a band or a museum. */
export type NotWork = 'living' | 'namesakes' | 'body' | null;

const HUMAN = 'Q5';
/** A page of Wikipedia's that lists what shares a name, and one that lists the people who do. */
const DISAMBIGUATIONS = ['Q4167410', 'Q22808320'];

/**
 * Museum, art museum, history museum; musical ensemble, band, musical group;
 * company, business, enterprise. An item's class is one of these or right below
 * one: so close that its classes answer in one request, and no astronomical
 * clock is caught, which Wikidata counts among the organisations.
 */
const BODIES = ['Q33506', 'Q207694', 'Q16735822', 'Q2088357', 'Q127334927', 'Q215380', 'Q783794', 'Q4830453', 'Q6881511'];

const classesOf = (claims: CompactEntity['claims']): string[] => itemsOf(bestStatements(claims.P31));

/**
 * Why the item is no work, null where nothing says so. A person, a god or an
 * animal is a human or whatever has a sex (P21). One that a collection (P195) or
 * a place (P276) holds is on show itself: Lindow Man in the British Museum is
 * typed as a human. A body is one by every class it has (`bodies`).
 */
function notWork(claims: CompactEntity['claims'], bodies: ReadonlySet<string>): NotWork {
  const { P21, P195, P276 } = claims;
  const classes = classesOf(claims);
  if (classes.some((cls) => DISAMBIGUATIONS.includes(cls))) return 'namesakes';
  if (classes.length > 0 && classes.every((cls) => bodies.has(cls))) return 'body';
  const living = classes.includes(HUMAN) || bestStatements(P21).length > 0;
  return living && bestStatements(P195).length + bestStatements(P276).length === 0 ? 'living' : null;
}

/** The facts of a read item; `names` holds its makers' and classes' names, `bodies` which classes are a body's. */
export function factsOfEntity(
  entity: CompactEntity, name: string, names: ReadonlyMap<string, string>, bodies: ReadonlySet<string>,
): WorkFacts {
  const { claims, sitelinks } = entity;
  const { creators, attributedCreators = [] } = creatorsOfStatements(bestStatements(claims.P170).map((statement) => {
    const item = itemOf(statement.value);
    return { item, label: item && names.get(item), nature: natureOf(statement) };
  }));
  return {
    item: entity.id,
    name,
    type: classesOf(claims).map((cls) => names.get(cls)).find(Boolean) ?? UNNAMED_TYPE,
    notWork: notWork(claims, bodies),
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

/** An item's claims; PHP writes an empty map as a list, which holds nothing to read either way. */
const claimsOf = (read: z.output<typeof entitySchema> | undefined): CompactEntity['claims'] =>
  (read?.id ? compactEntity(read as unknown as DumpEntity).claims : {});

/** What the classes and makers of an item are called, by id, one with no name left out, and which of them are a body's (`BODIES`). */
async function namesOf(ask: Ask, ids: readonly string[]): Promise<{ names: Map<string, string>; bodies: ReadonlySet<string> }> {
  const read = Object.entries(await ask([...new Set(ids)].slice(0, MOST_IDS), 'labels|claims', LANGUAGES.join('|')));
  return {
    names: new Map(read.flatMap(([id, { labels }]) => {
      const label = nameIn(labels);
      return label ? [[id, label] as const] : [];
    })),
    bodies: new Set(read.filter(([id, cls]) => [id, ...itemsOf(bestStatements(claimsOf(cls).P279))].some((one) => BODIES.includes(one)))
      .map(([id]) => id)),
  };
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
  const stated = found.map((hit) => ({ ...hit, claims: claimsOf(read[hit.item]) }));
  const { names, bodies } = await namesOf(ask, stated.flatMap(({ claims }) => classesOf(claims)));
  return new Map(stated.map(({ item, description, claims }) => {
    const why = notWork(claims, bodies);
    const cls = description === null && !why ? classesOf(claims)[0] : undefined;
    return [item, { notWork: why, type: (cls && names.get(cls)) ?? null }];
  }));
}

/** The work the item is, or null where Wikidata holds no such item or gives it no name. Throws where Wikidata does not answer. */
export async function readWorkFacts(item: string): Promise<WorkFacts | null> {
  const ask = asker();
  const [read] = Object.values(await ask([item], 'labels|claims|sitelinks'));
  if (!read?.id || read.missing !== undefined) return null;
  const name = nameIn(read.labels);
  if (!name) return null;
  const entity = compactEntity(read as unknown as DumpEntity);
  const { names, bodies } = await namesOf(ask, [...classesOf(entity.claims), ...itemsOf(bestStatements(entity.claims.P170))]);
  return factsOfEntity(entity, name, names, bodies);
}
