/**
 * Which places the border ask asks (#2999, ADR-0252): the rule the keys phase
 * (`reviewQueueKeys.ts`), the card (`borderAsks.ts`) and the answer
 * (`borderAskAnswers.ts`) read alike. A module of its own so the keys phase reads
 * it without the card's reads.
 *
 * A point place within `near_border_m()` of another leaf of the base-layer
 * world view may stand on the wrong side of a line: its point is off, or the
 * provider's line is. Placement writes the leaves near each point
 * (`experience_border_leaves`), so the queue reads no distance. The reach is
 * 400 m, and 1,400 m where the point is approximate (`pinRoughSql`): the
 * Darresham chapel, 262 m inside GADM's Nakhchivan, is asked, and so is
 * Drobeta, given by the list on a point it shares with Trajan's Bridge, 258 m
 * inside Serbia; Castel Sant'Angelo, 657 m from the Vatican's wall, is not.
 *
 * An answer closes the ask while the place stands on the point it was given on
 * and the leaves near it are as they were (`borderLeavesNowSql`): a moved point
 * or a redrawn line asks again.
 */

import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { pinRoughSql } from '../../db/placePins.js';
import { answeringPlaceOfSql } from '../../db/placeWholes.js';
import { readerRegionMembershipSql } from '../../db/readerPredicates.js';
import { borderLeavesNowSql } from '../../db/borderAnswerWriter.js';

/** Another leaf lies within the reach of the place `e`'s point: 400 m, or 1,400 m for an approximate one. */
function nearAnotherLeafSql(e: string): string {
  return `EXISTS (SELECT 1 FROM experience_border_leaves near_leaf
                   WHERE near_leaf.experience_id = ${e}.id AND NOT near_leaf.holds
                     AND near_leaf.metres <= near_border_m(${pinRoughSql(e)}))`;
}

/** The place `e`'s answer still holds: given on the point it stands on, with the leaves near it as they are. */
export function borderAnswerHoldsSql(e: string): string {
  const leavesNow = borderLeavesNowSql(`${e}.id`);
  return `EXISTS (SELECT 1 FROM experience_border_answers held_answer
                   WHERE held_answer.experience_id = ${e}.id AND ST_Equals(held_answer.location, ${e}.pin)
                     AND held_answer.leaves = ${leavesNow})`;
}

/**
 * The place `e` is asked which side of a border it is on: not folded into
 * another, not missing, found by readers somewhere, near another leaf, and
 * with no answer that still holds. Placement writes leaves for a place of
 * shape `point` alone, and only where its own line or outline does not place
 * it (`place_border_leaves_expected()`), so an area or a line is never asked,
 * nor a point drawn with a line or an outline that places it (Glienicke
 * Bridge, in Berlin and in Brandenburg by its line over the Havel), nor a
 * point no leaf holds, or two do (the held-by-no-region check lists that one).
 */
export function borderAskOpenSql(e = 'e'): string {
  return `${e}.merged_into_id IS NULL AND ${e}.missing_since IS NULL
      AND EXISTS (SELECT 1 FROM experience_regions shown WHERE shown.experience_id = ${e}.id
                     AND ${readerRegionMembershipSql('shown')})
      AND ${nearAnotherLeafSql(e)}
      AND NOT ${borderAnswerHoldsSql(e)}`;
}

/**
 * The keys of the open asks, one row per place, in scope by the sources of
 * the offered memberships of the place it is answered under (its site, for a
 * part with no kind of its own, as the coordinate correction is), and
 * undated: no run asked it, its line and its point did.
 */
export function borderAsksKeysSql(rank: number, membershipScopeFilter: string): string {
  return `
    SELECT 'border-asks', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           NULL, ARRAY[]::text[]
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = ${answeringPlaceOfSql('e.id')}
    WHERE e.id IN (SELECT asked.experience_id FROM experience_border_leaves asked WHERE NOT asked.holds)
      AND ${borderAskOpenSql('e')}
      AND ${membershipOfferedSql('m')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}
