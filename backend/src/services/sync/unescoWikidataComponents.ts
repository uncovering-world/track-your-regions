/**
 * The components of a World Heritage site the List gives no component list,
 * read from Wikidata (#3078). The List gives the Routes of Santiago de
 * Compostela in France (868) and the Funerary and memory sites of the First
 * World War (1567) neither a point nor a line, so the run asks Wikidata which
 * items are the site's components and writes them as the site's list lines,
 * as it writes the List's (`writeComponentLines`).
 *
 * **A component is an item Wikidata marks as one**, never an item that only
 * names the site as what it is part of (`P361`), which Wikidata uses loosely:
 * among the 81 items naming 868 are the Via Tolosana and the Guéthary
 * watchtower, which are no components. Two marks, measured on the subset of
 * 2026-12-16:
 *
 * 1. a World Heritage Site ID (`P757`) that is the site's id with a component
 *    suffix, `868-017`, under any inscription variant: the line's reference is
 *    that value, the List's own scheme. 75 of 868's 78 components carry one;
 * 2. else a heritage designation (`P1435`) whose qualifier `P361` names the
 *    site's item, or a World Heritage designation (`Q9259`, or `Q43113623`,
 *    *part of a World Heritage Site*) on an item that is part of the site,
 *    carrying the inventory code (`P217`): the reference is the site's id and
 *    the code, `1567-FL08`. 1567's 167 coded items carry 138 codes, against
 *    the List's 139; the Langemark German war cemetery states its `FL06` under
 *    `Q43113623`.
 *
 * An item a designation marks as the site's without a reference or a code
 * (868's Vézelay Abbey and Mont-Saint-Michel, World Heritage sites of their
 * own) is still a component: its line's reference is the site's id and the
 * item, `868-Q217452`, and the item is the line's, so a place of the catalogue
 * holding it joins through it. Should the List publish the component later,
 * its line pairs with this record by name. An item that only names the site by
 * `P361`, and one with no coordinate, make no line: the run logs them, and
 * adding them is a curator's (*Add a part*).
 *
 * **Several items under one reference are one component** (`FL08` is Tyne Cot
 * Cemetery and the Tyne Cot Memorial): one line, named for all of them
 * ("Tyne Cot Cemetery and Tyne Cot Memorial"), standing at the one of their
 * points nearest their centroid (`medoidOf`, ADR-0095), with no item of its
 * own, since choosing one would be guessing (`resolveComponents`' rule).
 *
 * **An item is named** by its English label, else by the designation's
 * official name (`P1448`), whose footnote asterisks are dropped, else by its
 * label in another language of the label chain: 868's official names leave out
 * the town ("Abbaye" for Saint-Sever Abbey, "cathédrale Notre-Dame*" for Amiens
 * Cathedral), which tells a traveller less than an English label does.
 *
 * **A reference is kept only where the schema takes it** (`whc-component` in
 * `@tyr/shared/identifiers`), one an item: a Wikidata value written another way
 * (`868-001-a`, a code `FL 08` or `SO09-1`) makes no line, and its item is
 * logged as `unfit-reference` for a curator, so one bad value never fails the
 * site's write. A component id with a blank for the dash (`1567 017`) is read
 * as `1567-017`, and a code stated with the site's number already
 * (`1567-FL08`) without it; an item stating its id under two inscriptions
 * (`868-017`, `868bis-017`) makes one line, under the site's own number. A point is one on the globe (`onTheGlobe`), never Null
 * Island. A read that gives a site fewer than two lines writes nothing
 * (`single-line`): a site of one line is its own record, which no curator's
 * queue reaches, so a held line could never be read.
 *
 * Read through the run's door: the local subset where the door reads it
 * (`subsetSiteComponents`), else the live query service. Wikidata's data is
 * CC0, so a line read from it owes no credit.
 */

import { capitalizedName } from '@tyr/shared/labels';
import { SOURCE_ID_SHAPES } from '@tyr/shared/identifiers';
import { medoidOf, onTheGlobe } from './anchorPoint.js';
import type { ComponentLine } from './componentLineWriter.js';
import { readsSubset } from './subset/reader.js';
import { subsetSiteComponents } from './subset/worldHeritageComponents.js';
import { values, type SparqlFn } from './wikidataQueries.js';
import { extractQid, isQid, LABEL_LANGS, parseWktPoint, preferredCoordinate } from './wikidataUtils.js';
import { parseWhcRef } from './unescoWikidata.js';
import { PART_OF_SITE_ITEM, WORLD_HERITAGE_SITE_ITEM } from './heritageStatements.js';

