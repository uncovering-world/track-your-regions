/**
 * Art Museums' questions answered from the local Wikidata subset (#1460):
 * the works pool, where each work says it is, a candidate venue's details and
 * edges, the museums an entity counts among its parts, what a venue holds,
 * and objects asked for by id. Each answers what its live twin in
 * `museum/queries.ts` or `museum/venueSideQueries.ts` answers, by the
 * spellings in `values.ts`.
 *
 * A work the subset does not keep — no point, and no location, part or
 * collection statement reaching a kept place (ADR-0105) — is in none of these
 * answers, where the live pool collects it and the pipeline counts it as held
 * nowhere. #1460 measures how many such works the live pool holds.
 */

import { pool } from '../../../db/index.js';
import type { CompactStatement, CompactValue } from '../../dumps/wikidata/compactEntity.js';
import type { EntityDetails, EntityEdges, MuseumPart, PoolWork, RawStatement } from '../museum/queries.js';
import type { StatedCopy } from '../museum/workCopies.js';
import type { VenueHolding, WorkDetails } from '../museum/venueSideQueries.js';
import { MUSEUM_CLASS_ROOTS } from '../museum/venueTest.js';
import { isQid, parseWktPoint, preferredCoordinate } from '../wikidataUtils.js';
import { BEST, entitiesOf, STANDING, termsOf, type Kept, type Terms } from './entities.js';
import { namedTermsOf } from './names.js';
import { subsetClassTree } from './kit.js';
import {
  articleUrl, bestStatements, hasEnded, isNoValue, itemOf, itemsOf, natureOf, pictureOf, picturesOf, qualifierItemsOf, standingStatements,
  websiteOf, websitesOf, wktOf,
} from './values.js';
import { JULIAN_CALENDAR, statedDateOf, statedTime } from './standing.js';
import { madeDatesOf, type StatedDate } from '../statedDate.js';
import { statementTimeOf } from '../museum/linkPeriods.js';
import { creatorsOfStatements, type WorkCreators } from '../museum/workCreators.js';

/** Wikidata's *unknown value*, which WDQS writes as a skolem node. */
const isUnknown = (value: CompactValue): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && value.somevalue === true;

/** The kept point of the best statements, folded as every reader folds them; null without one. */
function pointOf(statements: CompactStatement[] | undefined): string | null {
  return preferredCoordinate(bestStatements(statements).map(s => wktOf(s.value))
    .filter((w): w is string => w !== null && parseWktPoint(w) !== null));
}

/** The makers a work names, labelled (`creatorsOfStatements`). */
function creatorsOf(statements: CompactStatement[] | undefined, terms: Map<string, Terms>): WorkCreators {
  return creatorsOfStatements(bestStatements(statements).map((statement) => {
    const item = itemOf(statement.value);
    return { item, label: item && terms.get(item)?.label, nature: natureOf(statement) };
  }));
}

/**
 * The pool row of a kept work, typed by `type` (the class it was collected
 * under) or the generic one; null for a work with no name (`namedTermsOf`),
 * which is never named by its id (#3164).
 */
function poolWork(id: string, kept: Kept, terms: Map<string, Terms>, type: { label: string; qid: string | null }): PoolWork | null {
  const { claims } = kept.entity;
  const label = terms.get(id)?.label;
  if (!label) return null;
  const made = madeDatesOf(bestStatements(claims.P571).map(statedDateOf));
  return {
    qid: id,
    label,
    sitelinks: kept.sitelinks,
    imageUrl: pictureOf(claims.P18),
    ...creatorsOf(claims.P170, terms),
    made: made[0] ?? null,
    stated: { imageUrl: picturesOf(claims.P18), made },
    type: type.label,
    typeQid: type.qid,
  };
}

/**
 * Labels of the works and of everything their pool rows name: makers and the
 * given classes. Only a work with no label is named from its articles: a
 * maker's article is titled the way its wiki files a person ("Репин, Илья
 * Ефимович"), which is no name for a work's card, and a place's makers are
 * read by their labels alone too.
 */
