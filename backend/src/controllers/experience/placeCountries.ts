/**
 * A place's countries as its curate dialog reads them (#2135, mock M2): the
 * countries it is in now, what placed it there, and, for a place its pin alone
 * places, what a curator may set them to, asked or not
 * (`place_country_options()`). Victoria Falls is in Zambia by its pin and in
 * Zimbabwe, 80 m off, by UNESCO's word; the Cyprus Museum is in GADM's
 * Northern Cyprus by its pin and may be set to Cyprus, with Nicosia 245 m
 * off and Larnaca 18 km; Kourion is placed by its outline, most of it in
 * Akrotiri and Dhekelia, and is set here by nothing. The answer is
 * `borderAnswers.ts`, which the review card's answer is too.
 *
 * GET /api/experiences/:id/countries
 */

import type { z } from 'zod/v4';
import type { PlaceCountries } from '../../api/responses/placeCountries.js';
import { pool } from '../../db/index.js';
import { neutralPovSql, placeBaseViewSql } from '../../db/placeRegionNames.js';
import { hasPinSql } from '../../db/readerPredicates.js';
import { notFound } from '../../middleware/errorHandler.js';
import type { idParamSchema } from '../../types/index.js';
import { scopeOf } from './borderAnswers.js';
import { countrySql, NOW_SQL, PIN_SQL, SOURCES_SQL } from './borderCountries.js';

/** What places it in the view: its parts, its outline, its line, else its pin alone. */
const GROUND_SQL = `CASE
    WHEN EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = e.id) THEN 'parts'
    WHEN EXISTS (SELECT 1 FROM experience_shape_regions d JOIN regions dl ON dl.id = d.region_id AND dl.world_view_id = q.world_view_id
                  WHERE d.experience_id = e.id AND d.basis = 'area') THEN 'outline'
    WHEN EXISTS (SELECT 1 FROM experience_shape_regions d JOIN regions dl ON dl.id = d.region_id AND dl.world_view_id = q.world_view_id
                  WHERE d.experience_id = e.id AND d.basis = 'line') THEN 'line'
    WHEN ${hasPinSql('e')} THEN 'pin'
    ELSE 'none' END`;

/** The countries it may be set to, by name as the menu lists them, each with its leaves nearest first. */
const CHOICES_SQL = `(SELECT jsonb_agg(jsonb_build_object('country', ${countrySql('ch.country_id')}, 'pinned', ch.pinned, 'leaves', ch.leaves)
                                ORDER BY named.name, ch.country_id)
    FROM (SELECT x.country_id, bool_or(x.pinned) AS pinned,
                 jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'metres', round(x.metres)) ORDER BY x.metres, l.id) AS leaves
            FROM options x JOIN regions l ON l.id = x.region_id
           GROUP BY x.country_id) ch
    JOIN countries named ON named.id = ch.country_id)`;

/** The countries it is in now, under the point of view every reader passes. */
const COUNTRIES_SQL = `(SELECT jsonb_agg(${countrySql('held.id')} ORDER BY held.name)
    FROM countries held WHERE held.id IN (SELECT pc.country_id FROM place_countries(ARRAY[e.id], ${neutralPovSql}) pc))`;

/**
 * The leaf an outline or a line holds the most of, among the leaves of the
 * country holding the most of it (`place_drawn_shares()`, ADR-0251 decision 4):
 * Kourion's Akrotiri and Dhekelia.
 */
const LARGEST_SQL = `(SELECT jsonb_build_object('id', l.id, 'name', l.name, 'country', ${countrySql('a.country_id')})
    FROM place_drawn_shares(ARRAY[e.id], q.world_view_id) d
    JOIN regions l ON l.id = d.region_id
    LEFT JOIN attributions a ON a.region_id = l.id AND a.pov_id = ${neutralPovSql}
   ORDER BY sum(d.share) OVER (PARTITION BY a.country_id) DESC, d.share DESC, l.id LIMIT 1)`;

/**
 * A place's countries, for its curate dialog, in the scope of its regions.
 * GET /api/experiences/:id/countries
 */
export async function getPlaceCountries(
  { params: { id: placeId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceCountries> {
  await scopeOf(caller, placeId);
  const read = await pool.query<PlaceCountries>(
    `WITH q AS MATERIALIZED (SELECT ${placeBaseViewSql('$1')} AS world_view_id),
     options AS MATERIALIZED (SELECT x.* FROM q CROSS JOIN LATERAL place_country_options($1, q.world_view_id) x)
     SELECT q.world_view_id AS "worldViewId", ${GROUND_SQL} AS ground,
            COALESCE(${COUNTRIES_SQL}, '[]'::jsonb) AS countries,
            ${PIN_SQL} AS pin, COALESCE(${NOW_SQL}, '[]'::jsonb) AS now, COALESCE(${SOURCES_SQL}, '[]'::jsonb) AS sources,
            COALESCE(${CHOICES_SQL}, '[]'::jsonb) AS choices,
            CASE WHEN e.boundary IS NOT NULL OR e.path IS NOT NULL THEN ${LARGEST_SQL} END AS largest,
            EXISTS (SELECT 1 FROM options x JOIN options y ON countries_disputed(x.country_id, y.country_id)) AS disputed,
            EXISTS (SELECT 1 FROM curator_claims k WHERE k.experience_id = e.id) AS stated
       FROM experiences e CROSS JOIN q
      WHERE e.id = $1`,
    [placeId],
  );
  if (read.rowCount === 0) throw notFound('Experience not found');
  return read.rows[0];
}
