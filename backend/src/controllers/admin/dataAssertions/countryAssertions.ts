/**
 * A place listed in a country none of its sources names (#2135, ADR-0251).
 *
 * A place is in the countries its ground lies in, read from the base layer's
 * leaves under a point of view (`place_countries()`, ADR-0232 decision 5),
 * and each source's record keeps the countries of the registry the source
 * names (`source_records.reported_countries`). Placement adds the countries
 * the sources agree on and holds a minority share of an outline or a line to
 * them (`place_source_regions()`, `place_drawn_regions()`), but it never takes
 * a place out of the country its own pin or its outline's largest share lies
 * in, nor out of a part's. So a country no source names is still listed where:
 * - GADM's line is off: Tel Dan's pin lies 84 m inside GADM's Lebanon, and the
 *   item names Israel alone;
 * - a part stands across the line: the Armenian Monastic Ensembles of Iran are
 *   listed in Azerbaijan through the Chupan and Darresham chapels of the Saint
 *   Stepanos ensemble, whose pins lie inside GADM's Nakhchivan, while UNESCO
 *   names Iran alone;
 * - a line is disputed: Visoki Dečani is in GADM's Kosovo, and its item names
 *   Serbia. Which country such a line shows is the canon's under each point of
 *   view (#786), not a curator's.
 *
 * What it reads: an offered place whose kind records name some country
 * (`place_named_countries()`), and the base-layer leaves its own ground or a
 * leaf's ground lists it in for readers (`experience_shape_regions` of every
 * basis but `source` and a curator's `named`, through `place_region_holders()`),
 * each leaf's country being its attribution under the neutral point of view
 * every reader passes by default (`neutralPovSql`). A row is one place and one
 * country, with what put it there: its pin, a share of its outline or its
 * line, a source's point, the leaf nearest its pin, or a part. The country
 * holding the largest share of an outline or a line is not listed by that
 * share: the place is right where it is, as Kourion, whose outline lies mostly
 * in Akrotiri, the British base, while its sources name Cyprus, and no curator
 * sets the countries of a place its outline places. A leaf with no
 * answer (no attribution, or one that names no country, as GADM's Caspian Sea)
 * lists nothing: before `npm run db:gadm-attributions` the check is empty.
 * Only what placement lists the place by is named: a holder a reader is shown,
 * and a source's point only where no such holder, nor a curator's hand, places
 * the place in the view, as `place_regions_expected()` reads them.
 */

import { placeOfferedSql } from '../../../db/membership.js';
import { neutralPovSql } from '../../../db/placeRegionNames.js';
import { hideLostSql } from '../../../db/readerPredicates.js';
import { count, text } from './assertion.js';
import type { CatalogueAssertion } from './assertion.js';

/** What put the place in a leaf, as the row says it. */
const putBySql = `CASE WHEN holders.member_id <> holders.place_id THEN 'its part ' || part.name
                       WHEN esr.basis = 'area' THEN 'a share of its outline'
                       WHEN esr.basis = 'line' THEN 'a share of its line'
                       WHEN esr.basis = 'record' THEN 'a source''s point'
                       WHEN esr.basis = 'nearest' THEN 'the leaf nearest its pin'
                       ELSE 'its pin' END`;

