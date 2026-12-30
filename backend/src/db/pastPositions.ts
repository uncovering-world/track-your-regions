/**
 * Where a read as of a past date finds a place that moved (#2893, ADR-0217
 * decision 11, ADR-0225 decision 19): at a past position on the days it
 * covers, and at today's site on every other day. The Arch of Neutrality as of
 * 2005 is in central Ashgabat, at its old site, and as of 2015 at its site
 * 7 km south; as of 2010, the year it moved, at both. A gap between two
 * positions, or between the last and today's site (London Bridge, 1969 to
 * 1970), reads today's site, since no position covers it.
 *
 * Today's read never asks this: it joins `experience_regions` as it did.
 * Placement keeps writing today's site only; a past position's regions are
 * read at the time of asking (`past_position_regions()`, db/init/09-placement.sql),
 * since a handful of places hold one and a past read is rare.
 *
 * A serial World Heritage site is, as of a past date, where its parts were
 * listed then (#2662): Moravian Church Settlements, inscribed in Denmark in
 * 2015 and extended to three countries in 2024, is not in the United Kingdom's
 * list as of 2015.
 */

import { MEMBERSHIPS, partRecordSql } from './membership.js';
import { listedOnlyAfterSql, type PastDays } from './readDays.js';
import { readerRegionMembershipSql } from './readerPredicates.js';

/**
 * The past position `p` surely covers every one of the days: it began by the
 * last day its start may be and ended no earlier than the first day its end
 * may be. Stored bounds (`from_first`, `until_last`) are the widest the dates
 * allow, which is what "meets" asks; "covers" asks the narrowest, so an Arch
 * that stood at its old site "until 2010" covers 2005 and not 2010, the year
 * it moved on some day of. One whose start is not known covers every day
 * before its end.
 */
const coversSql = (p: string, days: PastDays): string =>
  `(${p}.from_year IS NULL OR public.date_last(${p}.from_year, ${p}.from_month, ${p}.from_day, ${p}.from_span) <= ${days.first})
   AND public.date_first(${p}.until_year, ${p}.until_month, ${p}.until_day, ${p}.until_span) >= ${days.last}`;

/** The place `experience` stood at a past position on every one of the days, so its site today was no site of it then. */
function awayEveryDaySql(experience: string, days: PastDays): string {
  return `EXISTS (SELECT 1 FROM place_periods away
                   WHERE away.experience_id = ${experience} AND away.says = 'sited' AND ${coversSql('away', days)})`;
}

/**
 * The record `record` is a list line's of a part its site holds now: a line of
 * a place a curator took out of the site says nothing of where the site stood.
 */
export const heldPartSql = (record: string): string =>
  `(${partRecordSql(record)} AND EXISTS (SELECT 1 FROM experience_parts held WHERE held.whole_id = ${record}.whole_id AND held.part_id = ${record}.experience_id))`;

/** The sites a part joined after the days, as an int[] a statement reads once, off the few listings that begin then. */
export const grownSitesSql = (days: PastDays): string =>
  `ARRAY(SELECT DISTINCT late.whole_id FROM record_listings pl JOIN ${MEMBERSHIPS} late ON late.id = pl.record_id
                                                    WHERE pl.from_first > ${days.last} AND ${partRecordSql('late')})`;

/**
 * The serial site `site` was in the region `region` by no part the List held
 * on the days, though the site was listed: a part of it there joined later,
 * none there was listed yet, and a part elsewhere was. A part with no listing
 * of its own, or one whose start is not known, was there as long as its site.
 * A site none of whose parts was listed yet says nothing of where it stood,
 * and stays in every region: the Routes of Santiago de Compostela, whose
 * listed parts are all of 2015, is in Galicia's list as of 2010, as the
 * French Way of 1993, which no part names, was. The pairs of such a site and
 * region are read once, from the sites with a later part, and each placement
 * asks that set; those sites are an array (`grownSitesSql`), so the plan reads it once too.
 * A part joined later where its record's listing begins after the days
 * (`listedOnlyAfterSql`): Christiansfeld's fellow Gracehill, in 2024, as of 2015.
 */
export function notYetListedThereSql(site: string, region: string, days: PastDays): string {
  return `(${site}, ${region}) IN (
             SELECT here.whole_id, hr.region_id
               FROM ${MEMBERSHIPS} here JOIN experience_regions hr ON hr.experience_id = here.experience_id
              WHERE ${heldPartSql('here')}
                AND here.whole_id = ANY(${grownSitesSql(days)})
                AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} listed
                             WHERE listed.whole_id = here.whole_id AND ${heldPartSql('listed')} AND NOT ${listedOnlyAfterSql('listed', days)})
              GROUP BY here.whole_id, hr.region_id
             HAVING bool_and(${listedOnlyAfterSql('here', days)}))`;
}

/**
 * The placements of a read as of the past `days`, among the regions
 * `regionsSql` selects, as a FROM item with the columns of `experience_regions`
 * a reader's read asks (`experience_id`, `region_id`, `listing`): today's
 * placements of the places that stood at today's site on some of the days,
 * and the regions of each past position that meets them (offered, as a
 * placement of an offered point is; whether the place is shown on those days
 * is the read's own question). `worldViewSql` is the world view the regions
 * are of. A serial site is left out of a region where none of its parts was
 * listed yet (`notYetListedThereSql`), but for the section that names those,
 * which asks for them with `everyPart`.
 */
export function placementsOnDaysSql(
  regionsSql: string, worldViewSql: string, days: PastDays, { everyPart = false }: { everyPart?: boolean } = {},
): string {
  return `(SELECT er.experience_id, er.region_id, er.listing
             FROM experience_regions er
            WHERE er.region_id IN (${regionsSql}) AND NOT ${awayEveryDaySql('er.experience_id', days)}
              ${everyPart ? '' : `AND NOT ${notYetListedThereSql('er.experience_id', 'er.region_id', days)}`}
           UNION
           SELECT pp.experience_id, pp.region_id, 'offered'
             FROM past_position_regions(${worldViewSql}, ${days.first}, ${days.last}) pp
            WHERE pp.region_id IN (${regionsSql}))`;
}

/**
 * The place `experienceAlias` is in one of the regions `regionsSql` selects as
 * of the past `days`, by `readerRegionMembershipSql`: what
 * `placedInReaderRegionsSql` asks of today, asked of `placementsOnDaysSql`'s
 * rows. A set the statement reads once, never a subquery per place.
 */
export function placedOnDaysInReaderRegionsSql(
  regionsSql: string, worldViewSql: string, days: PastDays, experienceAlias = 'e',
): string {
  return `${experienceAlias}.id IN (SELECT er.experience_id FROM ${placementsOnDaysSql(regionsSql, worldViewSql, days)} er
                                     WHERE ${readerRegionMembershipSql('er')})`;
}

/**
 * Where the place `experienceAlias` stood on the days, as
 * `{"longitude", "latitude"}`, where one past position covers them all; NULL
 * where it stood at today's site on some of them (the year it moved draws it
 * there). What a past read's row carries for the map to draw it at (`stood_at`).
 */
export function stoodAtOnDaysSql(experienceAlias: string, days: PastDays): string {
  return `(SELECT jsonb_build_object('longitude', ST_X(p.location), 'latitude', ST_Y(p.location))
             FROM place_periods p
            WHERE p.experience_id = ${experienceAlias}.id AND p.says = 'sited' AND ${coversSql('p', days)}
            LIMIT 1)`;
}
