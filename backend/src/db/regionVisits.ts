/**
 * A traveller's visits on the regions of a world view: how each region reads
 * visited (`regionVisitStates`, ADR-0219 decision 9), and why a hierarchy edit
 * never deletes a tick (#764).
 *
 * **The edit.** `user_visits.region_id` references `regions` with `ON DELETE NO
 * ACTION`, so the database refuses any delete of a visited region, whichever
 * writer asks — region CRUD, flatten, the import review's tree operations and
 * smart flatten. That is the guarantee. This module is how the refusal
 * reaches the curator:
 *
 * - a writer that runs in one transaction lets the violation through (a
 *   handler that answers its own failures, like `smartFlatten`, rethrows this
 *   one), and `errorHandler` answers it 409 with `VISITED_REGION_REFUSAL`;
 * - a writer that is not one transaction (`deleteRegion`, `flattenSubregion`
 *   write before they delete, and `smartFlatten` auto-matches before its
 *   transaction opens) asks `visitsUnder` or `visitsOn` first and refuses
 *   before its first write, since failing at the delete would leave the
 *   writes before it standing.
 *
 * The world view delete is the one path that removes visits: its preview
 * counts them and the admin confirms.
 */

import type { PoolClient } from 'pg';
import type { RegionVisitHow } from '@tyr/shared/visits';
import { pool } from './index.js';
import { countedRegionSql, hasPinSql } from './readerPredicates.js';
import type { UserVisitsRow } from './schema.generated.js';
import { liveVisitsSql } from './visits.js';

/** A region of the view the traveller has visited, and their own tick on it if they made one. */
export interface RegionVisitStateRow {
  region_id: number;
  how: RegionVisitHow;
  marked_at: UserVisitsRow['marked_at'] | null;
  notes: UserVisitsRow['notes'];
  ticked: boolean;
}

/**
 * The statement of `regionVisitStates`, `$1` the traveller and `$2` the world
 * view. Each thing the traveller met stands somewhere in the view, its ground:
 *
 * - a tick on a region of the view stands on that region; a tick in another
 *   view on the region here that holds all of its bricks, one per branch, or
 *   on none where no region does (ADR-0219 decision 4, ADR-0224 decision 5: a
 *   whole Turkey paints neither Europe's Turkey nor Asia's). The covers of all
 *   of them are read in one call per request, which walks the view's members
 *   once (`covering_regions()`), and never stored: asked one tick at a time,
 *   the walk cost about 30 ms a tick on the Administrative view;
 * - a place ticked stands on the regions its own ground lies in, its point,
 *   outline, line or nearest leaf and a curator's hand placement
 *   (`experience_shape_regions` but for the kind records' points, and the manual
 *   rows of `experience_regions`), of those the lowest. A place with no pin
 *   stands nowhere: a whole ticked as a whole paints nothing until a part is
 *   named (ADR-0225 decision 46), and a whole or a container visited through a
 *   place inside it paints nothing of its own (ADR-0206 decision 7), since only
 *   the place ticked is read.
 *
 * A ground on the counting layer (`countedRegionSql`) is counted, and so is
 * every region above it. A ground above the layer is "somewhere", with the
 * regions above. A place whose lowest grounds are two or more counted regions
 * counts none of them: the regions holding all of them are "somewhere", and a
 * view with none paints nothing (ADR-0219 decision 5, ADR-0224 decision 1
 * rule 4: the Øresund Bridge, in Hovedstaden and Skåne, paints Europe and
 * neither Denmark nor Sweden). Two grounds that hold the same bricks are one
 * ground the view lists on two branches, and each branch is painted as one
 * (ADR-0219 decision 4): a museum in Yerevan counts both of the Wikivoyage
 * view's Armenias. A ground with no brick, or with a cut, is its own. A region is counted when any ground counts it,
 * so a lighter tick on France is satisfied, and stays, once Provence is
 * counted (ADR-0219 decision 3). A view's own tree is ground in that view
 * (ADR-0225 decision 35); between views only bricks compare.
 */
