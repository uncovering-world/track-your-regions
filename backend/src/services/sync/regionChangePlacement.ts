/**
 * A world view whose regions changed is placed again by itself (#494, ADR-0323).
 *
 * An outline written, redrawn or cleared, and a region made, moved under
 * another or deleted, mark their world view (`region_change_marks`,
 * `db/init/22-region-changes.sql`), and nothing is placed at that commit: a
 * member edit clears an outline that a computation, an hour later, writes back.
 * `placeChangedWorldViews` runs at boot and every few minutes
 * (`bootWriters.ts`) and places every place of a marked world view once its
 * outlines stand, by the admin's own rebuild (`assignExperiencesToRegions`),
 * which takes out the marks it saw. Until then the rows from before stand.
 *
 * What a marked world view still waits for is one answer (`placementWait`),
 * which the Region Assignment panel shows too: a region nobody computes holds
 * its world view back for good, and an admin has to be able to read that.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import type { PlacementWait } from '../../api/responses/admin.js';
import { COMPUTATION_ALIVE_FOR } from '../operationProgress.js';
import { assignExperiencesToRegions, isAssigning } from './regionAssignmentService.js';

/** How often the marked world views are looked at: the words "within 5 minutes" of the panel. */
export const REGION_CHANGES_EVERY_MS = 5 * 60 * 1000;

/**
 * How long a world view's regions stay as they are before it is placed: an
 * editor makes one change after another, and the rebuild shares every view's
 * tree, so the next edit would wait for all of it. In minutes, the panel's words.
 */
const QUIET_MINUTES = 2;

/** How many of the regions without an outline the panel names. */
const REGIONS_NAMED = 5;

/**
 * The regions of world view $1 that would hold places of their own and have no
 * outline: a rebuild now would take those places out of them. A region with no
 * division is computed from nothing and holds nothing back, nor does a closed
 * one, which holds no place.
 *
 * A region with others under it is looked in only for what none of them holds
 * (`point_regions()`), and is on every place's list by the tree. So Italy,
 * cleared because Toscana was computed, waits for nobody. It counts here only
 * where it holds a cut of a division, whose ground is not compared, or a
 * division the open regions under it do not cover but for `brick_allowance()`:
 * North America, holding Mexico itself beside the regions of Canada. Ground two
 * of them hold, one a division and another its parts, or two cuts of one
 * division, covers once. A closed region covers nothing at any depth, nor does
 * one drawn by hand, whose outline need not be its divisions'.
 */
const WITHOUT_OUTLINE = `
  WITH RECURSIVE cleared AS MATERIALIZED (
    SELECT r.id, r.name, r.is_leaf FROM regions r
     WHERE r.world_view_id = $1 AND r.geom IS NULL AND NOT r.ended
       AND EXISTS (SELECT 1 FROM region_members m WHERE m.region_id = r.id)),
  below (region_id, under) AS (
    SELECT cleared.id, c.id FROM cleared JOIN regions c ON c.parent_region_id = cleared.id
    UNION
    SELECT below.region_id, c.id FROM below JOIN regions c ON c.parent_region_id = below.under),
  held_below AS MATERIALIZED (
    SELECT below.region_id, m.division_id, m.custom_geom IS NOT NULL AS is_cut,
           COALESCE(ST_Area(ST_Union(m.custom_geom)::geography) / 1000000, max(d.geom_area_km2)) AS km2
      FROM below
      JOIN regions c ON c.id = below.under AND NOT c.ended AND c.is_custom_boundary IS NOT TRUE
      JOIN region_members m ON m.region_id = c.id
      JOIN administrative_divisions d ON d.id = m.division_id
     GROUP BY below.region_id, m.division_id, m.custom_geom IS NOT NULL),
  above (region_id, division_id, is_cut, km2, holder) AS (
    SELECT h.region_id, h.division_id, h.is_cut, h.km2, h.division_id FROM held_below h
    UNION ALL
    SELECT a.region_id, a.division_id, a.is_cut, a.km2, d.parent_id
      FROM above a JOIN administrative_divisions d ON d.id = a.holder WHERE d.parent_id IS NOT NULL),
  held_twice AS MATERIALIZED (
    SELECT DISTINCT a.region_id, a.division_id, a.is_cut
      FROM above a JOIN held_below w ON w.region_id = a.region_id AND w.division_id = a.holder AND NOT w.is_cut
     WHERE a.is_cut OR a.holder <> a.division_id),
  covered AS MATERIALIZED (
    SELECT a.region_id, a.holder, sum(a.km2) AS km2 FROM above a
     WHERE NOT EXISTS (SELECT 1 FROM held_twice t
                        WHERE (t.region_id, t.division_id, t.is_cut) = (a.region_id, a.division_id, a.is_cut))
     GROUP BY a.region_id, a.holder)
  SELECT cleared.name, count(*) OVER ()::int AS regions
    FROM cleared
   WHERE cleared.is_leaf OR EXISTS (
     SELECT 1 FROM region_members m
       JOIN administrative_divisions d ON d.id = m.division_id
       LEFT JOIN covered ON covered.region_id = m.region_id AND covered.holder = m.division_id
      WHERE m.region_id = cleared.id
        AND (m.custom_geom IS NOT NULL
             OR COALESCE(covered.km2 < (1 - brick_allowance()) * d.geom_area_km2, true)))
   ORDER BY cleared.name, cleared.id
   LIMIT ${REGIONS_NAMED}`;

