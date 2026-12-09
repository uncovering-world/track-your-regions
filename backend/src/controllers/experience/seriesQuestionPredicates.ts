/**
 * Which series questions the review queue asks (#2126): the rule the keys
 * phase (`reviewQueueKeys.ts`), the card (`seriesQuestions.ts`) and the answer
 * (`seriesAnswers.ts`) read alike. A module of its own so the keys phase reads
 * it without the card's reads.
 *
 * Open is unanswered, on a place not folded, with no part and no shape a
 * curator pinned: a place that gained a part or a pinned shape since the check
 * asked is answered by that.
 */

import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';

/** The series question `q` of the place `e` is open: nothing has answered it. */
export function seriesQuestionOpenSql(q = 'q', e = 'e'): string {
  return `${e}.merged_into_id IS NULL AND ${seriesQuestionUnansweredSql(q, e)}`;
}

/**
 * The series question `q` of the place `e` has no answer, no pinned shape and
 * no part to answer it: open, unless the place is folded. What *the same place
 * as …* asks again inside its merge, which may have folded the place asked.
 */
export function seriesQuestionUnansweredSql(q = 'q', e = 'e'): string {
  return `${q}.answer IS NULL AND ${e}.shape_pinned_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM experience_parts x WHERE x.whole_id = ${e}.id)`;
}

/**
 * The keys of the open questions, one row per place a kind offers, in scope by
 * the sources of its offered memberships: no curator is asked about a place no
 * reader is shown.
 */
export function seriesQuestionsKeysSql(rank: number, membershipScopeFilter: string): string {
  return `
    SELECT 'series-questions', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(q.proposed_at), ARRAY[]::text[]
    FROM experiences e
    JOIN experience_series_proposals q ON q.experience_id = e.id
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    WHERE ${seriesQuestionOpenSql('q', 'e')}
      AND ${membershipOfferedSql('m')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}
