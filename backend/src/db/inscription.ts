/**
 * What the list says of a World Heritage Site, as a read asks for it (#2648).
 *
 * It is held on the site's World Heritage membership, in the tables of
 * `db/init/10-world-heritage.sql`, never on the place. A reader is shown it
 * while that membership is offered and listed, today or on the days of a past
 * read: a site a curator confirms UNESCO delisted (`former`, which the schema
 * derives from its listings) shows neither a danger badge nor an inscription
 * year today, since Liverpool was on the danger list when it was delisted in
 * 2021 and a badge now would claim a stay that ended. A membership a run merely did not see (`missing_since`, not yet
 * judged) keeps both, since a source outage must not change what a reader sees
 * (`readerPredicates.ts`). Placement reads the inscribed area whatever the
 * membership's state: how far a site reaches is a fact about the ground.
 *
 * A component's record in its site holds the component's own areas in the same
 * table (#2811), so having a row never says a place is a World Heritage Site:
 * each read here picks the site's membership by its kind first.
 * `areaFaultsSql` reads the two together, and says where they do not add up.
 */

import { componentRecordSql, MEMBERSHIPS, membershipOfferedSql, WORLD_HERITAGE_KIND_ID } from './membership.js';
import { TODAY, listedSql, type ReadDays } from './readDays.js';

/** World Heritage Sites, the kind whose membership holds a site's inscription. */
export { WORLD_HERITAGE_KIND_ID };
/** UNESCO, the source whose record of a site holds what the List says of it. */
export const UNESCO_SOURCE_ID = 1;

/** The place's World Heritage membership a reader is shown on the days, as `wh`, for a subquery's FROM and WHERE. */
const shownRecord = (experience: string, days: ReadDays): { from: string; where: string } => ({
  from: `${MEMBERSHIPS} wh`,
  where: `wh.experience_id = ${experience}.id AND wh.kind_id = ${WORLD_HERITAGE_KIND_ID}
              AND ${membershipOfferedSql('wh')} AND ${listedSql('wh', days)}`,
});

/**
 * The stays on the Danger List a read of the days shows, as `d`: today the open
 * one, and as of a past span one that meets it by its outer days, as a ruin's
 * mark is read (`conditionMarksSql`). The Old City of Dubrovnik was on the list
 * from 1991 to 1998: badged as of 1995 and not today, while Aleppo, on it since
 * 2013, is not as of 1995. An end whose day is not known keeps the stay on
 * every later past list, since `period_meets()` reads it as reaching for ever.
 */
const dangerStays = (experience: string, days: ReadDays): string => {
  const { from, where } = shownRecord(experience, days);
  const onDays = days === TODAY ? 'NOT d.ended' : `period_meets(d.from_first, d.ended, d.until_last, ${days.first}, ${days.last})`;
  return `FROM ${from} JOIN record_danger_periods d ON d.record_id = wh.id
            WHERE ${where} AND ${onDays}`;
};

/** Whether the site is on the List of World Heritage in Danger on the days, as a `boolean`. */
export function inDangerSql(experience: string, days: ReadDays): string {
  return `EXISTS (SELECT 1 ${dangerStays(experience, days)})`;
}

/**
 * The year the stay of `inDangerSql` began, as an `integer`, or NULL where there
 * is none or its year is not known. A past year may meet two stays: the one begun
 * last is said.
 */
export function dangerSinceSql(experience: string, days: ReadDays): string {
  return `(SELECT d.from_year ${dangerStays(experience, days)}
            ORDER BY d.from_first DESC NULLS LAST LIMIT 1)`;
}

/**
 * The year the site was inscribed, as `text` ("1996"), while it is listed:
 * the open listing's start, or NULL where the place holds no listed World
 * Heritage membership or the list gives no year.
 */
export function inscribedYearSql(experience = 'e'): string {
  const { from, where } = shownRecord(experience, TODAY);
  return `(SELECT l.from_year::text FROM ${from} JOIN record_listings l ON l.record_id = wh.id
            WHERE ${where} AND NOT l.ended)`;
}

/**
 * The area UNESCO inscribed, in hectares, as a `numeric`, or NULL where the
 * place holds no World Heritage membership or the list states no area.
 */
export function inscribedAreaSql(experience = 'e'): string {
  return `(SELECT i.area_ha FROM ${MEMBERSHIPS} wh JOIN record_heritage_inscriptions i ON i.record_id = wh.id
            WHERE wh.experience_id = ${experience}.id AND wh.kind_id = ${WORLD_HERITAGE_KIND_ID})`;
}

/** What the areas of a site's components must add up to, as shares of the property's area. */
const AREAS_ADD_UP = { from: 0.9, to: 1.1 };

/** Why a site's areas are no yardstick, the plainest cause first (`areaFaultsSql`). */
export type AreaFault = 'component-over' | 'component-equal' | 'sum-off' | 'no-property-area';

