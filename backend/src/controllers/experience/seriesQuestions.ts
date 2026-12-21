/**
 * The series card (#2126, mock M1): a place the series check asks about,
 * "Is the Catacombs of Rome one place, or a group of places?". Wikidata names
 * 43 parts of its item, 20.1 km apart, and four of them are catalogue places:
 * Domitilla, Priscilla, Callixtus and San Sebastiano. The card reads what the
 * check read, kept on the question row, and offers those places as the
 * group's parts; the answer is `seriesAnswers.ts`.
 *
 * Which questions are open is `seriesQuestionOpenSql`
 * (`seriesQuestionPredicates.ts`), the rule the keys phase, the card and the
 * answer read alike.
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { CURATOR_SCOPED_REGIONS_CTE, canCurateExperienceSql } from '../../middleware/auth.js';
import { seriesItemSql } from '../../services/sync/seriesCandidates.js';
import { READ_AS_GROUP } from '../../services/sync/visit/visitQuestions.js';
import { newestReadingSql } from '../../services/sync/visit/visitSuggestions.js';
import { partPlaceSql, placeOf, wikidataPartsOfferedSql, type PartPlaceRow } from './partRecordRead.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { seriesQuestionOpenSql } from './seriesQuestionPredicates.js';

/** The filters every card statement of the page carries, the parameters they bind, and who asks. */
export interface SeriesQuestionsContext {
  params: unknown[];
  membershipSourceFilter: string;
  membershipScopeFilter: string;
  isAdmin: boolean;
}

/**
 * The cards: one row per open question, under the first kind in scope that
 * offers the place. Its members are the catalogue places among its item's
 * parts that the caller may be shown, nearest first, each saying whether the
 * caller may make it a part.
 */
export async function querySeriesQuestions(ids: number[], ctx: SeriesQuestionsContext): Promise<QueryResult> {
  const idsParam = `$${ctx.params.length + 1}::int[]`;
  const caller = { user: '$1' as const, admin: ctx.isAdmin ? 'TRUE' : 'FALSE' };
  const distance = 'ST_Distance(o.pin::geography, e.pin::geography)';
  const result = await pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'series-questions' AS kind, NULL::jsonb AS proposed,
           jsonb_build_object(
             'item', ${seriesItemSql('e')}, 'askedAt', q.proposed_at, 'readAt', q.read_at, 'parts', q.parts,
             'partsNamed', CASE WHEN q.parts <= 5 THEN COALESCE((
               SELECT jsonb_agg(jsonb_build_object('item', a.item, 'label', a.label))
                 FROM jsonb_to_recordset(q.named_parts) a(item text, label text)), '[]'::jsonb) ELSE '[]'::jsonb END,
             'hasCandidates', COALESCE(q.named_parts->0 ? 'parent', false),
             'partsSpreadM', q.parts_spread_m, 'nearestPartM', q.nearest_part_m, 'ownSpreadM', q.own_spread_m,
             'groupClass', CASE WHEN q.group_class IS NOT NULL
                                THEN jsonb_build_object('item', q.group_class, 'label', q.group_class_label) END,
             -- The reading the check asked it by, where it asked by that alone, as the place stands.
             'readAsGroup', CASE WHEN q.found_by = 'read_as_group' THEN (
               SELECT (r.n->>'confidence')::float8 FROM (SELECT ${newestReadingSql('e')} AS n) r
                WHERE r.n->>'reading' = '${READ_AS_GROUP}') END,
             'members', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'place', ${partPlaceSql('o', 'e.id')}, 'item', ${wikidataItemSql('o')},
                          'distanceM', round(${distance}),
                          'inScope', (${caller.admin} OR ${canCurateExperienceSql(caller.user, 'o')}))
                          ORDER BY ${distance} NULLS LAST, o.id)
                   FROM experiences o
                  -- A place a curator kept out of it is put back from its card, never by the answer.
                  WHERE ${wikidataPartsOfferedSql('q', 'e', 'o', caller)}), '[]'::jsonb)
           ) AS series_question
    FROM experiences e
    JOIN experience_series_proposals q ON q.experience_id = e.id
    JOIN LATERAL (
      SELECT m.* FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
       WHERE m.experience_id = e.id AND ${membershipOfferedSql('m')}
         ${ctx.membershipSourceFilter}
         AND ${ctx.membershipScopeFilter}
       ORDER BY k.display_priority, m.id
       LIMIT 1
    ) m ON true
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE e.id = ANY(${idsParam}) AND ${seriesQuestionOpenSql('q', 'e')}
    ORDER BY e.id
  `, [...ctx.params, ids]);
  // A member's picture credit as every other row's: read off its metadata.
  for (const row of result.rows as Array<{ series_question: { members: Array<{ place: PartPlaceRow }> } }>) {
    for (const member of row.series_question.members) member.place = placeOf(member.place) as unknown as PartPlaceRow;
  }
  return result;
}

/** The Wikidata item the place `o` is known by, the one its identity claims. */
function wikidataItemSql(o: string): string {
  return `(SELECT pi.value FROM place_identifiers pi
            WHERE pi.experience_id = ${o}.id AND pi.scheme = 'wikidata' AND pi.claims_identity ORDER BY pi.value LIMIT 1)`;
}
