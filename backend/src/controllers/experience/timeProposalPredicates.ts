/**
 * Which proposals of a closure or a season the review queue asks (#2649): the
 * rule the keys phase (`reviewQueueKeys.ts`), the card and its answer
 * (`timeProposals.ts`) read alike. A module of its own so the keys phase reads
 * it without the answer's writers.
 */

import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';

/** A proposal still open (`p`, an `experience_time_proposals` row): nobody has confirmed or refused it. */
export function timeProposalOpenSql(p = 'p'): string {
  return `${p}.decided_at IS NULL AND ${p}.refused_at IS NULL`;
}

/**
 * The keys of the open proposals, one row per place a kind offers, in scope by
 * the sources of its offered memberships: a closure is the place's, so any of
 * the curators of a kind it is offered in answers it.
 */
export function timeProposalsKeysSql(rank: number, membershipScopeFilter: string): string {
  return `
    SELECT 'time-proposals', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(p.created_at), ARRAY[]::text[]
    FROM experiences e
    JOIN experience_time_proposals p ON p.experience_id = e.id
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    WHERE ${timeProposalOpenSql('p')}
      AND ${membershipOfferedSql('m')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}
