/**
 * The places a region's map draws: the places the region's list holds, with
 * descendants or without, by the membership the list asks (#521), and among
 * them the points a reader is offered (ADR-0100). One statement for the two
 * reads of a region's map, its points (`getRegionExperienceLocations`) and
 * the outlines and lines in view (`groundShapesInView`, ADR-0241), so a place
 * is drawn as its ground exactly where its points would have been drawn.
 *
 * Both are SQL fragments over `$1`, the region's id.
 */

import { placeNoLongerSql, placeShownSql } from '../../db/membership.js';
import { offeredLocationSql, publishedContentSql, readerRegionMembershipSql } from '../../db/readerPredicates.js';

/**
 * The `WITH` that opens a region's map read: `region_places`, the places the
 * region lists, asked once for both arms of the points (ADR-0100) rather than
 * once per arm, and with descendants `descendant_regions`, the region and every
 * region below it. A read appends its own CTEs after it with a comma.
 */
export function regionPlacesWith(includeChildren: boolean): string {
  if (includeChildren) {
    return `
      WITH RECURSIVE descendant_regions AS (
        SELECT id FROM regions WHERE id = $1
        UNION ALL
        SELECT r.id FROM regions r
        JOIN descendant_regions dr ON r.parent_region_id = dr.id
      ),
      -- The same membership the list uses (#521): this batch answers for the
      -- rows the list is showing, so the two ask the question the same way or
      -- the feed starts carrying an object the list dropped.
      region_places AS MATERIALIZED (
        SELECT DISTINCT er.experience_id FROM experience_regions er
        WHERE er.region_id IN (SELECT id FROM descendant_regions)
          AND ${readerRegionMembershipSql()}
      )`;
  }
  return `
      WITH region_places AS MATERIALIZED (
        SELECT er.experience_id FROM experience_regions er
        WHERE er.region_id = $1
          AND ${readerRegionMembershipSql()}
      )`;
}

/**
 * Whether the point `el` of an arm of `PLACE_POINT_ARMS` is one the region's
 * map draws for the place `e` showing it: a place the region lists, a point
 * the reader is offered and may read, of a place the list shows or a section
 * of it holds.
 *
 * The unread half has no toggle: the map feed is a set, like the list it
 * follows, and the curator relaxation (ADR-0025) stops at the three by-id
 * reads so the two never disagree on what is being shown. One question of the
 * memberships, as the list asks it (`placeShownSql`, #1275), a crowded city's
 * tail left out as the list leaves it (ADR-0172), and a place no longer there
 * kept for its section (ADR-0217 decision 7), which the map draws while the
 * reader has that section open.
 */
export function regionPointDrawnSql(): string {
  return `e.id IN (SELECT experience_id FROM region_places)
        AND ${offeredLocationSql()}
        AND ${publishedContentSql('el')}
        AND (${placeShownSql()} OR ${placeNoLongerSql()})`;
}