async function poolTerms(kept: Map<string, Kept>, more: string[] = []): Promise<Map<string, Terms>> {
  const makers = [...kept.values()].flatMap(({ entity }) => itemsOf(bestStatements(entity.claims.P170)));
  const [works, others] = await Promise.all([namedTermsOf([...kept.keys()]), termsOf([...makers, ...more])]);
  return new Map([...others, ...works]);
}

/**
 * The works of any of `classes` (best-rank P31) with at least `minSitelinks`
 * sitelinks of any site, as the live banded and class pools collect them. A
 * broad root passes its own type (`root`); a batch of narrow classes types
 * each work by the first of its classes in the batch, by label, or as an
 * artwork where that class has none.
 */
export async function subsetWorkPool(
  classes: string[], minSitelinks: number, root: { type: string; qid: string } | null,
): Promise<PoolWork[]> {
  if (!classes.length) return [];
  const result = await pool.query<{ subject: string }>(
    `SELECT DISTINCT c.subject FROM wikidata_claims c JOIN wikidata_entities e ON e.id = c.subject
      WHERE c.property = 'P31' AND c.value_item = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}
        AND e.sitelink_count >= $2
      ORDER BY c.subject`,
    [classes, minSitelinks],
  );
  const kept = await entitiesOf(result.rows.map(row => row.subject));
  const terms = await poolTerms(kept, root ? [] : classes);
  const asked = new Set(classes);
  const labelOf = (qid: string): string | null => {
    const label = asked.has(qid) ? terms.get(qid)?.label : null;
    return label && !isQid(label) ? label : null;
  };
  return [...kept].flatMap(([id, work]) => {
    const own = itemsOf(bestStatements(work.entity.claims.P31));
    // Every class, in the item's own order, for a gather several kinds share (`PoolWork.classes`).
    const withClasses = (made: PoolWork | null): PoolWork[] =>
      (made ? [{ ...made, classes: own.map(qid => ({ qid, label: labelOf(qid) })) }] : []);
    if (root) return withClasses(poolWork(id, work, terms, { label: root.type, qid: root.qid }));
    const cls = own.find(qid => asked.has(qid)) ?? null;
    return withClasses(poolWork(id, work, terms, { label: (cls && labelOf(cls)) ?? 'artwork', qid: cls }));
  });
}

/**
 * Where each work says it is: its collection and location statements at every
 * rank but deprecated, an ended one dropped, an unknown value kept with no
 * venue, as `fetchVenueStatements` answers.
 */
export async function subsetVenueStatements(works: string[]): Promise<RawStatement[]> {
  const kept = await entitiesOf(works);
  return works.flatMap(work => {
    const claims = kept.get(work)?.entity.claims ?? {};
    return (['P195', 'P276'] as const).flatMap(property =>
      (claims[property] ?? []).flatMap(statement => venueStatement(work, property, statement)));
  });
}

/** A qualifier's times as dates are read: its value with its precision and its calendar. */
function qualifierDates(values: readonly unknown[] | undefined): StatedDate[] {
  return (values ?? []).flatMap((value) => {
    const time = value as { time?: string; precision?: number; calendarmodel?: string } | null;
    const stated = statedTime(time?.time, time?.precision);
    return stated ? [{ time: stated, julian: Boolean(time?.calendarmodel?.endsWith(`/${JULIAN_CALENDAR}`)), circa: false }] : [];
  });
}

/**
 * One statement read as a venue statement, or none: deprecated, or naming no
 * item. An ended one is kept and marked, with when it held, as the live door
 * reads it (`fetchVenueStatements`).
 */