const REGION_VISIT_STATES_SQL = `
  WITH RECURSIVE ticks AS MATERIALIZED (
    SELECT v.region_id, v.marked_at, v.notes, r.world_view_id = $2 AS here
      FROM user_visits v JOIN regions r ON r.id = v.region_id
     WHERE v.user_id = $1),
  tick_ground AS MATERIALIZED (
    SELECT t.region_id FROM ticks t WHERE t.here
    UNION
    SELECT c.cover
      FROM (SELECT array_agg(t.region_id) AS ids FROM ticks t WHERE NOT t.here) elsewhere
     CROSS JOIN LATERAL covering_regions(elsewhere.ids, $2) c
     WHERE elsewhere.ids IS NOT NULL),
  place_ground AS MATERIALIZED (
    SELECT DISTINCT e.id AS place_id, g.region_id
      FROM ${liveVisitsSql('$1')} tv
      JOIN experiences e ON e.id = tv.experience_id AND ${hasPinSql('e')}
     CROSS JOIN LATERAL (
       SELECT esr.region_id FROM experience_shape_regions esr
        WHERE esr.experience_id = e.id AND esr.basis <> 'record'
       UNION ALL
       SELECT er.region_id FROM experience_regions er
        WHERE er.experience_id = e.id AND er.assignment_type = 'manual') g
      JOIN regions r ON r.id = g.region_id AND r.world_view_id = $2),
  up (region_id, ancestor) AS (
    SELECT x.region_id, x.region_id FROM (SELECT region_id FROM tick_ground UNION SELECT region_id FROM place_ground) x
    UNION
    SELECT up.region_id, r.parent_region_id FROM up JOIN regions r ON r.id = up.ancestor
     WHERE r.parent_region_id IS NOT NULL),
  lowest AS MATERIALIZED (
    SELECT pg.place_id, pg.region_id FROM place_ground pg
     WHERE NOT EXISTS (SELECT 1 FROM place_ground below JOIN up ON up.region_id = below.region_id
                        WHERE below.place_id = pg.place_id AND below.region_id <> pg.region_id
                          AND up.ancestor = pg.region_id)),
  keyed AS MATERIALIZED (
    SELECT g.id AS region_id, COALESCE(k.bricks, ARRAY[-g.id]) AS ground
      FROM (SELECT DISTINCT l.region_id AS id FROM lowest l) g
      LEFT JOIN (SELECT b.region_id, array_agg(b.division_id ORDER BY b.division_id) AS bricks
                   FROM region_bricks(ARRAY(SELECT DISTINCT l.region_id FROM lowest l)) b
                  GROUP BY b.region_id HAVING bool_and(b.cut IS NULL)) k ON k.region_id = g.id),
  reach AS MATERIALIZED (
    SELECT l.place_id, count(DISTINCT k.ground) AS grounds, bool_and(${countedRegionSql('r')}) AS on_layer
      FROM lowest l JOIN keyed k ON k.region_id = l.region_id JOIN regions r ON r.id = l.region_id
     GROUP BY l.place_id),
  holds AS MATERIALIZED (
    SELECT l.place_id, up.ancestor, count(DISTINCT k.ground) AS grounds
      FROM lowest l JOIN keyed k ON k.region_id = l.region_id JOIN up ON up.region_id = l.region_id
     GROUP BY l.place_id, up.ancestor),
  painted (region_id, counted) AS (
    SELECT up.ancestor, ${countedRegionSql('g')}
      FROM tick_ground tg JOIN regions g ON g.id = tg.region_id JOIN up ON up.region_id = tg.region_id
    UNION ALL
    SELECT holds.ancestor, reach.grounds = 1 AND reach.on_layer
      FROM holds JOIN reach ON reach.place_id = holds.place_id AND reach.grounds = holds.grounds)
  SELECT p.region_id, CASE WHEN bool_or(p.counted) THEN 'counted' ELSE 'somewhere' END AS how,
         t.marked_at, t.notes, t.region_id IS NOT NULL AS ticked
    FROM painted p LEFT JOIN ticks t ON t.region_id = p.region_id
   GROUP BY p.region_id, t.region_id, t.marked_at, t.notes
   ORDER BY p.region_id`;

/**
 * How each region of the world view `worldViewId` reads visited for the
 * traveller `userId` (ADR-0219 decision 9): `counted` or `somewhere`, from
 * their ticks on regions of any view and the places they ticked, read in one
 * statement and never stored (`REGION_VISIT_STATES_SQL`). A region the
 * traveller has not visited is not listed. The traveller's own data: the
 * caller asks it of its own caller only.
 */
export async function regionVisitStates(
  userId: number,
  worldViewId: number,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<RegionVisitStateRow[]> {
  return (await db.query<RegionVisitStateRow>(REGION_VISIT_STATES_SQL, [userId, worldViewId])).rows;
}

/** The foreign key a visited region's delete violates; its name is the schema's. */
export const VISITED_REGION_FK = 'user_visits_region_id_fkey';

export const VISITED_REGION_REFUSAL =
  'Travellers have recorded visits on a region this change would delete. '
  + 'A hierarchy edit does not delete a visit, so this edit was not made.';

/** Is this the database refusing to delete a visited region? */
export function isVisitedRegionDelete(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  return code === '23503' && constraint === VISITED_REGION_FK;
}

/**
 * The visits recorded on a region, and on every region under it when the
 * edit takes its descendants too.
 */
export async function visitsUnder(
  regionId: number,
  withDescendants: boolean,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<number> {
  const result = await db.query<{ visits: number }>(
    withDescendants
      ? `WITH RECURSIVE subtree AS (
           SELECT id FROM regions WHERE id = $1
           UNION ALL
           SELECT r.id FROM regions r JOIN subtree s ON r.parent_region_id = s.id
         )
         SELECT count(*)::int AS visits FROM user_visits
         WHERE region_id IN (SELECT id FROM subtree)`
      : 'SELECT count(*)::int AS visits FROM user_visits WHERE region_id = $1',
    [regionId],
  );
  return result.rows[0].visits;
}

/** The visits recorded on exactly these regions — a writer that already listed what it will delete. */
export async function visitsOn(regionIds: number[]): Promise<number> {
  const result = await pool.query<{ visits: number }>(
    'SELECT count(*)::int AS visits FROM user_visits WHERE region_id = ANY($1::int[])',
    [regionIds],
  );
  return result.rows[0].visits;
}

/** The refusal a writer gives before its first write, with the count it found. */
export function visitedRegionRefusal(visits: number): string {
  const noun = visits === 1 ? 'visit' : 'visits';
  return `Travellers have recorded ${visits} ${noun} on this region or a region this change would delete. `
    + 'A hierarchy edit does not delete a visit, so this edit was not made.';
}
