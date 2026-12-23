/**
 * A World Heritage run's components, resolved to their Wikidata items (#1269).
 *
 * A component of a serial site is a line of its list with a name, a
 * coordinate and its UNESCO reference, held as its record in the site
 * (ADR-0198); Wikidata records many components as items of their own,
 * carrying that reference as their World Heritage Site ID (P757). The run
 * records the item on the line's record, site by site (`resolveComponents`,
 * `writeLineItems`), and keeps a count for its own log: how many components of
 * each site resolved, which references more than one item carries, and which
 * lines' number is on an item that is not theirs (`componentNumbers.ts`), read where
 * an admin reads the run. What a part holds by such a number is taken back
 * first (`releaseNumberItems`). What the item says about the component — its
 * picture, its description and its article — becomes its part's own
 * (#1270, #1963, `writeComponentContents`).
 */

import { pool } from '../../db/index.js';
import { refusedItemsSql } from '../../db/componentItemRefusal.js';
import { MEMBERSHIPS, componentRecordSql } from '../../db/membership.js';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import type { ImageCredit } from './imageCredit.js';
import { readLines, writeLineItems } from './componentLineWriter.js';
import { writeComponentContents } from './componentContentWriter.js';
import { releaseNumberItems } from './componentItemRelease.js';
import type { ComponentItemsReport } from './syncUtils.js';
import type { ContentItemChange } from './types.js';
import {
  componentCandidates, componentContents, resolveComponents, resolvedComponents, type ComponentResolution,
  type WorldHeritageIndex,
} from './unescoWikidata.js';
import type { WikidataLine } from './unescoWikidataComponents.js';

/** The part of a processed site this reads: its list's lines. */
interface SiteComponents {
  locations: ReadonlyArray<{ name: string | null; externalRef: string; lon: number; lat: number }>;
}

/** What recording a site's components changed or held, and the parts whose item was taken back. */
export interface ComponentsRecorded {
  changed: ContentItemChange[];
  released: number[];
}

/** The run's record of its components' items, as it accumulates. */
export function newComponentReport(): ComponentItemsReport {
  return { resolved: 0, total: 0, failedSites: 0, ambiguous: [], notBelieved: [], unresolvedSites: [] };
}

/** The sites listed with components left without an item: the fifty that left most. */
const UNRESOLVED_SITES_LISTED = 50;

export function finishComponentReport(report: ComponentItemsReport): ComponentItemsReport {
  const unresolvedSites = [...report.unresolvedSites]
    .sort((a, b) => (b.total - b.resolved) - (a.total - a.resolved) || a.name.localeCompare(b.name))
    .slice(0, UNRESOLVED_SITES_LISTED);
  return { ...report, unresolvedSites };
}

/**
 * The component pictures this run is about to write that no place holds a
 * credit for yet (#1270): the run asks Commons about those only, beside the
 * sites' own pictures, and a part receiving one of the others takes the
 * credit a place already holds for that file (`writeComponentContents`). Each
 * site's components are read under every number its references carry
 * (`componentCandidates`), as the run resolves them.
 */
export async function componentPicturesToCredit(
  facts: WorldHeritageIndex,
  sites: ReadonlyArray<{ site: string | number; refs: readonly string[] }>,
): Promise<string[]> {
  const offered = new Set<string>();
  for (const { site, refs } of sites) {
    for (const candidate of componentCandidates(facts, String(site), refs)) {
      if (candidate.image && !candidate.deprecated && isCommonsPictureUrl(candidate.image)) offered.add(candidate.image);
    }
  }
  if (offered.size === 0) return [];
  // A part's picture and its credit are its own row's (ADR-0156 decision 3).
  const credited = await pool.query<{ image_url: string }>(
    `SELECT DISTINCT image_url FROM experiences
      WHERE image_url = ANY($1::text[]) AND metadata ? 'imageCredit'`,
    [[...offered]],
  );
  for (const row of credited.rows) offered.delete(row.image_url);
  return [...offered];
}

/**
 * The site's lines, each with the items refused for its component
 * (`componentItemRefusal.ts`): a refusal is about one line, and the list gives
 * some references to two, so a line's record is found by its position too.
 */
async function withRefusals<L extends { ref: string; ordinal: number }>(
  siteId: number, lines: readonly L[],
): Promise<Array<L & { refused?: string[] }>> {
  const { rows } = await pool.query<{ ref: string; ordinal: number | null; items: string[] }>(
    `SELECT lower(rec.external_id) AS ref, rec.listing_ordinal AS ordinal, ${refusedItemsSql('rec.experience_id')} AS items
       FROM ${MEMBERSHIPS} rec WHERE rec.whole_id = $1 AND ${componentRecordSql('rec')}`,
    [siteId],
  );
  const refusing = rows.filter(row => row.items.length > 0);
  return lines.map(line => {
    const refused = refusing
      .filter(row => row.ref === line.ref.toLowerCase() && (row.ordinal === null || row.ordinal === line.ordinal))
      .flatMap(row => row.items);
    return refused.length > 0 ? { ...line, refused } : line;
  });
}

