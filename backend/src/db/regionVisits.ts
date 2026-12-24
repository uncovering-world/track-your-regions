/**
 * A traveller's visits on the regions of a world view: how each region reads
 * visited (`regionVisitStates`, ADR-0219 decision 9), which side of a place in
 * two regions the traveller was on (`placeSides`, decision 5), and the ticks a
 * region edit moved and asks about (`movedTicks`, decision 6).
 *
 * A tick is never lost when its region goes: the region writer moves it, in
 * the edit's transaction (`retireRegions`, `deleteRegions` and
 * `moveViewTicks` in `db/regionWriter.ts`, the moves in `db/visitWriter.ts`).
 */

import type { PoolClient } from 'pg';
import type { RegionChangeAct } from '@tyr/shared/regionChanges';
import type { RegionVisitHow } from '@tyr/shared/visits';
import { pool } from './index.js';
import { countedRegionSql, hasPinSql } from './readerPredicates.js';
import type { UserVisitsRow } from './schema.generated.js';
import { liveVisitsSql, tripOrderSql } from './visits.js';

/** A region of the view the traveller has visited, and their own tick on it if they made one. */
export interface RegionVisitStateRow {
  region_id: number;
  how: RegionVisitHow;
  marked_at: UserVisitsRow['marked_at'] | null;
  notes: UserVisitsRow['notes'];
  ticked: boolean;
  /** The region as a list names it, and where it stands in the view's tree. */
  name: string;
  parent_region_id: number | null;
  /** How many regions of today stand directly under it: 20 for Italy, none for Toscana. */
  parts: number;
}

/**
 * The lists of a `WITH RECURSIVE` that `regionVisitStates` and `placeSides`
 * share, `$1` the traveller and `$2` the world view. Each thing the traveller
 * met stands somewhere in the view, its ground:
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
 *
 * A closed region is ground of nothing (ADR-0219 decision 6, #2891): a tick
 * on Artsakh, here or in another view, paints and counts no region of today,
 * and a place put on it by hand, still asked where it goes, stands nowhere.
 */
const VISIT_GROUND_CTES = `
  ticks AS MATERIALIZED (
    SELECT v.region_id, v.marked_at, v.notes, r.world_view_id = $2 AS here, r.ended
      FROM user_visits v JOIN regions r ON r.id = v.region_id
     WHERE v.user_id = $1),
  tick_ground AS MATERIALIZED (
    SELECT t.region_id FROM ticks t WHERE t.here AND NOT t.ended
    UNION
    SELECT c.cover
      FROM (SELECT array_agg(t.region_id) AS ids FROM ticks t WHERE NOT t.here AND NOT t.ended) elsewhere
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
      JOIN regions r ON r.id = g.region_id AND r.world_view_id = $2 AND NOT r.ended),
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
     GROUP BY l.place_id, up.ancestor)`;

/** The statement of `regionVisitStates`: the ground of `VISIT_GROUND_CTES`, and what it paints. */
const REGION_VISIT_STATES_SQL = `
  WITH RECURSIVE ${VISIT_GROUND_CTES},
  painted (region_id, counted) AS (
    SELECT up.ancestor, ${countedRegionSql('g')}
      FROM tick_ground tg JOIN regions g ON g.id = tg.region_id JOIN up ON up.region_id = tg.region_id
    UNION ALL
    SELECT holds.ancestor, reach.grounds = 1 AND reach.on_layer
      FROM holds JOIN reach ON reach.place_id = holds.place_id AND reach.grounds = holds.grounds),
  states AS (
  SELECT p.region_id, CASE WHEN bool_or(p.counted) THEN 'counted' ELSE 'somewhere' END AS how,
         t.marked_at, t.notes, t.region_id IS NOT NULL AS ticked
    FROM painted p LEFT JOIN ticks t ON t.region_id = p.region_id
   GROUP BY p.region_id, t.region_id, t.marked_at, t.notes
  UNION ALL
  SELECT t.region_id, 'closed', t.marked_at, t.notes, true FROM ticks t WHERE t.here AND t.ended)
  SELECT s.*, r.name, r.parent_region_id,
         (SELECT count(*)::int FROM regions part WHERE part.parent_region_id = r.id AND NOT part.ended) AS parts
    FROM states s JOIN regions r ON r.id = s.region_id
   ORDER BY s.region_id`;

