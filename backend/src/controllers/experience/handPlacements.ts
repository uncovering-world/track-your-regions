/**
 * A hand placement asked about again (#2652, ADR-0219 decisions 6 and 7): a
 * curator placed a record in a region by hand, and an edit of the world view
 * moved that placement to another region that does not hold the same ground
 * (`retireRegions`, `db/regionWriter.ts`), or redrew a region that holds no
 * division. Thieboudienne was placed in the Wikivoyage Senegal; Senegal and
 * The Gambia were merged into Senegambia, and readers now find it there. The
 * card asks where it goes: kept in Senegambia, put in a region offered, or left
 * out of that view. Until the answer, every other view lists it where it was.
 *
 * Which placements are asked is `handPlacementAskedSql`, the rule the keys
 * phase (`reviewQueueKeys.ts`), the card and the answer read alike.
 */

import type { QueryResult } from 'pg';
import type { z } from 'zod/v4';
import type { HandPlacementAnswered } from '../../api/responses/handPlacement.js';
import { inTransaction, pool } from '../../db/index.js';
import { rowKindJoinSql } from '../../db/membership.js';
import { lifecycleSelectSql, readerRegionMembershipSql } from '../../db/readerPredicates.js';
import { TODAY } from '../../db/readDays.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { CURATOR_SCOPED_REGIONS_CTE, checkCuratorScope, curatorPlaceScopeExists } from '../../middleware/auth.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import type { handPlacementAnswerBodySchema, idParamSchema } from '../../types/index.js';
import { closedRegion } from './curationRegionController.js';
import { notRejectedInSql } from './experienceRegionQuery.js';
import { objectContextSelectSql, visibleViewSql } from './reviewQueueContext.js';
import { shareViewTrees } from '../../db/regionWriter.js';

/** A curator's row (`er`, an `experience_regions` row) a region edit left asked about. */
export function handPlacementAskedSql(er = 'er'): string {
  return `${er}.assignment_type = 'manual' AND ${er}.offered_region_ids IS NOT NULL`;
}

/**
 * The edit that took the region the row was placed in, where one did: the
 * change the row keeps (#2832). A row moved twice before the answer (Senegal
 * into Senegambia, then Senegambia into West Africa) keeps the first, which
 * holds what Senegal held.
 */
function changeJoinSql(er: string, rc: string): string {
  return `LEFT JOIN region_changes ${rc} ON ${rc}.id = ${er}.former_change_id`;
}

/**
 * Whether the curator (`$1`) may answer the asked row `er` of the place `e`:
 * what the answer checks (`checkCuratorScope` on the row's region and the
 * place), so the queue lists a row only to a curator who can answer it. A
 * curator of one view's Senegal is not asked about the place's row in another
 * view. Reads `curator_scoped_regions` (`CURATOR_SCOPED_REGIONS_CTE`).
 */
export function handPlacementScopeSql(isAdmin: boolean, er = 'er'): string {
  if (isAdmin) return 'TRUE';
  const view = '(SELECT vr.world_view_id FROM regions vr WHERE vr.id = ' + er + '.region_id)';
  return `(${visibleViewSql(view)} AND ${curatesSql(er + '.region_id')})`;
}

/**
 * Whether the curator (`$1`, not an admin) may place the place `e` in
 * `region` (an id expression), as `checkCuratorScope` decides: a scope over
 * the place, or the region or one above it assigned. A region offered that
 * the curator may not put it in is not offered to them.
 */
function curatesSql(region: string): string {
  return `(${curatorPlaceScopeExists('e.id')} OR ${region} IN (SELECT id FROM curator_scoped_regions))`;
}

/**
 * A place `e` that is not folded into another. A merge leaves the folded
 * place's asked row on it where the survivor is placed by hand in that region
 * already; it is asked again only if the merge is undone.
 */
function notFoldedSql(e = 'e'): string {
  return `${e}.merged_into_id IS NULL`;
}