function venueStatement(work: string, property: 'P195' | 'P276', statement: CompactStatement): RawStatement[] {
  if (statement.rank === 'deprecated') return [];
  const unknown = isUnknown(statement.value);
  const venue = itemOf(statement.value);
  if (!unknown && !venue) return [];
  const qualifiers = statement.qualifiers ?? {};
  const causes = (qualifiers.P1534 ?? []).map((value) => itemOf(value)).filter((item): item is string => item !== null);
  return [{
    work, venue: unknown ? null : venue, property, rank: statement.rank === 'preferred' ? 'preferred' : 'normal',
    ended: hasEnded(statement),
    // A part of *no value* names no part, and the live door writes no `pq:P518` for it.
    ...((qualifiers.P518 ?? []).some((value) => !isNoValue(value)) ? { forAPart: true as const } : {}),
    held: statementTimeOf(statement.id, qualifierDates(qualifiers.P580), qualifierDates(qualifiers.P582), causes),
  }];
}

/** A time value's year, month and day, signed as Wikidata's JSON writes them, or null for none. */
function dayOf(value: unknown): [number, number, number] | null {
  const time = (value as { time?: string } | null)?.time;
  const match = typeof time === 'string' ? /^([+-])(\d+)-(\d\d)-(\d\d)/.exec(time) : null;
  return match ? [Number(match[1] + match[2]), Number(match[3]), Number(match[4])] : null;
}

/** Whether day `a` falls after day `b`: the first of year, month and day where they differ decides. */
function isAfter(a: [number, number, number], b: [number, number, number]): boolean {
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && a[at] > b[at];
}

/**
 * Whether a house closed for good (#1617, #2649): an end of existence or an
 * official closure that no inception or opening follows, as `wdt:` binds them,
 * an end of unknown value among them. Frick Madison closed on 3 March 2024 and
 * Platt Hall states only its closure; a museum rebuilt since states a start
 * after its end and is a house again. `fetchMuseumParts` asks the same.
 */
export function closedForGood(claims: Record<string, CompactStatement[]>): boolean {
  const ends = [...bestStatements(claims.P576), ...bestStatements(claims.P3999)];
  const starts = [...bestStatements(claims.P571), ...bestStatements(claims.P1619)]
    .map((s) => dayOf(s.value)).filter((day): day is [number, number, number] => day !== null);
  return ends.some((end) => {
    if (isUnknown(end.value)) return true;
    const day = dayOf(end.value);
    return day !== null && !starts.some((start) => isAfter(start, day));
  });
}

/** A candidate venue's single-valued facts, as `fetchEntityDetails` answers before its recount. */
export async function subsetEntityDetails(qids: string[]): Promise<Map<string, EntityDetails>> {
  const kept = await entitiesOf(qids);
  const terms = await namedTermsOf([...kept.keys()]);
  const out = new Map<string, EntityDetails>();
  for (const [id, { sitelinks, entity }] of kept) {
    const { claims } = entity;
    // A venue with no name is no venue a reader is offered (#3164).
    const label = terms.get(id)?.label;
    if (!label) continue;
    const at = (() => { const wkt = pointOf(claims.P625); return wkt ? parseWktPoint(wkt) : null; })();
    out.set(id, {
      qid: id,
      label,
      description: terms.get(id)?.description ?? null,
      lat: at?.lat ?? null,
      lon: at?.lon ?? null,
      imageUrl: pictureOf(claims.P18),
      stated: { imageUrl: picturesOf(claims.P18), website: websitesOf(claims.P856) },
      website: websiteOf(claims.P856),
      articleUrl: entity.sitelinks.enwiki ? articleUrl(entity.sitelinks.enwiki) : null,
      sitelinks,
    });
  }
  return out;
}

/** Classes, what it is part of (best rank, unfiltered) and where it stands, as `fetchEntityEdges` answers. */
export async function subsetEntityEdges(qids: string[]): Promise<Map<string, EntityEdges>> {
  const kept = await entitiesOf(qids);
  const out = new Map<string, EntityEdges>();
  for (const qid of qids) {
    const claims = kept.get(qid)?.entity.claims ?? {};
    out.set(qid, {
      classes: itemsOf(bestStatements(claims.P31)),
      parents: itemsOf(bestStatements(claims.P361)),
      locations: itemsOf(standingStatements(claims.P276)),
    });
  }
  return out;
}

