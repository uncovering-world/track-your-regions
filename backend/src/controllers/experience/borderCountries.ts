/**
 * The border card (#2135, mock M1): a place whose country placement leaves to
 * a curator, "Which country is Dan in?". Wikidata names Israel, and Tel Dan's
 * pin is in GADM's Lebanon, 84 m from Israel's Golan. The question is
 * `placement_asks` (`services/sync/borderQuestions.ts` writes it after
 * placement), its reason named, where a source names a country the place's
 * own ground is not in (Tel Dan, the Maiden Tower).
 * The card reads what placement read: the countries each source names, where
 * its pin is, the countries it counts in until a curator answers, and for
 * each country offered the leaves it would stand in (`place_country_choices()`).
 * The answer is `borderAnswers.ts`.
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import { objectContextSelectSql } from './reviewQueueContext.js';

/** The filters every card statement of the page carries, the parameters they bind, and who asks. */
export interface BorderCountriesContext {
  params: unknown[];
  membershipSourceFilter: string;
  scopeFilter: string;
}

/**
 * The keys of the open questions: one row per place a kind offers, in scope by
 * the place's regions, as the answer's scope is the place's.
 */
export function borderCountriesKeysSql(rank: number, scopeFilter: string): string {
  return `
    SELECT 'border-countries', ${rank}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL::int, max(q.raised_at), ARRAY[]::text[]
    FROM experiences e
    JOIN placement_asks q ON q.experience_id = e.id AND q.ask = 'country'
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    WHERE e.merged_into_id IS NULL
      AND ${membershipOfferedSql('m')}
      AND ${scopeFilter}
    GROUP BY e.id, e.name`;
}

// What the card reads of a place `e` in the world view `q.world_view_id`, which the curate dialog's
// read of its countries reads too (`placeCountries.ts`).

/** A country of the registry as the card names it. */
export const countrySql = (id: string) => `(SELECT jsonb_build_object('id', c.id, 'name', c.name) FROM countries c WHERE c.id = ${id})`;

/** The leaves of the world view `q.world_view_id` that hold the place now, with the country of each. */
export const NOW_SQL = `(SELECT jsonb_agg(DISTINCT jsonb_build_object('id', l.id, 'name', l.name, 'country', ${countrySql('a.country_id')}))
    FROM experience_shape_regions esr
    JOIN regions l ON l.id = esr.region_id AND l.world_view_id = q.world_view_id AND l.is_leaf
    LEFT JOIN attributions a ON a.region_id = l.id AND a.pov_id = (SELECT p.id FROM points_of_view p WHERE p.key = 'gadm')
   WHERE esr.experience_id = e.id)`;

/** The leaf its pin stands in (`place_pin_leaf()`), with its country, or null where it is in no leaf of the view. */
export const PIN_SQL = `(SELECT jsonb_build_object('id', l.id, 'name', l.name, 'country', ${countrySql('a.country_id')})
    FROM regions l
    LEFT JOIN attributions a ON a.region_id = l.id AND a.pov_id = (SELECT p.id FROM points_of_view p WHERE p.key = 'gadm')
   WHERE l.id = place_pin_leaf(e.id, q.world_view_id))`;

/** Each source record that names countries, once per scheme, id and countries: the Maiden Tower's three kinds read one item. */
export const SOURCES_SQL = `(SELECT jsonb_agg(jsonb_build_object('scheme', r.id_scheme, 'externalId', r.external_id, 'countries', r.countries)
                                ORDER BY r.priority, r.external_id)
    FROM (SELECT s.id_scheme, rec.external_id, min(s.display_priority) AS priority,
                 (SELECT jsonb_agg(${countrySql('c')} ORDER BY c) FROM unnest(rec.reported_countries) AS c) AS countries
            FROM ${MEMBERSHIPS} rec JOIN experience_sources s ON s.id = rec.source_id
           WHERE rec.experience_id = e.id AND rec.kind_id IS NOT NULL AND rec.admission <> 'refused'
             AND rec.reported_countries IS NOT NULL
           GROUP BY s.id_scheme, rec.external_id, rec.reported_countries) r)`;

/** The countries offered, each with the leaves it would stand in, nearest first: the countries named before the pin's. */
const CHOICES_SQL = `(SELECT jsonb_agg(jsonb_build_object('country', ${countrySql('ch.country_id')}, 'pinned', ch.pinned, 'leaves', ch.leaves)
                                ORDER BY ch.pinned, ch.nearest, ch.country_id)
    FROM (SELECT x.country_id, bool_or(x.pinned) AS pinned, min(x.metres) AS nearest,
                 jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'metres', round(x.metres)) ORDER BY x.metres, l.id) AS leaves
            FROM place_country_choices(e.id, q.world_view_id) x JOIN regions l ON l.id = x.region_id
           GROUP BY x.country_id) ch)`;

/**
 * The cards: one row per place asked, in its first world view asked, under the
 * first kind in scope that offers the place.
 */
export async function queryBorderCountries(ids: number[], ctx: BorderCountriesContext): Promise<QueryResult> {
  const idsParam = `$${ctx.params.length + 1}::int[]`;
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'border-countries' AS kind, NULL::jsonb AS proposed,
           jsonb_build_object(
             'reason', q.reason, 'askedAt', q.raised_at, 'worldViewId', q.world_view_id,
             'sources', COALESCE(${SOURCES_SQL}, '[]'::jsonb), 'pin', ${PIN_SQL},
             'now', COALESCE(${NOW_SQL}, '[]'::jsonb), 'choices', COALESCE(${CHOICES_SQL}, '[]'::jsonb)
           ) AS border_question
    FROM experiences e
    JOIN LATERAL (
      SELECT q.* FROM placement_asks q WHERE q.experience_id = e.id AND q.ask = 'country' ORDER BY q.world_view_id LIMIT 1
    ) q ON true
    JOIN LATERAL (
      SELECT m.* FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
       WHERE m.experience_id = e.id AND ${membershipOfferedSql('m')}
         ${ctx.membershipSourceFilter}
       ORDER BY k.display_priority, m.id
       LIMIT 1
    ) m ON true
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE e.id = ANY(${idsParam}) AND e.merged_into_id IS NULL AND ${ctx.scopeFilter}
    ORDER BY e.id
  `, [...ctx.params, ids]);
}