/** The keys of the asked placements, one row per place, of the rows the curator may answer. */
export function handPlacementsKeysSql(rank: number, scopeFilter: string): string {
  return `
    SELECT 'hand-placements', ${rank}, e.id, e.name, ARRAY[]::int[], NULL::int,
           max(COALESCE(rc.decided_at, er.created_at)), ARRAY[]::text[]
    FROM experiences e
    JOIN experience_regions er ON er.experience_id = e.id
    ${changeJoinSql('er', 'rc')}
    WHERE ${handPlacementAskedSql('er')} AND ${notFoldedSql()}
      AND ${scopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * The names of the divisions `ids` (an int[] expression): the first twelve
 * alphabetically, their ids in the same order, since two divisions may share a
 * name (Victoria), and how many.
 */
function divisionNamesSql(ids: string): string {
  return `(SELECT jsonb_build_object(
             'names', COALESCE((array_agg(d.name::text ORDER BY d.name, d.id))[1:12], ARRAY[]::text[]),
             'ids', COALESCE((array_agg(d.id ORDER BY d.name, d.id))[1:12], ARRAY[]::int[]),
             'total', count(*))
           FROM administrative_divisions d WHERE d.id = ANY(${ids}))`;
}

/** The divisions the region `region` (an id expression) holds, as an int[]. */
function bricksSql(region: string): string {
  return `ARRAY(SELECT DISTINCT b.division_id FROM region_bricks(ARRAY[${region}]) b)`;
}

/** What a region offered holds, in a line: its regions' names where it has any, else its divisions'. */
function offerHoldsSql(region: string): string {
  return `COALESCE(
      (SELECT jsonb_build_object('names', (array_agg(c.name::text ORDER BY c.name, c.id))[1:12],
                                 'ids', (array_agg(c.id ORDER BY c.name, c.id))[1:12], 'total', count(*))
         FROM regions c WHERE c.parent_region_id = ${region} HAVING count(*) > 0),
      ${divisionNamesSql(bricksSql(region))})`;
}

/** The view still holds the place `e` in `region`: its row there stands, and no curator refused it there. */
function stillHeldInSql(e: string, region: string): string {
  const refused = notRejectedInSql('SELECT ' + region, e);
  return `EXISTS (SELECT 1 FROM experience_regions held WHERE held.experience_id = ${e}.id AND held.region_id = ${region})
          AND ${refused}`;
}

/**
 * Where every other world view lists the place `e` (the experiences alias),
 * the smallest region of each: a named row with no named row under it, of
 * those the view still holds it in (a curator's removal takes the row there, a
 * refusal stands beside it). Its listing is not asked: a place no reader is
 * shown yet is held there all the same. A curator who is not an admin is told
 * only of the world views readers may see. The card's own view (`ownView`, an
 * id expression) is never one of them, though a hand placement the place has
 * in another view lists it there too.
 */
function otherViewsSql(e: string, isAdmin: boolean, ownView: string): string {
  return `COALESCE((SELECT jsonb_agg(jsonb_build_object('worldViewName', w.name, 'regionId', nr.id, 'regionName', nr.name)
                                    ORDER BY w.name, nr.name, nr.id)
      FROM experience_shape_regions esr
      JOIN regions nr ON nr.id = esr.region_id
      JOIN world_views w ON w.id = nr.world_view_id
     WHERE esr.experience_id = ${e}.id AND esr.basis = 'named' AND w.id <> ${ownView}
       AND ${isAdmin ? 'TRUE' : visibleViewSql('w.id')}
       AND ${stillHeldInSql(e, 'nr.id')}
       AND NOT EXISTS (SELECT 1 FROM experience_shape_regions below
                         JOIN regions br ON br.id = below.region_id
                        WHERE below.experience_id = ${e}.id AND below.basis = 'named'
                          AND br.parent_region_id = nr.id
                          AND ${stillHeldInSql(e, 'br.id')})), '[]'::jsonb)`;
}

/**
 * The cards of `ids`: one per asked placement the curator may answer, with what
 * its region held and holds and what is offered. An offer is read as it stands:
 * one that has lost its ground since the edit (a parent's outline the edit
 * cleared, a region emptied), or one the curator may not put the place in, is
 * left out; the answer checks both again.
 */
export async function queryHandPlacements(
  ids: number[], curator: { userId: number; isAdmin: boolean },
): Promise<QueryResult> {
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'hand-placements' AS kind, NULL::jsonb AS proposed,
           jsonb_build_object(
             'regionId', r.id, 'regionName', r.name, 'worldViewName', w.name,
             'placedAt', er.created_at, 'addedByCurator', e.is_manual, 'formerRegionName', er.former_region_name,
             'change', CASE WHEN rc.act IS NULL THEN NULL
                            ELSE jsonb_build_object('act', rc.act, 'decidedAt', rc.decided_at) END,
             'formerHolds', ${divisionNamesSql("COALESCE(rc.division_ids, '{}')")},
             'nowHolds', ${divisionNamesSql('now.ids')} || jsonb_build_object('added', COALESCE((
                 SELECT array_agg(d ORDER BY d) FROM unnest(now.ids) AS d
                  WHERE cardinality(rc.division_ids) > 0 AND NOT d = ANY(rc.division_ids)), ARRAY[]::int[])),
             'offers', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'holds', ${offerHoldsSql('o.id')})
                                  ORDER BY u.ord)
                   FROM unnest(er.offered_region_ids) WITH ORDINALITY AS u(id, ord)
                   JOIN regions o ON o.id = u.id
                  WHERE region_placeable(o.id) AND NOT o.ended AND ${curator.isAdmin ? 'TRUE' : curatesSql('o.id')}), '[]'::jsonb),
             'otherViews', ${otherViewsSql('e', curator.isAdmin, 'r.world_view_id')}
           ) AS hand_placement
      FROM experience_regions er
      JOIN experiences e ON e.id = er.experience_id
      JOIN regions r ON r.id = er.region_id
      JOIN world_views w ON w.id = r.world_view_id
      ${changeJoinSql('er', 'rc')}
      CROSS JOIN LATERAL (SELECT ${bricksSql('r.id')} AS ids) now
      ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
     WHERE e.id = ANY($2::int[]) AND ${handPlacementAskedSql('er')} AND ${notFoldedSql()}
       AND ${handPlacementScopeSql(curator.isAdmin)}
     ORDER BY e.id, w.name, r.name
  `, [curator.userId, ids]);
}

