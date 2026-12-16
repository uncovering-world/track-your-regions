/**
 * WorldView Importer
 *
 * Creates a WorldView + region hierarchy from an import JSON tree.
 * Each region's import state is written to region_import_state and its map candidates to
 * region_map_images.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { beginRegionTransaction, ensureChildRegion, type RegionTx } from '../../db/regionWriter.js';
import type { ImportTreeNode, ImportProgress } from './types.js';

/** Count total nodes in a tree (for progress tracking) */
function countNodes(node: ImportTreeNode): number {
  let count = 1;
  for (const child of node.children) {
    count += countNodes(child);
  }
  return count;
}

/** Count leaf nodes (no children) */
function countLeaves(node: ImportTreeNode): number {
  if (node.children.length === 0) return 1;
  let count = 0;
  for (const child of node.children) {
    count += countLeaves(child);
  }
  return count;
}

/**
 * Whether any node in the tree carries a sourceUrl. A source built from
 * articles (e.g. an item-list extractor) has pages; a source read straight
 * from a structured table (e.g. the administrative base layer) never does.
 * Computed once per import so the grouping heuristic below can tell "no page
 * because this node was grouped" from "no page because this source has none."
 */
function treeHasSourcePages(node: ImportTreeNode): boolean {
  if (node.sourceUrl) return true;
  return node.children.some(treeHasSourcePages);
}

/**
 * Hierarchy-review warnings for a node: any extractor-supplied warnings, plus —
 * only for a tree that has source pages at all — a flag for grouping nodes (no
 * source page but with children — parsed from an item list) that an admin
 * should review. A source with no pages by construction would otherwise flag
 * every parent node, which is not a parsing ambiguity but the source's normal
 * shape. Feeds region_import_state.hierarchy_warnings. Source-neutral wording:
 * importTree is source-agnostic (wikivoyage, osm, base layer, ...).
 */
function hierarchyWarningsFor(node: ImportTreeNode, hasSourcePages: boolean): string[] {
  const warnings = [...(node.warnings ?? [])];
  if (hasSourcePages && !node.sourceUrl && node.children.length > 0) {
    warnings.push('Grouping: no source page (parsed from item list)');
  }
  return warnings;
}

/**
 * Merge a reused (duplicate-sibling) node's warnings into its existing
 * region_import_state row, de-duplicated. The #378 dedup path skips inserting a
 * new row for a duplicate, so without this a warning carried only by the later
 * duplicate (e.g. it is the occurrence that brings children) would be lost.
 */
async function mergeHierarchyWarnings(
  client: Pick<PoolClient, 'query'>,
  regionId: number,
  node: ImportTreeNode,
  hasSourcePages: boolean,
): Promise<void> {
  const warnings = hierarchyWarningsFor(node, hasSourcePages);
  if (warnings.length === 0) return;
  await client.query(
    `UPDATE region_import_state
     SET hierarchy_warnings = ARRAY(
       SELECT DISTINCT e FROM unnest(COALESCE(hierarchy_warnings, '{}'::text[]) || $2::text[]) AS e
     )
     WHERE region_id = $1`,
    [regionId, warnings],
  );
}

/** Options for importTree controlling source metadata */
export interface ImportTreeOptions {
  sourceType?: string;   // default: 'imported'
  source?: string;       // default: 'File upload'
  description?: string;  // default: auto-generated from region count
  sourceDumpDate?: string;  // YYYY-MM-DD of the English Wikivoyage copy the tree was read from (#2089)
  /**
   * Whose work the tree is and its licence, where the licence asks for a
   * credit (`@tyr/shared/viewCredits`, ADR-0248). The view it makes is an
   * adaptation of it: reviewed, regrouped and drawn from divisions.
   */
  credit?: { credit: string; licence: string };
}

/**
 * Import a JSON tree into a new WorldView.
 *
 * Creates:
 * - A new world_view with the specified source_type
 * - An import_runs record to track the import
 * - Regions for every node in the tree (hierarchical via parent_region_id)
 * - region_import_state rows with sourceUrl and regionMapUrl
 * - region_map_images rows for map image candidates
 *
 * Skips the root "World" node — its children become root regions.
 */
