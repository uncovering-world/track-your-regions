/**
 * The review queue's question about what replaced a place (#3022, ADR-0225
 * decision 21): Wikidata says St. Peter's Basilica stands where Old St. Peter's
 * Basilica stood, and a curator says yes or no (`successorProposals.ts`). One
 * card a gone place, with every successor proposed for it: the Second Temple
 * has two. The answer is the place dialog's own (`successorController.ts`).
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, membershipOfferedSql, rowKindJoinSql } from '../../db/membership.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import { TODAY } from '../../db/readDays.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { proposedSuccessorsJsonSql } from './successorRead.js';

/** The curator's scope over the place whose id is `placeId`, by the source of the membership `m`. */
type ScopeOf = (placeId: string) => string;

/** The pair is this curator's to answer: they hold its successor too, by any membership readers are offered it in. */
const holdsSuccessorSql = (successorId: string, scopeOf: ScopeOf): string => `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                   WHERE m.experience_id = ${successorId} AND ${membershipOfferedSql('m')} AND ${scopeOf(successorId)})`;

/**
 * The keys of the open proposals, one row a gone place, dated by its newest.
 * In scope where both places are, by the source of any offered membership of
 * each, since the answer is said on both. The run's pass names no log, so the
 * row is never set aside with a batch.
 */
export function successorsKeysSql(rank: number, scopeOf: ScopeOf): string {
  return `
    SELECT 'successors', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(rel.proposed_at), ARRAY[]::text[]
    FROM experience_relations rel
    JOIN experiences e ON e.id = rel.from_id
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id AND ${membershipOfferedSql('m')}
    WHERE rel.relation = 'replaced_by' AND rel.state = 'proposed'
      AND ${scopeOf('e.id')}
      AND ${holdsSuccessorSql('rel.to_id', scopeOf)}
    GROUP BY e.id, e.name`;
}

/** The cards of `ids`, each with the successors still asked about that the curator `userId` holds: a pair they cannot answer is not on their card. */
export async function querySuccessors(ids: number[], userId: number, scopeOf: ScopeOf): Promise<QueryResult> {
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'successors' AS kind, NULL::jsonb AS proposed,
           ${proposedSuccessorsJsonSql('e', successorId => holdsSuccessorSql(successorId, scopeOf))} AS successor_proposals
      FROM experiences e
      ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
     WHERE e.id = ANY($2::int[])
     ORDER BY e.id
  `, [userId, ids]);
}