const placedInACountryNoSourceNames: CatalogueAssertion = {
  id: 'placed-in-a-country-no-source-names',
  area: 'regions',
  title: 'A place listed in a country none of its sources names, while they name another',
  kind: 'invariant',
  meaning:
    'No record of the place names this country, while one names another. Its pin, a lesser share of its outline or line, '
    + 'one of its parts or the leaf nearest its pin lies there. On a disputed line, such as Visoki Dečani\'s in Kosovo, the canon\'s point of view '
    + 'decides, and elsewhere a curator checks where the place stands.',
  sql: `WITH named AS MATERIALIZED (
          SELECT n.experience_id, n.countries FROM place_named_countries(NULL) n),
        offered AS MATERIALIZED (
          SELECT e.id, e.name FROM experiences e JOIN named ON named.experience_id = e.id
           WHERE e.merged_into_id IS NULL AND ${hideLostSql('e')} AND ${placeOfferedSql('e')}),
        holders AS MATERIALIZED (
          SELECT h.place_id, h.member_id, h.visible FROM place_region_holders(ARRAY(SELECT offered.id FROM offered)) h),
        grounded AS MATERIALIZED (
          SELECT DISTINCT holders.place_id, r.world_view_id
            FROM holders
            JOIN experience_shape_regions esr ON esr.experience_id = holders.member_id AND esr.basis <> 'record'
                                             AND (esr.basis <> 'named' OR holders.member_id = holders.place_id)
            JOIN regions r ON r.id = esr.region_id
           WHERE holders.visible),
        listed AS MATERIALIZED (
          SELECT DISTINCT holders.place_id, holders.member_id, esr.basis, leaf.world_view_id,
                          a.country_id AS country, leaf.name AS leaf_name, ${putBySql} AS put_by
            FROM holders
            JOIN experiences part ON part.id = holders.member_id
            JOIN experience_shape_regions esr ON esr.experience_id = holders.member_id
                                             AND esr.basis IN ('point', 'nearest', 'area', 'line', 'record')
            JOIN regions leaf ON leaf.id = esr.region_id AND leaf.is_leaf
            JOIN attributions a ON a.region_id = leaf.id AND a.pov_id = ${neutralPovSql}
            LEFT JOIN grounded ON grounded.place_id = holders.place_id AND grounded.world_view_id = leaf.world_view_id
            JOIN experience_regions er ON er.experience_id = holders.place_id AND er.region_id = leaf.id
                                      AND er.listing = 'offered'
           WHERE CASE WHEN esr.basis = 'record' THEN holders.member_id = holders.place_id AND grounded.place_id IS NULL
                      ELSE holders.visible END),
        drawn AS MATERIALIZED (
          SELECT DISTINCT listed.member_id, listed.world_view_id
            FROM listed JOIN named ON named.experience_id = listed.place_id
           WHERE listed.basis IN ('area', 'line') AND NOT listed.country = ANY(named.countries)),
        drawn_shares AS MATERIALIZED (
          SELECT d.experience_id AS member_id, v.world_view_id, d.basis, a.country_id AS country, sum(d.share) AS share
            FROM (SELECT DISTINCT drawn.world_view_id FROM drawn) v
           CROSS JOIN LATERAL place_drawn_shares(
                   ARRAY(SELECT drawn.member_id FROM drawn WHERE drawn.world_view_id = v.world_view_id), v.world_view_id) d
            JOIN attributions a ON a.region_id = d.region_id AND a.pov_id = ${neutralPovSql} AND a.country_id IS NOT NULL
           GROUP BY d.experience_id, v.world_view_id, d.basis, a.country_id),
        largest AS MATERIALIZED (
          SELECT ds.member_id, ds.world_view_id, ds.basis, ds.country
            FROM drawn_shares ds
           WHERE ds.share >= (SELECT max(most.share) FROM drawn_shares most
                               WHERE most.member_id = ds.member_id AND most.world_view_id = ds.world_view_id
                                 AND most.basis = ds.basis))
        SELECT offered.id AS experience_id, offered.name AS experience_name, c.key AS country, c.name AS country_name,
               string_agg(DISTINCT listed.leaf_name, ', ') AS regions,
               string_agg(DISTINCT listed.put_by, ', ') AS put_by,
               (SELECT string_agg(nc.name, ', ' ORDER BY nc.name) FROM countries nc WHERE nc.id = ANY(named.countries)) AS named_countries
          FROM listed
          JOIN countries c ON c.id = listed.country
          JOIN offered ON offered.id = listed.place_id
          JOIN named ON named.experience_id = listed.place_id
         WHERE NOT listed.country = ANY(named.countries)
           AND NOT EXISTS (SELECT 1 FROM largest
                            WHERE largest.member_id = listed.member_id AND largest.world_view_id = listed.world_view_id
                              AND largest.basis = listed.basis AND largest.country = listed.country)
         GROUP BY offered.id, offered.name, c.key, c.name, named.countries
         ORDER BY offered.name, c.key`,
  describe: row => `${text(row, 'experience_name')}: listed in ${text(row, 'country_name')} (${text(row, 'regions')}) `
    + `by ${text(row, 'put_by')}, while its sources name ${text(row, 'named_countries')} `
    + `(experience ${count(row, 'experience_id')})`,
};

export const countryAssertions: CatalogueAssertion[] = [placedInACountryNoSourceNames];