type Answer = z.output<typeof handPlacementAnswerBodySchema>;

/**
 * A curator's answer to an asked hand placement.
 * POST /api/experiences/:id/hand-placements
 */
export async function answerHandPlacement(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: Answer; caller: Express.User;
  },
): Promise<HandPlacementAnswered> {
  if (!await checkCuratorScope(caller.id, caller.role, body.regionId, experienceId)) {
    throw createError('You do not have curator permissions for this region', 403);
  }
  // A world view only an admin sees is asked about to no other curator, and
  // answered by none (`handPlacementScopeSql`); a region offered is in the
  // same view, so this holds for a move too.
  if (caller.role !== 'admin') {
    const shown = await pool.query(
      `SELECT 1 FROM regions r WHERE r.id = $1 AND ${visibleViewSql('r.world_view_id')}`, [body.regionId],
    );
    if (shown.rowCount === 0) throw createError('You do not have curator permissions for this region', 403);
  }
  // A move writes a hand placement in the region picked, which the caller must
  // curate as they would to place it there from the place's card.
  if (body.answer === 'move' && !await checkCuratorScope(caller.id, caller.role, body.toRegionId!, experienceId)) {
    throw createError('You do not have curator permissions for the region picked. Choose another, or keep it.', 403);
  }
  const regionId = await inTransaction(async (client) => {
    // Every view's tree before any lock of this one's (db/locks.ts, #2833).
    await shareViewTrees(client);
    // The regions before the place, the order a region edit takes them in
    // (`retireRegions`); one an edit deleted meanwhile answers below as gone.
    await client.query(
      'SELECT id FROM regions WHERE id = ANY($1::int[]) ORDER BY id FOR KEY SHARE',
      [body.answer === 'move' ? [body.regionId, body.toRegionId!] : [body.regionId]],
    );
    const locked = await lockExperience<{ merged_into_id: number | null }>(client, experienceId, 'merged_into_id');
    if (!locked) throw notFound('Experience not found');
    // A folded place is asked about only once its merge is undone (`notFoldedSql`).
    if (locked.row.merged_into_id !== null) {
      throw createError('This place was merged into another. Reload to see the place it was merged into.', 409);
    }
    await client.query('SELECT lock_place_regions(ARRAY[$1::int])', [experienceId]);
    const asked = await client.query<{ id: number; offered: number[]; former: string }>(`
      SELECT er.id, er.offered_region_ids AS offered, er.former_region_name AS former
        FROM experience_regions er
       WHERE er.experience_id = $1 AND er.region_id = $2 AND ${handPlacementAskedSql('er')}
       FOR UPDATE
    `, [experienceId, body.regionId]);
    const row = asked.rows[0];
    if (!row) throw createError('This was answered already. Reload to see where it is now.', 409);

    let now: number | null = body.regionId;
    let leftOut = false;
    if (body.answer === 'keep') {
      await refuseUnplaceable(client, body.regionId, 'keep');
      await client.query(
        'UPDATE experience_regions SET former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL, assigned_by = $2 WHERE id = $1',
        [row.id, caller.id],
      );
      // A curator's word that it is there, as a move clears a refusal of the
      // region it is put in: a refusal of S is why a plain move was asked.
      await client.query(
        'DELETE FROM experience_rejections WHERE experience_id = $1 AND region_id = $2', [experienceId, body.regionId],
      );
    } else if (body.answer === 'leave_out') {
      await client.query('DELETE FROM experience_regions WHERE id = $1', [row.id]);
      now = null;
      leftOut = true;
    } else {
      now = await moveTo(client, { ...row, regionId: body.regionId }, experienceId, body.toRegionId!, caller.id);
    }

    // Left out, a place whose own ground lies in the region is still found there
    // by that ground, as every place is: the answer says where readers find it.
    // Its ground is its own or its leaves' (`place_region_holders()`), as its
    // rows are. It is found there too by another placement in a region under it. A row readers are
    // not shown, a pair a curator refused, or one another view's hand placement gives, is not.
    if (leftOut) {
      await client.query('SELECT settle_place_ground()');
      const ground = await client.query<{ region_id: number }>(`
        WITH RECURSIVE branch (id) AS (
          SELECT $2::int UNION SELECT r.id FROM branch JOIN regions r ON r.parent_region_id = branch.id AND NOT r.ended)
        SELECT er.region_id FROM experience_regions er
          JOIN experiences e ON e.id = er.experience_id
         WHERE er.experience_id = $1 AND er.region_id = $2 AND ${readerRegionMembershipSql('er')}
           AND ${notRejectedInSql('SELECT $2::int', 'e')}
           AND EXISTS (SELECT 1 FROM place_region_holders(ARRAY[$1::int]) h
                         JOIN experience_shape_regions esr ON esr.experience_id = h.member_id
                        WHERE esr.region_id = er.region_id
                          AND (esr.basis <> 'named' OR EXISTS (
                            SELECT 1 FROM experience_regions placed JOIN branch ON branch.id = placed.region_id
                             WHERE placed.experience_id = esr.experience_id AND placed.assignment_type = 'manual')))
      `, [experienceId, body.regionId]);
      now = ground.rows[0]?.region_id ?? null;
    }
    const details = { answer: body.answer, formerRegionName: row.former, askedIn: body.regionId };
    await logCurationAct(client, body.answer === 'leave_out'
      ? { experienceId, curatorId: caller.id, action: 'removed_from_region', regionId: body.regionId, details }
      : { experienceId, curatorId: caller.id, action: 'added_to_region', regionId: now, details });
    return now;
  });
  return { experienceId, regionId };
}