/**
 * Why the places of a world view still wait to be placed after a change of its
 * regions, or null where no change waits. `due`: nothing holds it back, and
 * the next look places it.
 */
export async function placementWait(worldViewId: number, db: Pick<PoolClient, 'query'> = pool): Promise<PlacementWait | null> {
  // A running computation that stopped beating computes nothing any more, as the
  // ledger reads it (`computationLedger.ts`): what it left is read from the regions.
  const marks = await db.query<{ marked: boolean; editing: boolean; computing: boolean; outlined: boolean }>(
    `SELECT count(*) > 0 AS marked,
            COALESCE(max(m.marked_at) > now() - make_interval(mins => $2), false) AS editing,
            EXISTS (SELECT 1 FROM geometry_computations c
                     WHERE c.world_view_id = $1
                       AND (c.status = 'queued' OR (c.status = 'running' AND c.heartbeat_at > now() - ${COMPUTATION_ALIVE_FOR}))) AS computing,
            EXISTS (SELECT 1 FROM regions r WHERE r.world_view_id = $1 AND r.geom IS NOT NULL) AS outlined
       FROM region_change_marks m WHERE m.world_view_id = $1`,
    [worldViewId, QUIET_MINUTES],
  );
  const { marked, editing, computing, outlined } = marks.rows[0];
  if (!marked) return null;
  const wait = (reason: PlacementWait['reason'], regions = 0, names: string[] = []): PlacementWait =>
    ({ reason, regionsWithoutOutline: regions, regionNames: names });

  if (computing) return wait('computing');
  const cleared = await db.query<{ name: string; regions: number }>(WITHOUT_OUTLINE, [worldViewId]);
  if (cleared.rows.length > 0) return wait('outlines', cleared.rows[0].regions, cleared.rows.map(row => row.name));
  if (!outlined) return wait('empty');
  return wait(editing ? 'editing' : 'due');
}

/**
 * Place every place of each marked world view that waits for nothing more, one
 * view after another. One already being placed, by an admin's press or by the
 * look before this one, is left to that run. What it waits for is asked again
 * once the rebuild holds the trees: an edit it had to wait for may have cleared
 * an outline, and the places would leave that region with no mark left to bring
 * them back. A placement that fails keeps its
 * marks and has said so in the log itself; the next look tries again.
 */
export async function placeChangedWorldViews(): Promise<void> {
  try {
    const marked = await pool.query<{ world_view_id: number }>(
      'SELECT DISTINCT world_view_id FROM region_change_marks ORDER BY world_view_id',
    );
    for (const { world_view_id: worldViewId } of marked.rows) {
      const wait = await placementWait(worldViewId);
      // Asked last, with nothing awaited before the start: a press may have come meanwhile.
      if (wait?.reason !== 'due' || isAssigning(worldViewId)) continue;
      console.log(`[Region Assignment] World view ${worldViewId}: its regions changed, so its places are placed again`);
      await assignExperiencesToRegions(worldViewId, undefined,
        async client => (await placementWait(worldViewId, client))?.reason === 'due').catch(() => undefined);
    }
  } catch (error) {
    console.error('[Region Assignment] Looking for world views whose regions changed failed:', error);
  }
}
