/**
 * A World Heritage run's components, resolved to their Wikidata items (#1269).
 *
 * A component of a serial site is a line of its list with a name, a
 * coordinate and its UNESCO reference, held as its record in the site
 * (ADR-0198); Wikidata records many components as items of their own,
 * carrying that reference as their World Heritage Site ID (P757). The run
 * records the item on the line's record, site by site (`resolveComponents`,
 * `writeLineItems`), and keeps a count for its own log: how many components of
 * each site resolved, and which references more than one item carries, read
 * where an admin reads the run. What the item says about the component — its
 * picture, its description and its English article — becomes its part's own
 * (#1270, #1963, `writeComponentContents`).
 */

import { pool } from '../../db/index.js';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import type { ImageCredit } from './imageCredit.js';
import { writeLineItems } from './componentLineWriter.js';
import { writeComponentContents } from './componentContentWriter.js';
import type { ComponentItemsReport } from './syncUtils.js';
import type { ContentItemChange } from './types.js';
import { componentContents, resolveComponents, resolvedComponents, type WorldHeritageIndex } from './unescoWikidata.js';

/** The part of a processed site this reads: its components' references. */
interface SiteComponents {
  locations: ReadonlyArray<{ externalRef: string | null }>;
}


/** The run's record of its components' items, as it accumulates. */
export function newComponentReport(): ComponentItemsReport {
  return { resolved: 0, total: 0, failedSites: 0, ambiguous: [], unresolvedSites: [] };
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
 * credit a place already holds for that file (`writeComponentContents`).
 */
export async function componentPicturesToCredit(
  facts: WorldHeritageIndex,
  sites: ReadonlyArray<string | number>,
): Promise<string[]> {
  const offered = new Set<string>();
  for (const site of sites) {
    for (const candidate of facts.bySite.get(String(site))?.component ?? []) {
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
 * Resolve a site's components to their Wikidata items and record them on the
 * lines' records (#1269), counting what resolved for the run's log, then write
 * what each item says about its component — picture, credit, subtitle, article —
 * on its part (#1270, ADR-0156). Answers what that write changed or held, for the run's
 * contents record. A site the list gives no component has nothing to resolve.
 */
export async function resolveSiteComponents(
  facts: WorldHeritageIndex,
  record: { id_no: number | string; name_en?: string | null },
  processed: SiteComponents,
  experienceId: number,
  report: ComponentItemsReport,
  run: { sourceId: number; syncLogId: number | null },
  credits: ReadonlyMap<string, ImageCredit>,
): Promise<ContentItemChange[]> {
  const refs = processed.locations.map(line => line.externalRef).filter((ref): ref is string => !!ref);
  if (refs.length === 0) return [];
  const site = String(record.id_no);
  const resolution = resolveComponents(facts, site, refs);
  const known = resolvedComponents(resolution);
  let changed: ContentItemChange[];
  try {
    await writeLineItems(experienceId, known);
    changed = await writeComponentContents(experienceId, componentContents(facts, site, known).map(one => ({
      ref: one.ref,
      imageUrl: one.image,
      imageCredit: (one.image && credits.get(one.image)) || null,
      subtitle: one.description,
      articleUrl: one.article,
    })), run);
  } catch (error) {
    // The site and its lines are written already; a side record that failed
    // is counted on the report and the site is not turned into an error.
    console.error('[UNESCO Sync] Could not record the components of site %s:', site, error);
    report.failedSites += 1;
    return [];
  }
  report.total += resolution.points;
  report.resolved += resolution.resolved;
  report.ambiguous.push(...resolution.ambiguous.map(one => ({ site, ...one })));
  if (resolution.resolved < resolution.points) {
    report.unresolvedSites.push({
      site, name: record.name_en || `Site ${site}`, resolved: resolution.resolved, total: resolution.points,
    });
  }
  return changed;
}
