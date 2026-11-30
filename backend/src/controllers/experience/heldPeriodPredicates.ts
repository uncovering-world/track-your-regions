/**
 * Which held lists of a place's periods the review queue asks (#2649): the
 * rule the keys phase (`reviewQueueKeys.ts`), the card (`heldPeriods.ts`) and
 * its answer read alike. A module of its own so the keys phase reads it
 * without the answer's writers.
 */

import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';

/**
 * A list a run held back that is still open (`rp`, a `record_periods` row):
 * marked asked, not refused, of a membership that offers its place.
 */
export function heldPeriodOpenSql(rp = 'rp', m = 'm'): string {
  return `${rp}.asked_at IS NOT NULL AND ${rp}.refused_at IS NULL AND ${membershipOfferedSql(m)}`;
}

/** The keys of the open held lists, one row per place, in scope by the source of the record asked about. */
export function heldPeriodsKeysSql(rank: number, membershipScopeFilter: string): string {
  return `
    SELECT 'held-periods', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(rp.asked_at), ARRAY[]::text[]
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN record_periods rp ON rp.record_id = m.id
    WHERE ${heldPeriodOpenSql('rp', 'm')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}
