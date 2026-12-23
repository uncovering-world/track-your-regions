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
 *
 * A list read as of a past year has its sections as of that year
 * (`noLongerOnDaySql`), and one more for a list kept outside the catalogue:
 * what it listed only later (`notYetListedSql`), Machu Picchu under Peru's
 * World Heritage Sites as of 1980, "Inscribed in 1983", or listed only later in
 * this region, "Extended in 2024".
 */

import { canCurateExperienceSql } from '../../middleware/auth.js';
import { KINDS, MEMBERSHIPS, listKeptOutsideSql, noLongerSql } from '../../db/membership.js';
import {
  listedOnDaysSql, noLongerOnDaySql, notYetListedSql, readerRegionMembershipSql, shownOnDaySql, standsOnDaysSql,
  stoodAtLevelOnDaysSql, stoodPeriodSql, yearDaysSql, type ReadDays,
} from '../../db/readerPredicates.js';
import { tickableSql } from '../../db/visits.js';
import { heldPartSql, notYetListedThereSql, placementsOnDaysSql } from '../../db/pastPositions.js';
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
 * aliases. As of past `days`, what had ended before them: the Cathedral of
 * Christ the Saviour as of 1980, "Destroyed in 1931", though it stands today.
 */
export function noLongerMarkSql(membership = 'm', place = 'e', days?: ReadDays): string {
  const placeEnded = days
    ? `pp.until_last < ${days.first} AND NOT ${stoodAtLevelOnDaysSql(membership, 'place', days)}` : `${place}.gone`;
  const kindEnded = days ? `kp.until_last < ${days.first} AND NOT ${standsOnDaysSql(membership, days)}` : `${membership}.gone`;
  const delisted = days
    ? `rl.until_last < ${days.first} AND NOT ${listedOnDaysSql(membership, days)}` : `${membership}.source_membership = 'former'`;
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
              WHERE pp.experience_id = ${place}.id AND pp.kind_id IS NULL AND ${stoodPeriodSql('pp')} AND pp.ended AND ${placeEnded}
             UNION ALL
             SELECT 'kind', 2, kp.ordinal, kp.ending, ${end('kp')}
               FROM place_periods kp
              WHERE kp.experience_id = ${place}.id AND kp.kind_id = ${membership}.kind_id AND ${stoodPeriodSql('kp')} AND kp.ended
                AND ${kindEnded}
             UNION ALL
             SELECT 'delisted', 3, rl.ordinal, rl.ending, ${end('rl')}
               FROM record_listings rl
              WHERE rl.record_id = ${membership}.id AND rl.ended AND ${delisted}
           ) mark
          ORDER BY mark.rank, mark.ordinal DESC
          LIMIT 1)`;
}

/**
 * When a membership not yet listed as of past `days` was listed, as `json`:
 * the start of its first listing after them, to its precision (Machu Picchu,
 * 1983), else of the first of its parts in the region `regionSql` listed after
 * them (`extension`: Moravian Church Settlements in the United Kingdom, 2024).
 * `membership` is the `source_records` alias.
 */
export function notYetMarkSql(membership: string, days: ReadDays, regionSql = '$1'): string {
  return `(SELECT json_build_object('extension', ny.record_id <> ${membership}.id, 'from', json_build_object(
             'year', ny.from_year, 'month', ny.from_month, 'day', ny.from_day, 'span', ny.from_span, 'circa', ny.from_circa))
           FROM record_listings ny
          WHERE ny.from_first > ${days.last}
            AND (ny.record_id = ${membership}.id
                 OR ny.record_id IN (SELECT np.id FROM ${MEMBERSHIPS} np
                                       JOIN experience_regions nr ON nr.experience_id = np.experience_id AND nr.region_id = ${regionSql}
                                      WHERE np.whole_id = ${membership}.experience_id AND ${heldPartSql('np')}))
          ORDER BY ny.record_id <> ${membership}.id, ny.from_first, ny.ordinal
          LIMIT 1)`;
}

/** Which of a region's sections a statement reads: today's, or one as of a past year. */
export type SectionRead = { section: 'no-longer'; year?: number } | { section: 'not-yet'; year: number };

/**
 * The statement that reads a region's sections, and its parameters: one row
 * per membership in its kind's section (`noLongerSql`), placed in the region
 * the way its list places a row (`readerRegionMembershipSql`) and not rejected
 * there, with the columns of a list's row and its mark (`no_longer`). The row's
 * kind is the section's; its `kinds` name every kind the place is offered in.
 * Ordered by kind, then name, as the list's groups are. `userId` binds `$2`
 * for a curator's `can_curate`, as the list's rows carry it.
 *
 * As of a past year (`read`), the sections of that year: what was no longer
 * there or listed then (`noLongerOnDaySql`), or what was not yet listed
 * (`notYetListedSql`), or not yet in this region, whose parts joined a listed
 * site later (`notYetListedThereSql`, #2662), with its mark (`not_yet`). The
 * year binds after those, and `kindId`, where one kind's section is asked for, last.
 */
export function noLongerQuery(opts: {
  regionId: number;
  includeChildren: boolean;
  userId?: number;
  curateAs?: 'admin' | 'curator';
  read?: SectionRead;
  kindId?: number;
}): { query: string; params: number[] } {
  const { regionId, includeChildren, userId, curateAs, read = { section: 'no-longer' }, kindId } = opts;
  let canCurateSelect = '';
  if (curateAs === 'admin') canCurateSelect = ', TRUE AS can_curate';
  else if (curateAs === 'curator' && userId) canCurateSelect = `, ${canCurateExperienceSql('$2')} AS can_curate`;
  const params = canCurateSelect.includes('$2') && userId ? [regionId, userId] : [regionId];
  const days = read.year === undefined ? undefined : yearDaysSql(`$${params.length + 1}`);
  if (read.year !== undefined) params.push(read.year);
  const ofKind = kindId === undefined ? '' : `AND sm.kind_id = $${params.push(kindId)}`;
  const regions = includeChildren ? 'SELECT id FROM descendant_regions' : 'SELECT $1::int';
  const descendants = includeChildren
    ? `WITH RECURSIVE descendant_regions AS (
        SELECT id FROM regions WHERE id = $1
        UNION ALL
        SELECT r.id FROM regions r JOIN descendant_regions dr ON r.parent_region_id = dr.id
      )`
    : '';
  // As of a past year a place that moved is where it stood then (#2893), as the list and its counts place it.
  const placed = days ? placementsOnDaysSql(regions, '(SELECT world_view_id FROM regions WHERE id = $1)', days, { everyPart: true }) : 'experience_regions';
  const query = `
      ${descendants}
      ${rowColumnsSql('NULL', '', canCurateSelect, true, undefined, days)},
        ${sectionMarkSql(read.section, days)}
      FROM (
        SELECT DISTINCT sm.id
          FROM ${placed} er
          JOIN experiences se ON se.id = er.experience_id
          JOIN ${MEMBERSHIPS} sm ON sm.experience_id = se.id
         WHERE er.region_id IN (${regions}) AND ${readerRegionMembershipSql('er')}
           AND ${sectionSql(read.section, days)}
           AND ${notRejectedInSql(regions, 'se')}
           ${ofKind}
      ) section
      JOIN ${MEMBERSHIPS} m ON m.id = section.id
      JOIN experiences e ON e.id = m.experience_id
      JOIN ${KINDS} k ON k.id = m.kind_id
      ORDER BY k.display_priority, k.id, e.name, e.id`;
  return { query, params };
}

/** The memberships of a section over `sm` in the region `$1`: today's no-longer section, or one as of the past `days`. */
function sectionSql(section: SectionRead['section'], days?: ReadDays): string {
  if (!days) return noLongerSql('sm');
  if (section !== 'not-yet') return noLongerOnDaySql('sm', days);
  return `((${notYetListedSql('sm', days)})
           OR (${notYetListedThereSql('sm.experience_id', '$1', days)} AND ${listKeptOutsideSql('sm')} AND ${shownOnDaySql('sm', days)}))`;
}

/** The mark a section's row carries, over `m` and `e`. */
function sectionMarkSql(section: SectionRead['section'], days?: ReadDays): string {
  if (section === 'not-yet' && days) return `${notYetMarkSql('m', days)} AS not_yet`;
  return `${noLongerMarkSql('m', 'e', days)} AS no_longer`;
}