/**
 * A region with neither a division nor an outline holds no hand placement
 * (`region_placeable()`), and neither does a closed one (#2891): placement
 * lists a hand placement on a closed region nowhere, so Keep on closed
 * Artsakh would leave the place in no region of today.
 */
async function refuseUnplaceable(
  client: Parameters<Parameters<typeof inTransaction>[0]>[0], regionId: number, answer: 'keep' | 'move',
): Promise<void> {
  const placeable = await client.query<{ ok: boolean; name: string; ended: boolean }>(
    'SELECT region_placeable(id) AS ok, name, ended FROM regions WHERE id = $1', [regionId],
  );
  if (placeable.rows[0]?.ended) {
    throw createError(answer === 'keep'
      ? `${placeable.rows[0].name} is closed, so the place cannot stay in it. Choose a region of today, or leave it out.`
      : closedRegion(placeable.rows[0].name), 409);
  }
  if (!placeable.rows[0]?.ok) {
    throw createError('That region no longer holds a division or an outline. Choose another, or leave it out.', 409);
  }
}

/** Put the asked row in a region it offered, one a record may be placed in, other than its own. */
async function moveTo(
  client: Parameters<Parameters<typeof inTransaction>[0]>[0],
  row: { id: number; offered: number[]; regionId: number },
  experienceId: number,
  toRegionId: number,
  curatorId: number,
): Promise<number> {
  // The region it is in now is the answer Keep: read as a move, the row would
  // find itself placed there by hand and delete itself.
  if (toRegionId === row.regionId) {
    throw createError('It is in that region now. Answer Keep to leave it there.', 409);
  }
  if (!row.offered.includes(toRegionId)) {
    throw createError('That region is not one this placement was offered. Reload to see the regions offered.', 409);
  }
  await refuseUnplaceable(client, toRegionId, 'move');
  // A curator's word that it is there, as a placement from the card clears a
  // refusal of the place in that region.
  await client.query('DELETE FROM experience_rejections WHERE experience_id = $1 AND region_id = $2', [experienceId, toRegionId]);
  const there = await client.query<{ assignment_type: string | null }>(
    'SELECT assignment_type FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
    [experienceId, toRegionId],
  );
  if (there.rows[0]?.assignment_type === 'manual') {
    // Placed there by hand already: that row stands, and this one goes.
    await client.query('DELETE FROM experience_regions WHERE id = $1', [row.id]);
    return toRegionId;
  }
  await client.query(
    "DELETE FROM experience_regions WHERE experience_id = $1 AND region_id = $2 AND assignment_type IS DISTINCT FROM 'manual'",
    [experienceId, toRegionId],
  );
  await client.query(`
    UPDATE experience_regions
       SET region_id = $2, former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL, assigned_by = $3, created_at = now()
     WHERE id = $1
  `, [row.id, toRegionId, curatorId]);
  return toRegionId;
}