/**
 * How each region of the world view `worldViewId` reads visited for the
 * traveller `userId` (ADR-0219 decision 9): `counted` or `somewhere`, or
 * `closed` for a tick kept on a region of the view that no longer exists, from
 * their ticks on regions of any view and the places they ticked, read in one
 * statement and never stored (`REGION_VISIT_STATES_SQL`). A region the
 * traveller has not visited is not listed. Each carries its name, its parent and how many regions it
 * holds, so a list says "Toscana, Umbria" and "2 of 20" beside Italy without reading Italy's own
 * list. The traveller's own data: the
 * caller asks it of its own caller only.
 */
export async function regionVisitStates(
  userId: number,
  worldViewId: number,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<RegionVisitStateRow[]> {
  return (await db.query<RegionVisitStateRow>(REGION_VISIT_STATES_SQL, [userId, worldViewId])).rows;
}

/** A region a place's ground lies on, one side of it, and whether a region tick of the traveller's says it. */
export interface PlaceSideRow {
  id: number;
  name: string;
  ticked: boolean;
}

/** A place the traveller ticked whose ground lies on two or more regions of the view, as `placeSides` reads it. */
export interface PlaceSidesRow {
  place_id: number;
  name: string;
  asked_on: number[];
  sides: PlaceSideRow[];
}

/**
 * The statement of `placeSides`: each place of `VISIT_GROUND_CTES` whose
 * lowest grounds are two or more, with its sides in name order: one region
 * per ground, since `reach` counts grounds, and a view that lists Armenia
 * twice, under Eastern Europe and under Western Asia, offers it once, by its
 * lower id. A side is said where a region tick of the traveller's stands on
 * a region of its ground or under one (`tick_ground`, which reads a tick in
 * another view as the region here that holds its bricks), so either Armenia
 * ticked says it. The question is asked on the smallest regions
 * holding all of the place's grounds, those no other such region lies under:
 * Europe for the Øresund Bridge in the Administrative view, and none in a view
 * with no region above both shores.
 */
const PLACE_SIDES_SQL = `
  WITH RECURSIVE ${VISIT_GROUND_CTES}
  SELECT reach.place_id, e.name,
         ARRAY(SELECT h.ancestor FROM holds h
                WHERE h.place_id = reach.place_id AND h.grounds = reach.grounds
                  AND NOT EXISTS (SELECT 1 FROM holds below JOIN regions b ON b.id = below.ancestor
                                   WHERE below.place_id = h.place_id AND below.grounds = reach.grounds
                                     AND b.parent_region_id = h.ancestor)
                ORDER BY h.ancestor) AS asked_on,
         (SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'ticked', s.ticked) ORDER BY s.name, s.id)
            FROM (SELECT DISTINCT ON (k.ground) r.id, r.name,
                         bool_or(EXISTS (SELECT 1 FROM tick_ground tg JOIN up ON up.region_id = tg.region_id
                                          WHERE up.ancestor = r.id)) OVER (PARTITION BY k.ground) AS ticked
                    FROM lowest l JOIN keyed k ON k.region_id = l.region_id JOIN regions r ON r.id = l.region_id
                   WHERE l.place_id = reach.place_id
                   ORDER BY k.ground, r.id) s) AS sides
    FROM reach JOIN experiences e ON e.id = reach.place_id
   WHERE reach.grounds > 1
   ORDER BY e.name, reach.place_id`;

/**
 * The places the traveller `userId` ticked whose ground lies on two or more
 * regions of the world view `worldViewId`, each with its sides and whether
 * the traveller said one (ADR-0219 decision 5, ADR-0224 decision 1 rule 4).
 * The answer is a region tick of its own on the side named, so a side is said
 * by any tick that holds it, and two sides are two ticks. Read from the same
 * ground as `regionVisitStates`, never stored. The traveller's own data: the
 * caller asks it of its own caller only.
 */
export async function placeSides(userId: number, worldViewId: number): Promise<PlaceSidesRow[]> {
  return (await pool.query<PlaceSidesRow>(PLACE_SIDES_SQL, [userId, worldViewId])).rows;
}

/**
 * Whether the region `regionId` is a side of the place `placeId` for the
 * traveller `userId`: `no visit` where they hold no visit on the place, which
 * another traveller's visit does not change; `a side` where the place's
 * ground lies on two or more regions of the region's view and this is one of
 * them, as `placeSides` offers it; `not a side` otherwise. Skåne is a side of
 * the Øresund Bridge, Sjælland is not.
 */
export async function placeSideOf(
  userId: number, placeId: number, regionId: number,
): Promise<'no visit' | 'not a side' | 'a side'> {
  const { rows: [held] } = await pool.query<{ visited: boolean; world_view_id: number | null }>(
    `SELECT EXISTS (SELECT 1 FROM ${liveVisitsSql('$1')} tv WHERE tv.experience_id = $2) AS visited,
            (SELECT r.world_view_id FROM regions r WHERE r.id = $3) AS world_view_id`,
    [userId, placeId, regionId],
  );
  if (!held.visited) return 'no visit';
  if (held.world_view_id === null) return 'not a side';
  const place = (await placeSides(userId, held.world_view_id)).find(row => row.place_id === placeId);
  return place?.sides.some(side => side.id === regionId) ? 'a side' : 'not a side';
}

/** A tick a region edit moved and asks about, as `movedTicks` reads it. */
export interface MovedTickRow {
  region_id: number;
  region_name: string;
  world_view_id: number;
  world_view_name: string;
  former_region_name: string;
  act: RegionChangeAct | null;
  decided_at: Date | null;
  offers: { id: number; name: string }[];
  marked_at: UserVisitsRow['marked_at'];
  notes: UserVisitsRow['notes'];
  trips: { year: number | null; month: number | null; day: number | null }[];
}

/**
 * The ticks of the traveller `userId` that an edit of a world view moved and
 * turned lighter, still asked about (ADR-0219 decision 6), each with the
 * region it is on now, the edit and the regions offered, those still standing
 * in name order. A tick in a world view the traveller may not see is not
 * listed: `admin` sees every view. The traveller's own data: the caller asks
 * it of its own caller only.
 */
export async function movedTicks(userId: number, admin: boolean): Promise<MovedTickRow[]> {
  return (await pool.query<MovedTickRow>(`
    SELECT r.id AS region_id, r.name AS region_name, w.id AS world_view_id, w.name AS world_view_name,
           v.former_region_name, c.act, c.decided_at,
           COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name, o.id)
                       FROM regions o WHERE o.id = ANY(v.offered_region_ids)), '[]'::json) AS offers,
           v.marked_at, v.notes,
           COALESCE((SELECT json_agg(json_build_object('year', t.year, 'month', t.month, 'day', t.day)
                                     ORDER BY ${tripOrderSql('t')})
                       FROM user_visit_trips t WHERE t.visit_id = v.id), '[]'::json) AS trips
      FROM user_visits v
      JOIN regions r ON r.id = v.region_id
      JOIN world_views w ON w.id = r.world_view_id AND (w.is_public OR $2)
      LEFT JOIN region_changes c ON c.id = v.former_change_id
     WHERE v.user_id = $1 AND v.offered_region_ids IS NOT NULL
     ORDER BY v.marked_at DESC, v.id
  `, [userId, admin])).rows;
}
