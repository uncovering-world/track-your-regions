/**
 * The border card (#2999, the mock approved on 2026-12-13): a point place near
 * another leaf of the base-layer world view, asked which side it is on. "Is
 * Darresham Chapel in Nakhchivan, or in West Azarbaijan?" Its table reads the
 * point, the leaf it lies in, each other leaf within reach and the distance to
 * it; its three answers are `borderAskAnswers.ts`.
 *
 * Which places are asked is `borderAskOpenSql` (`borderAskPredicates.ts`), the
 * rule the keys phase, the card and the answer read alike.
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { claimedSql } from '../../db/claims.js';
import { pinRoughSql } from '../../db/placePins.js';
import { answeringPlaceOfSql } from '../../db/placeWholes.js';
import { neutralPovSql } from '../../db/placeRegionNames.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { borderAskOpenSql } from './borderAskPredicates.js';

/** The filters every card statement of the page carries, and the parameters they bind. */
export interface BorderAsksContext {
  params: unknown[];
  membershipSourceFilter: string;
  membershipScopeFilter: string;
}

/** A leaf as the card names it: its id, its name, its country under the neutral point of view, and the world view it is read from. */
function leafSql(leaf: string): string {
  return `jsonb_build_object('regionId', ${leaf}.id, 'name', ${leaf}.name,
            'country', (SELECT c.name FROM attributions a JOIN countries c ON c.id = a.country_id
                         WHERE a.region_id = ${leaf}.id AND a.pov_id = ${neutralPovSql}),
            'layer', (SELECT w.name FROM world_views w WHERE w.id = ${leaf}.world_view_id))`;
}

/**
 * The source whose record gives the place `e` the point it stands on, its id
 * and name: the next run of it would move a point a curator did not claim, which
 * the card's correction says. None where a curator claimed the point, or no
 * record states it.
 */
function pointSourceSql(e: string): string {
  return `CASE WHEN ${claimedSql(e, 'location')} THEN NULL ELSE (
            SELECT jsonb_build_object('id', src.id, 'name', src.name)
              FROM ${MEMBERSHIPS} rec JOIN experience_sources src ON src.id = rec.source_id
             WHERE rec.experience_id = ${e}.id AND rec.reported_location IS NOT NULL
               AND round(ST_X(rec.reported_location)::numeric, 6) = round(ST_X(${e}.location)::numeric, 6)
               AND round(ST_Y(rec.reported_location)::numeric, 6) = round(ST_Y(${e}.location)::numeric, 6)
             ORDER BY src.display_priority, rec.id LIMIT 1) END`;
}

/** The other places standing on the same point, by name, where the point is one given for several (Drobeta's and Trajan's Bridge's). */
function sharedWithSql(e: string): string {
  return `COALESCE((SELECT jsonb_agg(o.name ORDER BY o.name) FROM (
             SELECT o.name FROM experiences o
              WHERE o.id <> ${e}.id AND o.merged_into_id IS NULL AND o.location && ST_Expand(${e}.location, 0.00001)
                AND ST_DWithin(o.location::geography, ${e}.location::geography, 1)
              ORDER BY o.name LIMIT 5) o), '[]'::jsonb)`;
}

/** What the card reads about the place `e`'s point, its leaf and the leaves within its reach (`reach`, an expression in metres). */
function borderAskSql(e: string): string {
  const reach = `near_border_m(${pinRoughSql(e)})`;
  return `jsonb_build_object(
      'latitude', ST_Y(${e}.location), 'longitude', ST_X(${e}.location),
      'approximate', ${pinRoughSql(e)},
      'sharedWith', CASE WHEN ${pinRoughSql(e)} = 'shared' THEN ${sharedWithSql(e)} ELSE '[]'::jsonb END,
      'pointSource', ${pointSourceSql(e)},
      'reachM', ${reach},
      'leaf', (SELECT ${leafSql('home')} FROM experience_border_leaves hb JOIN regions home ON home.id = hb.region_id
                WHERE hb.experience_id = ${e}.id AND hb.holds),
      'near', COALESCE((SELECT jsonb_agg(${leafSql('other')} || jsonb_build_object('metres', nb.metres)
                                         ORDER BY nb.metres, other.name, other.id)
                          FROM experience_border_leaves nb JOIN regions other ON other.id = nb.region_id
                         WHERE nb.experience_id = ${e}.id AND NOT nb.holds AND nb.metres <= ${reach}), '[]'::jsonb))`;
}

/**
 * The cards: one row per place asked, under the first kind in scope that
 * offers the place it is answered under (its site, for a part with no kind of
 * its own).
 */
export async function queryBorderAsks(ids: number[], ctx: BorderAsksContext): Promise<QueryResult> {
  const idsParam = `$${ctx.params.length + 1}::int[]`;
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'border-asks' AS kind, NULL::jsonb AS proposed,
           ${borderAskSql('e')} AS border_ask
    FROM experiences e
    JOIN LATERAL (
      SELECT m.* FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
       WHERE m.experience_id = ${answeringPlaceOfSql('e.id')} AND ${membershipOfferedSql('m')}
         ${ctx.membershipSourceFilter}
         AND ${ctx.membershipScopeFilter}
       ORDER BY k.display_priority, m.id
       LIMIT 1
    ) m ON true
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE e.id = ANY(${idsParam}) AND ${borderAskOpenSql('e')}
    ORDER BY e.id
  `, [...ctx.params, ids]);
}