/** The museums each entity counts among its parts, with their points, as `fetchMuseumParts` answers. */
export async function subsetMuseumParts(qids: string[]): Promise<Map<string, MuseumPart[]>> {
  const out = new Map<string, MuseumPart[]>(qids.map(qid => [qid, []]));
  if (!qids.length) return out;
  const candidates = await partCandidates(qids);
  const parts = await entitiesOf([...new Set([...candidates.values()].flatMap(set => [...set]))]);
  const museums = new Set<string>();
  for (const root of MUSEUM_CLASS_ROOTS) for (const cls of await subsetClassTree(root)) museums.add(cls);
  const museumAt = (part: string) => {
    const claims = parts.get(part)?.entity.claims;
    if (!claims || !itemsOf(bestStatements(claims.P31)).some(cls => museums.has(cls))) return null;
    // A part that closed for good is no house any more (#1617, #2649): Frick Madison closed in 2024.
    if (closedForGood(claims)) return null;
    const wkt = pointOf(claims.P625);
    return wkt ? parseWktPoint(wkt) : null;
  };
  for (const [whole, set] of candidates) {
    for (const part of set) {
      const at = museumAt(part);
      if (at) out.get(whole)!.push({ qid: part, lat: at.lat, lon: at.lon });
    }
  }
  return out;
}

/** What each entity lists as its parts (best P527), and what names it as its whole (best P361). */
async function partCandidates(qids: string[]): Promise<Map<string, Set<string>>> {
  const candidates = new Map<string, Set<string>>(qids.map(qid => [qid, new Set<string>()]));
  // The parts that stand today (#1617): a listing with an end time is a house the whole has left.
  for (const [id, { entity }] of await entitiesOf(qids)) {
    for (const part of itemsOf(standingStatements(entity.claims.P527))) candidates.get(id)!.add(part);
  }
  const reverse = await pool.query<{ subject: string; value_item: string }>(
    `SELECT c.subject, c.value_item FROM wikidata_claims c
      WHERE c.property = 'P361' AND c.value_item = ANY($1::text[]) AND ${STANDING('c')} AND ${BEST('c')}
      ORDER BY c.value_item, c.subject`,
    [qids],
  );
  for (const row of reverse.rows) candidates.get(row.value_item)?.add(row.subject);
  return candidates;
}

/**
 * What each venue holds by a collection or location statement that still
 * holds (no end time), deprecated left out, at or above `floor` sitelinks of
 * any site, as `fetchVenueHoldings` collects before its recount.
 */
export async function subsetVenueHoldings(venues: string[], floor: number): Promise<VenueHolding[]> {
  if (!venues.length) return [];
  const result = await pool.query<{ work: string; venue: string; property: 'P195' | 'P276'; sitelinks: number }>(
    `SELECT DISTINCT c.subject AS work, c.value_item AS venue, c.property, e.sitelink_count AS sitelinks
       FROM wikidata_claims c JOIN wikidata_entities e ON e.id = c.subject
      WHERE c.property IN ('P195', 'P276') AND c.value_item = ANY($1::text[]) AND ${STANDING('c')}
        AND e.sitelink_count >= $2
      ORDER BY venue, work, c.property`,
    [venues, floor],
  );
  return result.rows;
}

/**
 * Objects asked for by id: the pool's row and every class each carries with
 * its label, as `fetchWorksByIds` reads them before it types each object.
 */
export async function subsetWorksByIds(qids: string[]): Promise<Map<string, WorkDetails>> {
  const kept = await entitiesOf(qids);
  const classesOf = new Map([...kept].map(([id, { entity }]) => [id, itemsOf(bestStatements(entity.claims.P31))]));
  const terms = await poolTerms(kept, [...classesOf.values()].flat());
  const out = new Map<string, WorkDetails>();
  for (const [id, work] of kept) {
    const classes = new Map((classesOf.get(id) ?? []).map(cls => {
      const label = terms.get(cls)?.label;
      return [cls, label && !isQid(label) ? label : cls] as [string, string];
    }));
    const named = poolWork(id, work, terms, { label: 'object', qid: null });
    if (named) out.set(id, { work: named, classes });
  }
  return out;
}