/** One item that names a site, with every mark it carries, as either door reads it. */
export interface SiteComponentItem {
  item: string;
  /** Its World Heritage Site IDs (`P757`) of the site, every statement but a deprecated one. */
  whcIds: string[];
  /** The inventory codes (`P217`) of its standing designations that name it a component. */
  codes: string[];
  /** Whether a standing designation names it the site's (`P1435` qualified `P361`), coded or not. */
  designated: boolean;
  /** Whether it states it is part (`P361`) of the site's item. */
  partOf: boolean;
  /** Its coordinates on the Earth at their best rank, as WKT. */
  coordinates: string[];
  /** Its English label. */
  label: string | null;
  /** Its label in the first other language of the label chain that has one. */
  otherLabel: string | null;
  /** Its designation's official names (`P1448`). */
  officialNames: string[];
}

/** A line of the site read from Wikidata: a list line, and the items it stands for. */
export interface WikidataLine extends ComponentLine {
  /** The items carrying its reference, in item order. */
  items: string[];
}

/** Why an item that names the site makes no line. */
export type UnlinedReason = 'part-of-only' | 'no-coordinate' | 'unfit-reference';

export interface SiteComponentLines {
  lines: WikidataLine[];
  unlined: Array<{ item: string; name: string | null; why: UnlinedReason }>;
}

/** An item id's number, for ordering: Q217452 before Q1739604. */
const itemNumber = (item: string): number => Number(item.slice(1));
const byItem = (a: string, b: string): number => itemNumber(a) - itemNumber(b) || a.localeCompare(b);