/**
 * Resolve a site's components to their Wikidata items and record them on the
 * lines' records (#1269), counting what resolved for the run's log, then write
 * what each item says about its component — picture, credit, subtitle, article —
 * on its part (#1270, ADR-0156). Answers what that write changed or held, for the run's
 * contents record. A site the list gives no component has nothing to resolve.
 * The lines are numbered as their records are (`readLines`), after
 * `writeComponentLines` wrote them.
 */
export async function resolveSiteComponents(
  facts: WorldHeritageIndex,
  record: { id_no: number | string; name_en?: string | null },
  processed: SiteComponents,
  experienceId: number,
  report: ComponentItemsReport,
  run: { sourceId: number; syncLogId: number | null },
  credits: ReadonlyMap<string, ImageCredit>,
): Promise<ComponentsRecorded> {
  const lines = readLines(processed.locations.map(({ name, externalRef: ref, lon, lat }) => ({ name, ref, lon, lat })));
  if (lines.length === 0) return { changed: [], released: [] };
  const resolution = resolveComponents(facts, String(record.id_no), await withRefusals(experienceId, lines));
  return recordResolution(facts, record, resolution, experienceId, report, run, credits);
}

/**
 * Record the items of the lines a site took from Wikidata where the List gives
 * it none (#3078), and what the World Heritage index says of them, as
 * `resolveSiteComponents` does for the List's lines.
 */
export function recordWikidataComponents(
  facts: WorldHeritageIndex,
  record: { id_no: number | string; name_en?: string | null },
  lines: readonly WikidataLine[],
  experienceId: number,
  report: ComponentItemsReport,
  run: { sourceId: number; syncLogId: number | null },
  credits: ReadonlyMap<string, ImageCredit>,
): Promise<ComponentsRecorded> {
  if (lines.length === 0) return Promise.resolve({ changed: [], released: [] });
  return recordResolution(facts, record, wikidataLinesResolution(lines), experienceId, report, run, credits);
}

/**
 * The lines a site took from Wikidata, as a resolution: a line carrying one
 * item resolves to it; one several items carry is ambiguous and resolves to
 * none, as a reference several items carry does (`resolveComponents`). Each
 * line was read off its item, so no line can hold another's.
 */
export function wikidataLinesResolution(lines: readonly WikidataLine[]): ComponentResolution {
  return {
    items: lines.map(line => ({ ref: line.ref, item: line.items.length === 1 ? line.items[0] : null })),
    points: lines.length,
    resolved: lines.filter(line => line.items.length === 1).length,
    ambiguous: lines.filter(line => line.items.length > 1).map(line => ({ ref: line.ref, items: [...line.items].sort() })),
    notBelieved: [],
  };
}

/**
 * Record a site's resolved components (#1269) and what their items say of
 * them (#1270), counting the resolution on the run's report. A component
 * whose item the World Heritage index does not hold — a line read from
 * Wikidata by its inventory code, which carries no World Heritage id — is
 * given its item and no contents: the run has not read them.
 */
async function recordResolution(
  facts: WorldHeritageIndex,
  record: { id_no: number | string; name_en?: string | null },
  resolution: ComponentResolution,
  experienceId: number,
  report: ComponentItemsReport,
  run: { sourceId: number; syncLogId: number | null },
  credits: ReadonlyMap<string, ImageCredit>,
): Promise<ComponentsRecorded> {
  const site = String(record.id_no);
  const known = resolvedComponents(resolution);
  const indexed = new Set(componentCandidates(facts, site, known.map(one => one.ref)).map(candidate => candidate.item?.split('/').pop()));
  const recorded: ComponentsRecorded = { changed: [], released: [] };
  try {
    const taken = await releaseNumberItems(experienceId, resolution.notBelieved, run);
    recorded.released = taken.parts;
    recorded.changed = taken.changed;
    await writeLineItems(experienceId, known);
    const described = known.filter(one => indexed.has(one.item));
    const written = await writeComponentContents(experienceId, componentContents(facts, site, described).map(one => ({
      ref: one.ref,
      ordinal: one.ordinal,
      item: one.item,
      imageUrl: one.image,
      imageCredit: (one.image && credits.get(one.image)) || null,
      subtitle: one.description,
      articleUrl: one.article,
    })), run);
    recorded.changed = [...taken.changed, ...written];
  } catch (error) {
    // The site and its lines are written already; a side record that failed
    // is counted on the report and the site is not turned into an error.
    console.error('[UNESCO Sync] Could not record the components of site %s:', site, error);
    report.failedSites += 1;
    return recorded;
  }
  report.total += resolution.points;
  report.resolved += resolution.resolved;
  report.ambiguous.push(...resolution.ambiguous.map(one => ({ site, ...one })));
  report.notBelieved?.push(...resolution.notBelieved.map(({ ref, name, item, label, refused }) => (
    { site, ref, name, item, label, ...(refused ? { refused } : {}) })));
  if (resolution.resolved < resolution.points) {
    report.unresolvedSites.push({
      site, name: record.name_en || `Site ${site}`, resolved: resolution.resolved, total: resolution.points,
    });
  }
  return recorded;
}