/**
 * The serial sites whose areas are no yardstick (#2811), one row a site with
 * its cause, as a query to read `FROM`. The figures are copied by hand from
 * UNESCO's pages, and one slip spoils a site's comparison, so nothing measures
 * by them where, in this order:
 *
 * - `component-over`: a component is larger than its property. Monte Albán is
 *   given 400,000 ha of a property of 4,375;
 * - `component-equal`: a component is given the property's own figure to the
 *   last digit, the whole copied onto the part: the Jesuit Block of Córdoba.
 *   The Rideau Canal's 21,427.07 ha of 21,454.81 are near it and right, since
 *   its forts make up the rest;
 * - `sum-off`: the components do not add up to the property within a tenth
 *   (`AREAS_ADD_UP`). Too much is too much whatever part of them has an area,
 *   while too little is known only once every one has. The Rainforests of the
 *   Atsinanana add up to 3.4 times the property, since one item stands for the
 *   six parcels of Masoala and its whole area is read onto each;
 * - `no-property-area`: the components have areas and the property none, so
 *   nothing tells whether they are right: the Works of Antoni Gaudí.
 *
 * Read of the lines the list still gives. A site of one line is its own
 * component (Shulgan-Tash), whose area is the property's by nature, and a site
 * whose components are given no area (Saint Petersburg) has nothing to doubt.
 */
export function areaFaultsSql(): string {
  return `SELECT judged.* FROM (
      SELECT sums.*, CASE WHEN sums.property_ha IS NULL THEN 'no-property-area'
                          WHEN sums.largest_ha > sums.property_ha THEN 'component-over'
                          WHEN sums.largest_ha = sums.property_ha THEN 'component-equal'
                          WHEN sums.components_ha > ${AREAS_ADD_UP.to} * sums.property_ha
                            OR (sums.measured = sums.components AND sums.components_ha < ${AREAS_ADD_UP.from} * sums.property_ha)
                            THEN 'sum-off' END AS cause
        FROM (SELECT site.id AS site_id, ${inscribedAreaSql('site')} AS property_ha,
                     count(*) AS components, count(part.area_ha) AS measured, sum(part.area_ha) AS components_ha,
                     max(part.area_ha) AS largest_ha,
                     (array_agg(rec.id ORDER BY part.area_ha DESC NULLS LAST, rec.id))[1] AS largest_record_id
                FROM ${MEMBERSHIPS} rec
                JOIN experiences site ON site.id = rec.whole_id
                LEFT JOIN record_heritage_inscriptions part ON part.record_id = rec.id
               WHERE ${componentRecordSql('rec')} AND rec.missing_since IS NULL AND rec.source_membership = 'present'
               GROUP BY site.id
              HAVING count(*) > 1 AND count(part.area_ha) > 0) sums) judged
     WHERE judged.cause IS NOT NULL`;
}

/** Whether a check may measure by the areas of the site `site` (an id): `areaFaultsSql` finds nothing wrong with them. */
export function areasAreYardstickSql(site: string): string {
  return `${site} NOT IN (SELECT fault.site_id FROM (${areaFaultsSql()}) fault)`;
}

/** One end of a period row as the card reads it: the day and the statement that states it. */
const dayJson = (alias: string, end: 'from' | 'until') => `CASE WHEN ${alias}.${end}_year IS NULL THEN NULL ELSE
  jsonb_build_object('year', ${alias}.${end}_year, 'month', ${alias}.${end}_month, 'day', ${alias}.${end}_day,
                     'statement', ${alias}.${end}_statement) END`;

/**
 * What the List says of the site whose World Heritage membership is `m`, as
 * an arrival card shows it (#2648): its listings and danger stays, each end
 * with the statement that dates it, its criteria and its area; NULL for a
 * membership of any other kind. Liverpool arrives with its listing from 2004
 * to 21 July 2021, its stay from 2012, criteria (ii)(iii)(iv) and 136 ha.
 */
export function heritageFactsSql(m = 'm'): string {
  const periods = (table: string, extra: string) => `COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'from', ${dayJson('p', 'from')}, 'ended', p.ended, 'until', ${dayJson('p', 'until')}${extra}) ORDER BY p.ordinal)
    FROM ${table} p WHERE p.record_id = ${m}.id), '[]'::jsonb)`;
  return `(SELECT jsonb_build_object(
      'criteria', to_jsonb(i.criteria), 'area_ha', i.area_ha,
      'listings', ${periods('record_listings', ", 'ending', p.ending")},
      'stays', ${periods('record_danger_periods', '')})
    FROM experience_kinds k LEFT JOIN record_heritage_inscriptions i ON i.record_id = ${m}.id
    WHERE k.id = ${m}.kind_id AND k.list_kept_outside AND ${m}.source_id = ${UNESCO_SOURCE_ID})`;
}