/** The items each series names as its parts (best `P527`) and those that name it as their whole (best `P361`), as `fetchSeriesVersions` asks. */
export async function subsetSeriesVersions(series: string[]): Promise<Array<{ series: string; version: string }>> {
  const result = await pool.query<{ series: string; version: string }>(
    `SELECT c.subject AS series, c.value_item AS version FROM wikidata_claims c
      WHERE c.property = 'P527' AND c.subject = ANY($1::text[]) AND c.value_item IS NOT NULL AND c.rank >= 0 AND ${BEST('c')}
     UNION
     SELECT c.value_item, c.subject FROM wikidata_claims c
      WHERE c.property = 'P361' AND c.value_item = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}`,
    [series],
  );
  return result.rows;
}

/** The pictures a statement's qualifiers name, as addresses. */
const qualifiedPictures = (statement: CompactStatement): string[] =>
  picturesOf((statement.qualifiers?.P18 ?? []).map((value) => ({ ...statement, value })));

/** What Wikidata ties to a place of each work's copies (`fetchWorkCopies`), in the order a museum's own is chosen. */
export async function subsetWorkCopies(works: string[]): Promise<StatedCopy[]> {
  const kept = await entitiesOf(works);
  const parts = await subsetSeriesVersions(works);
  const copies = await entitiesOf([...new Set(parts.map((part) => part.version))]);
  // Every museum's statement counts, not the best-ranked alone: a preferred one says which museum is the main one.
  const held = (statements: CompactStatement[] | undefined) =>
    (statements ?? []).filter((statement) => statement.rank !== 'deprecated' && !hasEnded(statement));
  const at = (claims: Kept['entity']['claims'] | undefined) => [...held(claims?.P195), ...held(claims?.P276)];
  const inOrder = (found: StatedCopy[]) => found.sort((a, b) =>
    (a.item ?? '').localeCompare(b.item ?? '', 'en', { numeric: true }) || (a.imageUrl ?? '').localeCompare(b.imageUrl ?? '', 'en'));
  return works.flatMap((work) => {
    const claims = kept.get(work)?.entity.claims;
    return [
      ...inOrder(at(claims).flatMap((statement) => itemsOf([statement]).flatMap((venue) =>
        qualifiedPictures(statement).map((imageUrl) => ({ work, venue, item: null, imageUrl }))))),
      ...inOrder(held(claims?.P18).flatMap((statement) => qualifierItemsOf(statement, ['P195', 'P276']).flatMap((venue) =>
        picturesOf([statement]).map((imageUrl) => ({ work, venue, item: null, imageUrl }))))),
      ...inOrder(parts.filter((part) => part.series === work && part.version !== work).flatMap(({ version }) => {
        const own = copies.get(version)?.entity.claims;
        const named = held(claims?.P527).filter((statement) => itemOf(statement.value) === version)
          .flatMap((statement) => qualifierItemsOf(statement, ['P195', 'P276']));
        return itemsOf(at(own)).map((venue) => ({ work, venue, item: version, imageUrl: pictureOf(own?.P18), named: named.includes(venue) }));
      })),
    ];
  });
}

/** Each museum's category on Commons (`fetchCommonsCategories`): the first in name order where it names several. */
export async function subsetCommonsCategories(venues: string[]): Promise<Map<string, string>> {
  const kept = await entitiesOf(venues);
  return new Map(venues.flatMap((venue) => {
    const [category] = bestStatements(kept.get(venue)?.entity.claims.P373)
      .flatMap(({ value }) => (typeof value === 'string' ? [value] : [])).sort((a, b) => a.localeCompare(b, 'en'));
    return category ? [[venue, category] as const] : [];
  }));
}
