/**
 * What the list says of a World Heritage Site, as a read asks for it (#2648).
 *
 * It is held on the site's World Heritage membership, in the tables of
 * `db/init/10-world-heritage.sql`, never on the place. A reader is shown it
 * while that membership is offered and listed: a site a curator confirms UNESCO
 * delisted (`former`, which the schema derives from its listings) shows neither
 * a danger badge nor an inscription year, since Liverpool was on the danger
 * list when it was delisted in 2021 and a badge then would claim a stay that
 * ended. A membership a run merely did not see (`missing_since`, not yet
 * judged) keeps both, since a source outage must not change what a reader sees
 * (`readerPredicates.ts`). Placement reads the inscribed area whatever the
 * membership's state: how far a site reaches is a fact about the ground.
 */

import { MEMBERSHIPS, membershipOfferedSql } from './membership.js';

/** World Heritage Sites, the kind whose membership holds a site's inscription. */
export const WORLD_HERITAGE_KIND_ID = 1;
/** UNESCO, the source whose record of a site holds what the List says of it. */
export const UNESCO_SOURCE_ID = 1;

/** The place's World Heritage membership a reader is shown, as `wh`, for a subquery's FROM and WHERE. */
const shownRecord = (experience: string): { from: string; where: string } => ({
  from: `${MEMBERSHIPS} wh`,
  where: `wh.experience_id = ${experience}.id AND wh.kind_id = ${WORLD_HERITAGE_KIND_ID}
              AND ${membershipOfferedSql('wh')} AND wh.source_membership = 'present'`,
});

/** Whether the site stands on the List of World Heritage in Danger today, as a `boolean`: a stay is open. */
export function inDangerSql(experience = 'e'): string {
  const { from, where } = shownRecord(experience);
  return `EXISTS (SELECT 1 FROM ${from} JOIN record_danger_periods d ON d.record_id = wh.id
                   WHERE ${where} AND NOT d.ended)`;
}

/** The year the open stay began, as an `integer`, or NULL where no stay is open or its year is not known. */
export function dangerSinceSql(experience = 'e'): string {
  const { from, where } = shownRecord(experience);
  return `(SELECT d.from_year FROM ${from} JOIN record_danger_periods d ON d.record_id = wh.id
            WHERE ${where} AND NOT d.ended)`;
}

/**
 * The year the site was inscribed, as `text` ("1996"), while it is listed:
 * the open listing's start, or NULL where the place holds no listed World
 * Heritage membership or the list gives no year.
 */
export function inscribedYearSql(experience = 'e'): string {
  const { from, where } = shownRecord(experience);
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