export async function importTree(
  tree: ImportTreeNode,
  worldViewName: string,
  progress: ImportProgress,
  options: ImportTreeOptions = {},
): Promise<number> {
  const sourceType = options.sourceType ?? 'imported';
  const source = options.source ?? 'File upload';
  // Count totals (subtract 1 for the skipped root)
  progress.totalRegions = countNodes(tree) - 1;
  progress.statusMessage = `Creating WorldView with ${progress.totalRegions} regions...`;

  const leafCount = countLeaves(tree);
  const hasSourcePages = treeHasSourcePages(tree);
  console.log(`[WV Importer] Tree stats: ${progress.totalRegions} total regions, ${leafCount} leaves, ${tree.children.length} root children`);

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    const tx = await beginRegionTransaction(client);

    // Create the WorldView
    const description = options.description ??
      `Imported region hierarchy (${progress.totalRegions} regions)`;
    const wvResult = await client.query(
      `INSERT INTO world_views (name, source, source_type, description, source_credit, source_licence, source_adapted)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [worldViewName, source, sourceType, description,
        options.credit?.credit ?? null, options.credit?.licence ?? null, options.credit !== undefined],
    );
    const worldViewId = wvResult.rows[0].id as number;
    progress.worldViewId = worldViewId;
    console.log(`[WV Importer] Created WorldView id=${worldViewId}, name="${worldViewName}"`);

    // Create import run record
    const importRunResult = await client.query(
      `INSERT INTO import_runs (world_view_id, source_type, status, source_dump_date)
       VALUES ($1, $2, 'running', $3) RETURNING id`,
      [worldViewId, sourceType, options.sourceDumpDate ?? null],
    );
    const importRunId = importRunResult.rows[0].id as number;
    console.log(`[WV Importer] Created import_run id=${importRunId}`);

    // Walk tree recursively, creating regions
    // Skip root node — its children become root-level regions
    for (const child of tree.children) {
      if (progress.cancel) {
        await client.query('ROLLBACK');
        progress.status = 'cancelled';
        progress.statusMessage = 'Import cancelled';
        return worldViewId;
      }
      await insertRegion(tx, child, worldViewId, null, importRunId, progress, hasSourcePages);
    }

    // Update import run status (matching will be performed later; do not mark as completed yet)
    await client.query(
      `UPDATE import_runs SET status = 'matching',
       stats = $2::jsonb WHERE id = $1`,
      [importRunId, JSON.stringify({ totalRegions: progress.createdRegions, leaves: leafCount })],
    );

    await client.query('COMMIT');
    console.log(`[WV Importer] Transaction committed: ${progress.createdRegions} regions`);
    return worldViewId;
  } catch (err) {
    console.error(`[WV Importer] Transaction rolled back:`, err);
    unusable = await rollbackQuietly(client);
    throw err;
  } finally {
    client.release(unusable);
  }
}

/**
 * Insert a region node and recurse into its subtree under `parentRegionId`.
 *
 * Find-or-create: a duplicate sibling name reuses the existing region and merges
 * this node's subtree under it, rather than violating the
 * `idx_regions_unique_subregion_name` unique index and rolling back the whole
 * import (the extractor can emit the same sibling twice — see #378, which moved
 * the find-or-create path to ON CONFLICT but missed this one). Only freshly
 * created regions get a `region_import_state` row and advance the progress
 * counter; root rows (NULL parent) are exempt from the partial index, so
 * duplicate root names still insert.
 *
 * `hasSourcePages` is the tree-wide decision from `importTree` (or, in tests,
 * supplied directly): whether the grouping warning in `hierarchyWarningsFor`
 * applies at all for this import.
 */
export async function insertRegion(
  client: RegionTx,
  node: ImportTreeNode,
  worldViewId: number,
  parentRegionId: number | null,
  importRunId: number,
  progress: ImportProgress,
  hasSourcePages: boolean,
): Promise<void> {
  if (progress.cancel) return;

  const { id: regionId, inserted } = await ensureChildRegion(client, {
    worldViewId, parentRegionId, name: node.name, color: null,
  });

  if (inserted) {
    const sourceUrl = node.sourceUrl ?? null;

    // Insert region_import_state (hierarchy_warnings flags grouping nodes for review)
    await client.query(
      `INSERT INTO region_import_state (region_id, import_run_id, source_url, source_external_id, region_map_url, hierarchy_warnings)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [regionId, importRunId, sourceUrl, node.wikidataId || null, node.regionMapUrl || null, hierarchyWarningsFor(node, hasSourcePages)],
    );

    // Insert map image candidates. The region's own map is one of them even
    // where a file's tree does not list it: a map is drawn with its credit,
    // and the credits are held on these rows (#2087).
    const candidates = new Set(node.mapImageCandidates ?? []);
    if (node.regionMapUrl) candidates.add(node.regionMapUrl);
    for (const imageUrl of candidates) {
      await client.query(
        `INSERT INTO region_map_images (region_id, image_url) VALUES ($1, $2)`,
        [regionId, imageUrl],
      );
    }

    progress.createdRegions++;
    if (progress.createdRegions % 500 === 0) {
      console.log(`[WV Importer] Progress: ${progress.createdRegions}/${progress.totalRegions} regions created`);
    }
    if (progress.createdRegions % 100 === 0) {
      progress.statusMessage = `Creating regions... ${progress.createdRegions}/${progress.totalRegions}`;
    }
  } else {
    console.warn(
      `[WV Importer] Duplicate sibling "${node.name}" under parent ${parentRegionId} — reusing region ${regionId} and merging its subtree.`,
    );
    // Don't lose warnings carried only by this duplicate occurrence.
    await mergeHierarchyWarnings(client, regionId, node, hasSourcePages);
  }

  // Recurse into children (merging a duplicate's subtree under the reused region)
  for (const child of node.children) {
    if (progress.cancel) return;
    await insertRegion(client, child, worldViewId, regionId, importRunId, progress, hasSourcePages);
  }
}
