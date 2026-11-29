/**
 * What Wikidata states of a World Heritage Site's time on the lists (#2648),
 * read from the local Wikidata subset (ADR-0101) at the start of the UNESCO
 * run: each stay on the List of World Heritage in Danger, a significant event
 * (`P793`) of the list (`Q222384`) with its start and end time (`P580`,
 * `P582`), and each World Heritage designation (`P1435` = `Q9259`) with its
 * start and end, on every item that names the site's reference (`P757`), and
 * which items are still designated part of a World Heritage Site
 * (`P1435` = `Q43113623`).
 * UNESCO's dataset states only today, and none of the sites it struck off.
 *
 * Read on 2026-11-29: Liverpool – Maritime Mercantile City (`Q2021552`) states
 * a stay from 2012 with no end and its designation from 2004 to 21 July 2021,
 * the day it was delisted. A stay is the site's wherever it is stated, on the
 * site's own items or its components' (the Buddhas of Bamiyan, component
 * `208-001`, state the Bamiyan Valley's stay from 2003); a designation's end
 * only on the site's own items, since on a component's it ends that component.
 *
 * A subset that is not built answers null: the run then keeps the stays the
 * records hold and takes in no delisted site.
 */

import { criteriaSet, type HeritageCriterion } from '@tyr/shared/heritage';
import { latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import { pool } from '../../db/index.js';
import type { HeritagePeriod } from '../../db/heritageWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { siteStays } from './heritageWrites.js';
import { statedTime } from './subset/standing.js';
import { bestStatements, isNoValue, itemOf } from './subset/values.js';
import type { CompactStatement, CompactValue } from '../dumps/wikidata/compactEntity.js';

/** Wikidata's item for the List of World Heritage in Danger, verified 2026-11-18. */
export const DANGER_LIST_ITEM = 'Q222384';
/** Wikidata's item for World Heritage Site, the designation (`P1435`) a delisting ends. */
export const WORLD_HERITAGE_SITE_ITEM = 'Q9259';
/**
 * Wikidata's item for "part of UNESCO World Heritage Site", the designation
 * (`P1435`) of an item taken into another property, read on 2026-11-29: the
 * Burgess Shale (`Q852085`) states it from 1984, its `P361` the Canadian Rocky
 * Mountain Parks.
 */
export const PART_OF_SITE_ITEM = 'Q43113623';

/** One World Heritage designation of an item, as stated. */
export interface Designation {
  item: string;
  from: SourcedDate | null;
  /** Whether it states an end time: the site was struck off. */
  ended: boolean;
  /** Its end where it states one that can end it: the day the site was struck off. */
  until: SourcedDate | null;
}

/** What the subset states of the lists, by item, and which items name which site. */
export interface HeritageStatements {
  /** The site's own items (`P757` = `1150`) and its components' (`P757` = `208-001`), by the site's reference. */
  itemsBySite: Map<string, { own: string[]; components: string[] }>;
  stays: Map<string, HeritagePeriod[]>;
  designations: Map<string, Designation[]>;
  /** The items stating an open designation as part of a World Heritage Site (`P1435` = `Q43113623`). */
  partOfSite: Set<string>;
  /** The criteria (`P2614`) each of the sites' own items states, by item. */
  criteria: Map<string, HeritageCriterion[]>;
}

/** What the statements say of one site. */
export interface SiteHistory {
  stays: HeritagePeriod[];
  /** The latest end of the site's designation on its own items, or null where none states one. */
  listingEnd: SourcedDate | null;
  /** The criteria the site's own items state, together, or null where none states any. */
  criteria: HeritageCriterion[] | null;
}

/**
 * Wikidata's items for UNESCO's ten criteria (`P2614`), each beside the label
 * it carries, checked with one wbgetentities call on 2026-11-29: Q23038986
 * and Q23038988 are both labelled "(x)", so (x) has two.
 */
const CRITERION_ITEMS: Readonly<Record<string, HeritageCriterion>> = {
  Q23038972: '(i)', Q23038976: '(ii)', Q23038977: '(iii)', Q23038978: '(iv)', Q23038979: '(v)',
  Q23038980: '(vi)', Q23038981: '(vii)', Q23038983: '(viii)', Q23038985: '(ix)', Q23038986: '(x)', Q23038988: '(x)',
};

/**
 * The criteria an item states at its best rank, a set in the List's order, or
 * null for none. A statement the subset keeps with no rank key is normal
 * (`bestStatements`), the shape nearly every one of them has.
 */
export const criteriaOf = (statements: CompactStatement[] | undefined): HeritageCriterion[] | null =>
  criteriaSet(bestStatements(statements).flatMap((s) => CRITERION_ITEMS[itemOf(s.value) ?? ''] ?? []));

type Qualifiers = Record<string, unknown[]> | null;

/** A qualifier's time as a date, to the day, month or year it is stated to; anything coarser says nothing here. */
function dateOf(qualifiers: Qualifiers, property: 'P580' | 'P582', statement: string, pick: 'first' | 'last'): SourcedDate | null {
  const dates = (qualifiers?.[property] ?? []).flatMap((value) => {
    const time = value as { time?: string; precision?: number } | null;
    const stated = statedTime(time?.time, time?.precision);
    if (!stated || stated.precision < 9) return [];
    return [{
      year: stated.year, month: stated.precision >= 10 ? stated.month : null, day: stated.precision >= 11 ? stated.day : null,
      span: null, circa: false, property, statement,
    } satisfies SourcedDate];
  });
  const sorted = dates.sort((a, b) => periodOf(a).first - periodOf(b).first);
  return (pick === 'first' ? sorted[0] : sorted.at(-1)) ?? null;
}

/** Whether `until` may end a period begun at `from`: not before it, and not on a day still ahead. */
function endsAfter(from: SourcedDate | null, until: SourcedDate | null): boolean {
  if (!until) return false;
  const today = latestDayOnEarth(new Date());
  if (periodOf(until).first > periodOf({ ...today, span: null, circa: false }).first) return false;
  return !from || periodOf(until).last >= periodOf(from).first;
}

/**
 * A stay as one statement dates it. An end before the start, a typing slip
 * the schema would refuse, ends the stay at a date not known; an end still
 * ahead says the stay goes on.
 */
export function statedStay(from: SourcedDate | null, until: SourcedDate | null, endStated = false): HeritagePeriod {
  if (!until) return { from, ended: endStated, until: null };
  if (endsAfter(from, until)) return { from, ended: true, until };
  return { from, ended: from !== null && periodOf(until).last < periodOf(from).first, until: null };
}

const push = <V>(map: Map<string, V[]>, key: string, value: V) => map.set(key, [...map.get(key) ?? [], value]);

/**
 * File an item under the site its reference names: the site's number, whatever
 * the list made of it since — `166rev` and `292bis` are the property
 * renumbered, `1142-01bis` one of its components.
 */
function fileReference(statements: HeritageStatements, item: string, value: string): void {
  const [head, ...component] = value.trim().split('-');
  const site = /^(\d+)[a-z]*$/i.exec(head)?.[1];
  if (!site || component.some((part) => part === '')) return;
  const entry = statements.itemsBySite.get(site) ?? { own: [], components: [] };
  (component.length > 0 ? entry.components : entry.own).push(item);
  statements.itemsBySite.set(site, entry);
}

/** Read the statements, or null where the subset holds none. */
export async function readHeritageStatements(): Promise<HeritageStatements | null> {
  const claims = await pool.query<{ subject: string; property: string; statement_id: string; value: string | null; value_item: string | null; qualifiers: Qualifiers }>(
    `SELECT c.subject, c.property, c.statement_id, c.value #>> '{}' AS value, c.value_item, c.qualifiers
       FROM wikidata_claims c
      WHERE c.rank >= 0
        AND ((c.property = 'P757' AND jsonb_typeof(c.value) = 'string')
          OR (c.property = 'P793' AND c.value_item = $1)
          OR (c.property = 'P1435' AND c.value_item IN ($2, $3)))`,
    [DANGER_LIST_ITEM, WORLD_HERITAGE_SITE_ITEM, PART_OF_SITE_ITEM],
  );
  if (claims.rows.length === 0) return null;
  const statements: HeritageStatements = {
    itemsBySite: new Map(), stays: new Map(), designations: new Map(), partOfSite: new Set(), criteria: new Map(),
  };
  for (const row of claims.rows) {
    if (row.property === 'P757' && row.value) fileReference(statements, row.subject, row.value);
    else if (row.property === 'P793') {
      const from = dateOf(row.qualifiers, 'P580', row.statement_id, 'first');
      // An end stated as "some value" ended the stay on a day not known.
      const endStated = (row.qualifiers?.P582 ?? []).some((value) => !isNoValue(value as CompactValue));
      push(statements.stays, row.subject, statedStay(from, dateOf(row.qualifiers, 'P582', row.statement_id, 'last'), endStated));
    } else if (row.property === 'P1435') {
      // Dated as a stay is: an end still ahead leaves the designation open.
      const from = dateOf(row.qualifiers, 'P580', row.statement_id, 'first');
      const endStated = (row.qualifiers?.P582 ?? []).some((value) => !isNoValue(value as CompactValue));
      const designation = statedStay(from, dateOf(row.qualifiers, 'P582', row.statement_id, 'last'), endStated);
      if (row.value_item !== PART_OF_SITE_ITEM) push(statements.designations, row.subject, { item: row.subject, ...designation });
      else if (!designation.ended) statements.partOfSite.add(row.subject);
    }
  }
  // The criteria are in the entities only: wikidata_claims holds no P2614 row,
  // and reading the one property out of each entity needs no re-derive.
  const own = [...new Set([...statements.itemsBySite.values()].flatMap((items) => items.own))];
  const criteria = await pool.query<{ id: string; p2614: CompactStatement[] | null }>(
    `SELECT id, entity->'claims'->'P2614' AS p2614 FROM wikidata_entities WHERE id = ANY($1::text[])`, [own],
  );
  for (const row of criteria.rows) {
    const stated = criteriaOf(row.p2614 ?? undefined);
    if (stated) statements.criteria.set(row.id, stated);
  }
  return statements;
}

/** The day a site's World Heritage designation ended, as an item states it: what a curator's former card offers. */
export interface ListingEndOffer {
  year: number;
  month: number | null;
  day: number | null;
  /** The item whose designation states it: Liverpool's `Q2021552`. */
  item: string;
}

/**
 * The end of each site's World Heritage designation where an item naming the
 * site's own reference states one, by reference: Liverpool's 21 July 2021. A
 * subset that is not built answers none.
 */
export async function listingEndsOf(sites: readonly string[]): Promise<Map<string, ListingEndOffer>> {
  if (sites.length === 0) return new Map();
  const rows = (await pool.query<{ site: string; item: string; statement_id: string; qualifiers: Qualifiers }>(
    `SELECT n.site, c.subject AS item, c.statement_id, c.qualifiers
       FROM (SELECT subject, substring(value #>> '{}' FROM '^([0-9]+)[a-z]*$') AS site
               FROM wikidata_claims WHERE property = 'P757' AND rank >= 0 AND jsonb_typeof(value) = 'string') n
       JOIN wikidata_claims c ON c.subject = n.subject AND c.property = 'P1435' AND c.value_item = $2 AND c.rank >= 0
      WHERE n.site = ANY($1::text[])`,
    [sites, WORLD_HERITAGE_SITE_ITEM],
  )).rows;
  const offers = new Map<string, ListingEndOffer>();
  for (const row of rows) {
    const until = dateOf(row.qualifiers, 'P582', row.statement_id, 'last');
    const from = dateOf(row.qualifiers, 'P580', row.statement_id, 'first');
    const held = offers.get(row.site);
    if (!until || !endsAfter(from, until) || (held && periodOf({ ...held, span: null, circa: false }).last >= periodOf(until).last)) continue;
    offers.set(row.site, { year: until.year, month: until.month, day: until.day, item: row.item });
  }
  return offers;
}

/** The latest of the dates, by the last day each may be; null for none. */
const latestOf = (dates: readonly SourcedDate[]): SourcedDate | null =>
  dates.reduce<SourcedDate | null>((latest, date) => (!latest || periodOf(date).last > periodOf(latest).last ? date : latest), null);

/** What the statements say of one site, by its reference: its stays over all its items (`siteStays`), its delisting over its own. */
export function historyOfSite(statements: HeritageStatements, site: string): SiteHistory {
  const items = statements.itemsBySite.get(site) ?? { own: [], components: [] };
  const all = [...new Set([...items.own, ...items.components])];
  return {
    stays: siteStays(all.flatMap((item) => statements.stays.get(item) ?? [])),
    listingEnd: latestOf(items.own.flatMap((item) => (statements.designations.get(item) ?? []).flatMap((d) => (d.until ? [d.until] : [])))),
    // Auschwitz Birkenau's two items, Q7341 and Q819729, each state (vi).
    criteria: criteriaSet(items.own.flatMap((item) => statements.criteria.get(item) ?? [])),
  };
}
