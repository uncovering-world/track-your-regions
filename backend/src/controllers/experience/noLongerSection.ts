/**
 * The section at the end of a kind's list (ADR-0217 decision 7, #2649): the
 * places of the region that no longer stand there, and the ones a list kept
 * outside the catalogue no longer names. Nelson's Pillar under Dublin's
 * Monuments & memorials, "Destroyed in 1966"; Liverpool – Maritime Mercantile
 * City under the United Kingdom's World Heritage Sites, "Delisted in 2021"; the
 * Rodin Gallery under Seoul's Art Museums, "Closed in 2016". Which memberships
 * are in it is `noLongerSql` (`db/membership.ts`); this file reads them, one
 * row per membership, with the mark that says what ended.
 *
 * Read beside the region's list rather than in it, so today's list, its count
 * and its markers stay what stands and is listed (decision 6). The section is
 * small: almost no region holds one.
 */

import { canCurateExperienceSql } from '../../middleware/auth.js';
import { KINDS, MEMBERSHIPS, listKeptOutsideSql, noLongerSql } from '../../db/membership.js';
import { readerRegionMembershipSql, stoodPeriodSql } from '../../db/readerPredicates.js';
import { tickableSql } from '../../db/visits.js';
import { notRejectedInSql, rowColumnsSql } from './experienceRegionQuery.js';

/**
 * What ended, for a membership in its section, as `json`: the place's own
 * standing first, then the membership's in its kind, then its listing
 * (place end > own closure > delisting), each with the end of its last period,
 * how it ended where a standing period says, and whether a visit can be
 * recorded (`tickable`: the place stood on a day since 1900, as the tick is
 * held to, `tickableSql`; an end with no date stays tickable, ADR-0217
 * decision 6, and a membership's own end never stops one, ADR-0225 decision
 * 42). `membership` and `place` are the `source_records` and `experiences`
 * aliases.
 */
export function noLongerMarkSql(membership = 'm', place = 'e'): string {
  const end = (alias: string) => `${alias}.until_year AS year, ${alias}.until_month AS month, ${alias}.until_day AS day,
               ${alias}.until_span AS span, ${alias}.until_circa AS circa`;
  return `(SELECT json_build_object(
             'cause', mark.cause, 'ending', mark.ending,
             'until', CASE WHEN mark.year IS NULL THEN NULL ELSE json_build_object(
               'year', mark.year, 'month', mark.month, 'day', mark.day, 'span', mark.span, 'circa', mark.circa) END,
             'tickable', ${tickableSql(`${place}.id`)},
             'kept_outside', ${listKeptOutsideSql(membership)})
           FROM (
             SELECT 'place' AS cause, 1 AS rank, pp.ordinal, pp.ending, ${end('pp')}
               FROM place_periods pp
              WHERE pp.experience_id = ${place}.id AND pp.kind_id IS NULL AND ${stoodPeriodSql('pp')} AND pp.ended AND ${place}.gone
             UNION ALL
             SELECT 'kind', 2, kp.ordinal, kp.ending, ${end('kp')}
               FROM place_periods kp
              WHERE kp.experience_id = ${place}.id AND kp.kind_id = ${membership}.kind_id AND ${stoodPeriodSql('kp')} AND kp.ended
                AND ${membership}.gone
             UNION ALL
             SELECT 'delisted', 3, rl.ordinal, rl.ending, ${end('rl')}
               FROM record_listings rl
              WHERE rl.record_id = ${membership}.id AND rl.ended AND ${membership}.source_membership = 'former'
           ) mark
          ORDER BY mark.rank, mark.ordinal DESC
          LIMIT 1)`;
}

/**
 * The statement that reads a region's sections, and its parameters: one row
 * per membership in its kind's section (`noLongerSql`), placed in the region
 * the way its list places a row (`readerRegionMembershipSql`) and not rejected
 * there, with the columns of a list's row and its mark (`no_longer`). The row's
 * kind is the section's; its `kinds` name every kind the place is offered in.
 * Ordered by kind, then name, as the list's groups are. `userId` binds `$2`
 * for a curator's `can_curate`, as the list's rows carry it.
 */
export function noLongerQuery(opts: {
  regionId: number;
  includeChildren: boolean;
  userId?: number;
  curateAs?: 'admin' | 'curator';
}): { query: string; params: number[] } {
  const { regionId, includeChildren, userId, curateAs } = opts;
  let canCurateSelect = '';
  if (curateAs === 'admin') canCurateSelect = ', TRUE AS can_curate';
  else if (curateAs === 'curator' && userId) canCurateSelect = `, ${canCurateExperienceSql('$2')} AS can_curate`;
  const regions = includeChildren ? 'SELECT id FROM descendant_regions' : 'SELECT $1::int';
  const descendants = includeChildren
    ? `WITH RECURSIVE descendant_regions AS (
        SELECT id FROM regions WHERE id = $1
        UNION ALL
        SELECT r.id FROM regions r JOIN descendant_regions dr ON r.parent_region_id = dr.id
      )`
    : '';
  const query = `
      ${descendants}
      ${rowColumnsSql('NULL', '', canCurateSelect, true)},
        ${noLongerMarkSql('m', 'e')} AS no_longer
      FROM (
        SELECT DISTINCT sm.id
          FROM experience_regions er
          JOIN experiences se ON se.id = er.experience_id
          JOIN ${MEMBERSHIPS} sm ON sm.experience_id = se.id
         WHERE er.region_id IN (${regions}) AND ${readerRegionMembershipSql('er')}
           AND ${noLongerSql('sm')}
           AND ${notRejectedInSql(regions, 'se')}
      ) section
      JOIN ${MEMBERSHIPS} m ON m.id = section.id
      JOIN experiences e ON e.id = m.experience_id
      JOIN ${KINDS} k ON k.id = m.kind_id
      ORDER BY k.display_priority, k.id, e.name, e.id`;
  return { query, params: canCurateSelect.includes('$2') && userId ? [regionId, userId] : [regionId] };
}
