/**
 * Which works a run placed nowhere are asked about (#1751, ADR-0345), one rule
 * for the queue's keys, the card and the answer.
 */

import { curatorUnrestrictedScopeExists } from '../../middleware/auth.js';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { offeredLinkSql } from '../../db/readerPredicates.js';

/**
 * The work `u` is a question: nobody has answered it, nothing shows it at a
 * place today, and its item is no place of the catalogue itself. A link a run
 * withdrew or a curator refused shows it nowhere; one that waits for a curator
 * is a question already. Asked where it is
 * read, since another kind's run may place the work after the museums' run
 * could not.
 */
export function unplacedWorkOpenSql(u: string): string {
  return `(${u}.answer IS NULL
    AND NOT EXISTS (SELECT 1 FROM treasures t JOIN experience_treasures et ON et.treasure_id = t.id
                     WHERE t.external_id = ${u}.item AND ${offeredLinkSql('et')} AND et.refused_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec WHERE rec.external_id = ${u}.item)
    AND NOT EXISTS (SELECT 1 FROM place_identifiers pi
                     WHERE pi.scheme = 'wikidata' AND pi.claims_identity AND pi.value = ${u}.item))`;
}

/**
 * The keys of the open questions. A question here is about no place, so its
 * id is the row's below zero: no place has such a number, and what reads a
 * key's id as a place's (the region chip, the map) finds none. A work lies in
 * no region, so only a curator of every region is asked.
 */
export function unplacedWorksKeysSql(rank: number, isAdmin: boolean): string {
  return `
    SELECT 'unplaced-works', ${rank}, -m.id, m.name, ARRAY[m.source_id], m.sync_log_id, m.asked_at, ARRAY[]::text[]
    FROM unplaced_works m
    WHERE ${unplacedWorkOpenSql('m')}
      AND ${isAdmin ? 'TRUE' : curatorUnrestrictedScopeExists('m.source_id')}`;
}

/** Whether the caller may be asked about the work the queue lists as `id`: a curator of every region, as its key is. */
export async function unplacedWorkInScope(userId: number, userRole: Express.User['role'], id: number): Promise<boolean> {
  if (userRole === 'admin') return true;
  const { rows } = await pool.query(
    `SELECT 1 FROM unplaced_works m WHERE m.id = -$2::int AND ${curatorUnrestrictedScopeExists('m.source_id')}`, [userId, id]);
  return rows.length > 0;
}