/** An item's name: its English label, else its official name without footnote marks, else another label, else none. */
function nameOf(read: SiteComponentItem): string | null {
  const official = [...read.officialNames]
    .map(name => name.replace(/\*+/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .sort()[0] ?? null;
  const name = read.label?.trim() || official || read.otherLabel?.trim();
  return name ? capitalizedName(name) : null;
}

/** Names joined as a person lists them: "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A reference as compared: case and runs of blanks folded. */
const refKey = (ref: string): string => ref.trim().toLowerCase().replace(/\s+/g, ' ');

/** Whether a reference carries an inscription's suffix on the site's number (`868bis-017`). */
const underAnInscription = (ref: string): boolean => (parseWhcRef(ref)?.variant ?? '') !== '';

/**
 * The one reference of `refs` an item's line takes, of those the schema
 * takes: one under the site's own number before one under an inscription's
 * suffix (`868-017` before `868bis-017`), else the first as compared, so
 * `868-001a` and `868-001A` are one; `unfit` where the schema takes none.
 */
function fitting(refs: readonly string[]): { ref: string | null; unfit: boolean } {
  const fit = refs.filter(ref => SOURCE_ID_SHAPES['whc-component'].test(ref))
    .sort((a, b) => Number(underAnInscription(a)) - Number(underAnInscription(b)) || refKey(a).localeCompare(refKey(b)));
  return { ref: fit[0] ?? null, unfit: fit.length === 0 && refs.length > 0 };
}

/**
 * The reference an item's marks give it within the site `site` (the List's
 * id, `868`): one of its component ids, else of its codes, else its item where
 * a designation marks it the site's; `unfit` where its marks give references
 * and the schema takes none of them. A component id written with a blank for
 * the dash, which the List's grammar reads alike (`1567 017`), is read as
 * `1567-017`, so the line it names is not taken for one the source dropped.
 */
function refsOf(site: string, read: SiteComponentItem): { ref: string | null; unfit: boolean } {
  const whc = read.whcIds.filter(value => {
    const ref = parseWhcRef(value);
    return ref !== null && ref.site === site && ref.part !== null;
  }).map(value => value.trim().replace(/^(\d+[a-z]*)\s+/i, '$1-'));
  if (whc.length > 0) return fitting(whc);
  const prefix = `${site}-`;
  const codes = read.codes.map(code => code.trim()).filter(Boolean)
    .map(code => (code.toLowerCase().startsWith(prefix) ? code.slice(prefix.length) : code));
  if (codes.length > 0) return fitting(codes.map(code => `${prefix}${code}`));
  return fitting(read.designated ? [`${prefix}${read.item}`] : []);
}

/**
 * The site's lines from what Wikidata states of the items naming it, by the
 * marks the module note gives, in the order of their references, and the items
 * that make none, with the reason.
 */
export function siteComponentLines(site: string, reads: readonly SiteComponentItem[]): SiteComponentLines {
  const byRef = new Map<string, { ref: string; reads: SiteComponentItem[] }>();
  const unlined: SiteComponentLines['unlined'] = [];
  for (const read of [...reads].sort((a, b) => byItem(a.item, b.item))) {
    const { ref, unfit } = refsOf(site, read);
    if (unfit) unlined.push({ item: read.item, name: nameOf(read), why: 'unfit-reference' });
    // An item carrying only the site's own id (its item, `868`) names no component.
    else if (ref === null && read.partOf) unlined.push({ item: read.item, name: nameOf(read), why: 'part-of-only' });
    if (ref !== null) {
      const group = byRef.get(refKey(ref)) ?? { ref, reads: [] };
      group.reads.push(read);
      byRef.set(refKey(ref), group);
    }
  }
  const lines: WikidataLine[] = [];
  for (const { ref, reads: group } of byRef.values()) {
    const line = lineOf(ref, group);
    if (line) lines.push(line);
    else unlined.push(...group.map(read => ({ item: read.item, name: nameOf(read), why: 'no-coordinate' as const })));
  }
  lines.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  return { lines, unlined };
}

/** The line of the items `group` under one reference, or null where none of them has a coordinate. */
function lineOf(ref: string, group: readonly SiteComponentItem[]): WikidataLine | null {
  const placed = group.flatMap((read) => {
    const wkt = preferredCoordinate(read.coordinates.filter(text => {
      const at = text.startsWith('<') ? null : parseWktPoint(text);
      return at !== null && onTheGlobe(at.lat, at.lon);
    }));
    const at = wkt ? parseWktPoint(wkt) : null;
    return at ? [at] : [];
  });
  if (placed.length === 0) return null;
  const at = medoidOf(placed);
  const names = [...new Set(group.map(nameOf).filter((name): name is string => name !== null))];
  return {
    ref, name: listed(names), lon: at.lon, lat: at.lat,
    item: group.length === 1 ? group[0].item : null, items: group.map(read => read.item),
  };
}

/** A site to ask about: its List id (`868`) and the items its id resolves to (`siteItems`). */
export interface SiteToRead {
  site: string;
  items: string[];
}

/**
 * The items naming each site, with their marks (`SiteComponentItem`), by the
 * site's id: from the local subset where `sparql` reads it, else from the live
 * query service, one question a site. A site with no item of its own is not
 * asked and has no entry: nothing can be read of it. Throws where the door
 * does not answer: the caller keeps what the site holds.
 */
export async function fetchSiteComponentItems(
  sparql: SparqlFn, sites: readonly SiteToRead[],
): Promise<Map<string, SiteComponentItem[]>> {
  const out = new Map<string, SiteComponentItem[]>();
  for (const site of sites) {
    const items = site.items.filter(isQid);
    // The site's id enters the live question's text: a List id is digits and nothing else.
    if (items.length === 0 || !LIST_ID.test(site.site)) continue;
    out.set(site.site, readsSubset(sparql)
      ? await subsetSiteComponents(site.site, items)
      : await liveSiteComponents(sparql, site.site, items));
  }
  return out;
}

/**
 * Each site's lines as Wikidata gives them (`siteComponentLines`), by the
 * site's id, logging the items that name a site and make no line; null where
 * Wikidata did not answer, which says nothing about the sites: the run then
 * writes none of their lines and every line they hold keeps its record and
 * its part. A cancelled run's error is the person's, and is thrown on.
 */
export async function readSiteComponentLines(
  sparql: SparqlFn, sites: readonly SiteToRead[], logPrefix: string, isCancelled: () => boolean,
): Promise<Map<string, WikidataLine[]> | null> {
  if (sites.length === 0) return new Map();
  let reads: Map<string, SiteComponentItem[]>;
  try {
    reads = await fetchSiteComponentItems(sparql, sites);
  } catch (error) {
    if (isCancelled()) throw error;
    const asked = sites.map(one => one.site).join(', ');
    console.warn(`${logPrefix} Wikidata did not answer for the components of ${asked}; their lines stay as they are: ${(error as Error).message}`);
    return null;
  }
  const out = new Map<string, WikidataLine[]>();
  for (const [site, read] of reads) {
    const { lines, unlined } = siteComponentLines(site, read);
    if (lines.length < 2) {
      console.log(`${logPrefix} Site ${site}: ${lines.length} of its components read from Wikidata, fewer than two (single-line): its lines stay as they are, and a curator adds the part`);
    } else {
      out.set(site, lines);
      console.log(`${logPrefix} Site ${site}: ${lines.length} components read from Wikidata`);
    }
    if (unlined.length > 0) {
      const named = unlined.map(one => (one.name ? `${one.name} (${one.item}, ${one.why})` : `${one.item} (${one.why})`)).join(', ');
      console.log(`${logPrefix} Site ${site}: ${unlined.length} items name the site and make no line, a curator's to add: ${named}`);
    }
  }
  return out;
}

/** A site's id on the List, as the questions read it: `868`, never a variant or a component. */
const LIST_ID = /^\d+$/;

/** The live twin of `subsetSiteComponents`: one row per mark, coordinate and official name of an item. */
async function liveSiteComponents(sparql: SparqlFn, site: string, siteItems: string[]): Promise<SiteComponentItem[]> {
  const rows = await sparql(`
    SELECT ?item ?whc ?code ?official ?designated ?partOf ?coord ?english ?itemLabel WHERE {
      VALUES ?site { ${values(siteItems)} }
      {
        ?item p:P757 ?w . ?w ps:P757 ?whc ; wikibase:rank ?wr .
        FILTER(?wr != wikibase:DeprecatedRank && STRSTARTS(STR(?whc), "${site}"))
      } UNION {
        ?item p:P1435 ?d . ?d pq:P361 ?site ; wikibase:rank ?dr .
        FILTER(?dr != wikibase:DeprecatedRank)
        FILTER NOT EXISTS { ?d pq:P582 ?ended }
        OPTIONAL { ?d pq:P217 ?code }
        OPTIONAL { ?d pq:P1448 ?official }
        BIND(true AS ?designated)
      } UNION {
        ?item wdt:P361 ?site .
        BIND(true AS ?partOf)
        OPTIONAL {
          VALUES ?designation { wd:${WORLD_HERITAGE_SITE_ITEM} wd:${PART_OF_SITE_ITEM} }
          ?item p:P1435 ?d . ?d ps:P1435 ?designation ; pq:P217 ?code ; wikibase:rank ?dr .
          FILTER(?dr != wikibase:DeprecatedRank)
          FILTER NOT EXISTS { ?d pq:P582 ?ended }
          OPTIONAL { ?d pq:P1448 ?official }
        }
      }
      OPTIONAL { ?item wdt:P625 ?coord }
      OPTIONAL { ?item rdfs:label ?english FILTER(LANG(?english) = "en") }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" . }
    }`);
  const byItem = new Map<string, SiteComponentItem>();
  for (const row of rows) {
    const item = extractQid(row.item?.value ?? '');
    if (!isQid(item)) continue;
    const read = byItem.get(item) ?? {
      item, whcIds: [], codes: [], designated: false, partOf: false, coordinates: [], label: null, otherLabel: null, officialNames: [],
    };
    if (row.english?.value) read.label = row.english.value;
    const label = row.itemLabel?.value ?? null;
    // The label service answers the item's id where it has no label in the chain.
    if (label && !isQid(label)) read.otherLabel = label;
    const add = (list: string[], value: string | undefined) => { if (value && !list.includes(value)) list.push(value); };
    add(read.whcIds, row.whc?.value);
    add(read.codes, row.code?.value);
    add(read.coordinates, row.coord?.value);
    add(read.officialNames, row.official?.value);
    if (row.designated?.value === 'true') read.designated = true;
    if (row.partOf?.value === 'true') read.partOf = true;
    byItem.set(item, read);
  }
  // A coded designation on a part of the site is a mark too, read in the third branch.
  for (const read of byItem.values()) if (read.codes.length > 0) read.designated = true;
  return [...byItem.values()];
}
