/**
 * The objects and the places no region holds, and for an object, the region a
 * curator would put it in (#469).
 *
 * Placement puts a place in the regions whose geometry holds its coordinate,
 * and a coordinate a few metres outside every boundary gets no region: the Island of
 * Gorée 14 m off Senegal's coastline, the Sea organ on the Zadar quay, Dublin's
 * centre, which no GADM division of Ireland reaches. The place then vanishes
 * from every region page while search and the map still have it.
 *
 * Placement now takes the nearest leaf itself where it is plain: within 25 km
 * of the place's ground, its coordinate, outline or line, with no other leaf
 * within 1.5 times that distance (`place_nearest_regions()`, ADR-0207,
 * ADR-0252), so Gorée is in Dakar; an outline mostly at sea is placed by the
 * land it covers and a line by its ends as well (`place_drawn_regions()`,
 * `place_line_end_regions()`). What is left here is what those rules leave:
 * ground between two leaves nearly as near, which is usually a place on both
 * sides (the Øresund Bridge's coordinate, 3.1 km from Copenhagen and 4.5 km
 * from Skåne, until its line places it; the Pylons of Messina), and the open
 * sea, Malpelo at 355 km, whose nearest leaf names nothing a traveller would
 * recognise as theirs (#470).
 * Those a curator decides: the curator adds the object to the region by
 * hand, and that row is told apart
 * from a containment by its `assignment_type`. The next region and its
 * distance are what say which of the two a row is.
 */

import { placeOfferedSql } from '../../../db/membership.js';
import { TODAY, placeStandsSql } from '../../../db/readDays.js';
import { count, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/**
 * How far outside every region a point may lie for its nearest leaf to be
 * suggested: past every coastline and gap measured, and short of the oceanic
 * sites, whose nearest leaf is a guess.
 */
export const SUGGEST_WITHIN_M = 30_000;

/** A distance the way a curator reads it: metres up close, kilometres past one. */
const distance = (metres: number) =>
  metres < 1000 ? `${metres} m` : `${Number((metres / 1000).toFixed(1))} km`;

/**
 * The search radius in degrees of latitude: `SUGGEST_WITHIN_M` over the
 * shortest a degree of latitude gets (110.57 km at the equator), so it never
 * falls short. A degree of longitude shrinks with latitude, so the query widens
 * it by the point's latitude, as the border check does.
 */
const SEARCH_DEGREES = SUGGEST_WITHIN_M / 110_000;

/**
 * The nearest leaf of a world view within `SUGGEST_WITHIN_M`, and the next one
 * within it. Every piece placement reads (ADR-0054) within the radius is a
 * candidate, and the leaves are ranked by their distance on the sphere. Ranked
 * by degrees, a leaf 13 km north of a point in Dublin would come before one
 * 10 km east, since a degree of longitude there is 0.6 of a degree of latitude.
 * Asked only of a world view that holds some placement, since a world view no
 * run has placed into has nothing to compare.
 */
const nearestLeavesSql = `
  SELECT jsonb_agg(jsonb_build_object(
           'view', w.name, 'region', n.names[1], 'metres', round(n.metres[1])::int,
           'next', n.names[2], 'next_metres', round(n.metres[2])::int) ORDER BY n.metres[1]) AS suggestions,
         min(n.metres[1]) AS nearest_metres
    FROM world_views w
   CROSS JOIN LATERAL (
     SELECT array_agg(d.name ORDER BY d.metres) AS names, array_agg(d.metres ORDER BY d.metres) AS metres
       FROM (SELECT o.name, min(ST_Distance(e.pin::geography, p.geom::geography)) AS metres
               FROM region_geom_pieces p JOIN regions o ON o.id = p.region_id
              WHERE o.world_view_id = w.id AND o.is_leaf
                AND ST_DWithin(p.geom, e.pin, ${SEARCH_DEGREES} / greatest(cos(radians(ST_Y(e.pin))), 0.05))
              GROUP BY o.id, o.name
             HAVING min(ST_Distance(e.pin::geography, p.geom::geography)) <= ${SUGGEST_WITHIN_M}
              ORDER BY 2 LIMIT 2) d) n
   WHERE n.names IS NOT NULL
     AND EXISTS (SELECT 1 FROM experience_regions placed JOIN regions pr ON pr.id = placed.region_id
                  WHERE pr.world_view_id = w.id)`;

/** One world view's suggestion, said with the next region when one is near enough to doubt the first. */
function suggestion(s: AssertionRow): string {
  const next = text(s, 'next')
    ? `next ${text(s, 'next')} at ${distance(count(s, 'next_metres'))}`
    : `nothing else within ${distance(SUGGEST_WITHIN_M)}`;
  return `nearest ${text(s, 'region')} (${text(s, 'view')}) at ${distance(count(s, 'metres'))}, ${next}`;
}

/**
 * An object a reader is offered that no region holds.
 *
 * The first assertion this lane carries about *where things are* rather than
 * about the places themselves, and the first one the catalogue does not pass:
 * 28 objects on the dev catalogue the day it was written. It is here for both
 * reasons — the fact is worth reporting, and a lane whose whole design rests
 * on carrying known debt should be proved against real debt rather than
 * against an empty result.
 *
 * What it means on the ground: the object is in search and on the map, and
 * browsing cannot reach it. Every region page a traveller opens is a list of
 * what is there, and this object is in none of them, so the only way to find
 * it is to already know its name.
 *
 * The known cause is a matching gap rather than a defect in the roll-up — a
 * point between two leaves nearly as near, or far out at sea (#470), which the
 * nearest-leaf rule leaves unplaced on purpose. That is why the remedy is a
 * curator's manual claim or a line that places it, and why this number is
 * expected to be worked down rather than to be zero tomorrow. Each row names the nearest
 * leaf of every placed world view within `SUGGEST_WITHIN_M` and the next one,
 * the nearest first, so a curator starts with the rows that are quickest to settle.
 *
 * Membership is read whole here, not through `readerRegionMembershipSql`. That
 * fragment answers "may this reader be shown this object *in this region*",
 * which needs a region to be about; the question here is whether **any** row
 * puts the object anywhere, and an object held only by a row a reader cannot
 * see is `listed-with-nowhere-to-go`'s business rather than this one's.
 */
const heldByNoRegion: CatalogueAssertion = {
  id: 'held-by-no-region',
  area: 'regions',
  title: 'An object offered to readers that no region holds',
  kind: 'invariant',
  meaning:
    'The object cannot be found by browsing: no region page lists it, though search and the map '
    + 'still have it. Placement takes the region nearest its point, outline or line within 25 km when no other '
    + 'region is nearly as near, so what is left lies between two regions nearly as near, or far out at sea '
    + `(#470). Where a region lies within ${SUGGEST_WITHIN_M / 1000} km the row names the nearest and the next: a curator `
    + 'adds the object to the right one by hand.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               near.suggestions
          FROM experiences e
          LEFT JOIN LATERAL (${nearestLeavesSql}) near ON true
         WHERE ${placeStandsSql('e', TODAY)}
           AND ${placeOfferedSql()}
           AND NOT EXISTS (SELECT 1 FROM experience_regions er
                            WHERE er.experience_id = e.id)
         ORDER BY near.nearest_metres NULLS LAST, e.name`,
  describe: row => {
    const near = Array.isArray(row.suggestions) && row.suggestions.length
      ? (row.suggestions as AssertionRow[]).map(suggestion).join('; ')
      : `no region within ${distance(SUGGEST_WITHIN_M)}`;
    return `${text(row, 'experience_name')}: in no region; `
      + `${near} (experience ${count(row, 'experience_id')})`;
  },
};

/** How a place's ground puts it in a region (`experience_shape_regions.basis`), as the row says it. */
const BY_GROUND: Record<string, string> = {
  point: 'by its coordinate', area: 'by its outline', line: 'by its line',
  nearest: 'as the nearest region', record: 'by a point a source gives',
};
const byGround = (bases: string): string =>
  bases.split(',').map(basis => BY_GROUND[basis] ?? basis).join(' and ');

/** What the row says of a place whose placement by its ground is out of step. */
function groundOutOfStep(row: AssertionRow): string {
  const [held, expected] = [text(row, 'held_ground'), text(row, 'expected_ground')];
  if (!held) return `is not placed there, but where it lies puts it there ${byGround(expected)}`;
  if (!expected) return `is placed there ${byGround(held)}, but where it lies does not put it there`;
  return `is placed there ${byGround(held)}, but where it lies puts it there ${byGround(expected)}`;
}

/** What the row says of a point whose regions near a border are out of step. */
function borderOutOfStep(row: AssertionRow): string {
  const [held, expected] = [text(row, 'held_metres'), text(row, 'expected_metres')];
  if (!held) return `is ${expected} m from the region, and is not kept as near its border`;
  if (!expected) return `is kept as ${held} m from the region, but is not near its border`;
  if (held === expected) return 'is kept on the wrong side of the border';
  return `is kept as ${held} m from the region, but is ${expected} m from it`;
}

/** What the row says of the place and the region: what is kept, and what where it lies says. */
function whatIsOutOfStep(row: AssertionRow): string {
  const place = `${text(row, 'experience_name')} in ${text(row, 'region_name')}`;
  if (row.about === 'ground') return `${place} ${groundOutOfStep(row)}`;
  if (row.about === 'border') return `${text(row, 'experience_name')} and ${text(row, 'region_name')}: ${borderOutOfStep(row)}`;
  const held = { '': 'is not listed', offered: 'is listed for readers' }[text(row, 'held_listing')]
    ?? 'is listed for curators only';
  const expected = { '': 'where it lies does not put it there', offered: 'where it lies lists it for readers' }[
    text(row, 'expected_listing')] ?? 'where it lies lists it for curators only';
  return `${place} ${held}, but ${expected}`;
}

/**
 * A place's automatic region row its ground no longer gives, a row it gives
 * that the place lacks, or a row whose listing says otherwise.
 *
 * Read in three steps, the first from the ground itself, since each table is
 * derived from the one before it and would agree with it when both are stale: where
 * each place's coordinate, outline or line lies in every world view with
 * geometry (`place_shape_regions_expected()`) against the rows kept of it
 * (`experience_shape_regions`, a hand placement's `named` rows aside); the
 * regions near a point's border the border ask reads
 * (`place_border_leaves_expected()`), which starts from the point rows the
 * first step holds to the ground, and is no reading of the ground without it;
 * and the regions each place is listed in.
 * The list of places is asked in a subquery, so it is made once: given as the
 * call itself, a plan may make it again for every row it looks at.
 *
 * Nothing writes a place's automatic rows but `refresh_place_regions()`, which
 * placement and the triggers on a record's gate and a part relation call
 * (ADR-0197); a write that skipped them (a trigger disabled for a bulk load)
 * leaves a place listed where its ground does not lie, or missing where it
 * does. The expected rows are the
 * refresh's own (`place_regions_expected()`) over every place it covers
 * (`places_with_regions()`). A curator's manual row is never out of step.
 *
 * A place of a world view whose regions changed waits rather than is wrong
 * (`region_change_marks`, ADR-0323): the backend places it again once the
 * outlines stand, and the row says so.
 */
const placeRegionsOutOfStep: CatalogueAssertion = {
  id: 'place-regions-out-of-step',
  area: 'regions',
  title: 'A place whose regions no longer match where it lies',
  kind: 'invariant',
  meaning:
    'The regions of this place, or the borders it is asked about, no longer match where it lies or what readers may '
    + 'see of it. A row that says the place waits settles by itself, once its regions have outlines again. '
    + 'Running Region Assignment for the world view settles any other.',
  sql: `WITH expected AS (
          SELECT x.experience_id, x.region_id, x.listing
            FROM place_regions_expected((SELECT places_with_regions())) x
        ),
        ground AS (
          SELECT x.experience_id, x.region_id, string_agg(x.basis, ',' ORDER BY x.basis) AS bases
            FROM (SELECT DISTINCT g.world_view_id AS id FROM regions g WHERE g.geom IS NOT NULL) v
           CROSS JOIN LATERAL place_shape_regions_expected(NULL, v.id) x
           GROUP BY x.experience_id, x.region_id
        ),
        held_ground AS (
          SELECT esr.experience_id, esr.region_id, string_agg(esr.basis, ',' ORDER BY esr.basis) AS bases
            FROM experience_shape_regions esr WHERE esr.basis <> 'named'
           GROUP BY esr.experience_id, esr.region_id
        ),
        out_of_step AS (
        SELECT COALESCE(x.experience_id, h.experience_id) AS experience_id,
               COALESCE(x.region_id, h.region_id) AS region_id,
               'ground' AS about, x.bases AS expected_ground, h.bases AS held_ground,
               NULL::integer AS expected_metres, NULL::integer AS held_metres,
               NULL AS expected_listing, NULL AS held_listing
          FROM ground x
          FULL JOIN held_ground h ON h.experience_id = x.experience_id AND h.region_id = x.region_id
         WHERE x.bases IS DISTINCT FROM h.bases
        UNION ALL
        SELECT COALESCE(x.experience_id, bl.experience_id), COALESCE(x.region_id, bl.region_id),
               'border', NULL, NULL, x.metres, bl.metres, NULL, NULL
          FROM place_border_leaves_expected(NULL, border_ask_world_view()) x
          FULL JOIN experience_border_leaves bl ON bl.experience_id = x.experience_id AND bl.region_id = x.region_id
         WHERE (x.metres, x.holds) IS DISTINCT FROM (bl.metres, bl.holds)
        UNION ALL
        SELECT COALESCE(x.experience_id, er.experience_id), COALESCE(x.region_id, er.region_id),
               'listing', NULL, NULL, NULL, NULL, x.listing, er.listing
          FROM expected x
          FULL JOIN experience_regions er
            ON er.experience_id = x.experience_id AND er.region_id = x.region_id
         WHERE er.experience_id IS NULL
            OR (er.assignment_type IS DISTINCT FROM 'manual'
                AND (x.experience_id IS NULL OR x.listing IS DISTINCT FROM er.listing))
        )
        SELECT o.*, e.name AS experience_name, r.name AS region_name,
               EXISTS (SELECT 1 FROM region_change_marks w WHERE w.world_view_id = r.world_view_id) AS waits
          FROM out_of_step o
          JOIN experiences e ON e.id = o.experience_id
          JOIN regions r ON r.id = o.region_id
         ORDER BY e.name, r.name, o.about`,
  describe: row => whatIsOutOfStep(row)
    + `${row.waits === true ? '. It waits to be placed again, since regions of its world view changed' : ''}`
    + ` (experience ${count(row, 'experience_id')})`,
};

/**
 * A whole's leaf row its parts no longer give, a leaf they give that the
 * whole lacks, or a leaf whose offered flag says otherwise.
 *
 * Nothing writes `whole_leaves` but `refresh_whole_leaves()`, which the
 * triggers on a part relation, a record in a whole and a place's standing call
 * (ADR-0206); a write
 * that skipped them (a trigger disabled for a bulk load) leaves a whole
 * counting a place that is no longer under it, missing one that is, or
 * counting a place as shown that readers are not shown. The expected rows are
 * the refresh's own (`whole_leaves_expected()`) over every whole.
 */
const wholeLeavesOutOfStep: CatalogueAssertion = {
  id: 'whole-leaves-out-of-step',
  area: 'places',
  title: 'A place made of parts whose count of places no longer matches its parts',
  kind: 'invariant',
  meaning:
    'This site counts a place its parts no longer give, misses one they do, or counts one readers are '
    + 'not shown. Its count of places is then wrong. A developer running refresh_whole_leaves for the site '
    + 'settles it.',
  sql: `WITH expected AS (
          SELECT x.whole_id, x.leaf_id, x.offered FROM whole_leaves_expected(NULL) x
        )
        SELECT COALESCE(x.whole_id, wl.whole_id) AS whole_id,
               whole.name AS whole_name,
               COALESCE(x.leaf_id, wl.leaf_id) AS leaf_id,
               leaf.name AS leaf_name,
               x.offered AS expected_offered,
               wl.offered AS held_offered
          FROM expected x
          FULL JOIN whole_leaves wl ON wl.whole_id = x.whole_id AND wl.leaf_id = x.leaf_id
          JOIN experiences whole ON whole.id = COALESCE(x.whole_id, wl.whole_id)
          JOIN experiences leaf ON leaf.id = COALESCE(x.leaf_id, wl.leaf_id)
         WHERE x.whole_id IS NULL OR wl.whole_id IS NULL OR x.offered IS DISTINCT FROM wl.offered
         ORDER BY whole.name, leaf.name`,
  describe: row => {
    const shown = (key: string) => (row[key] === true ? 'shown to readers' : 'not shown to readers');
    const ids = `(experience ${count(row, 'whole_id')}, place ${count(row, 'leaf_id')})`;
    const [whole, leaf] = [text(row, 'whole_name'), text(row, 'leaf_name')];
    if (row.held_offered === null || row.held_offered === undefined) {
      return `${whole} does not count ${leaf}, a place of its parts ${shown('expected_offered')} ${ids}`;
    }
    if (row.expected_offered === null || row.expected_offered === undefined) {
      return `${whole} counts ${leaf}, which is no longer a place of its parts ${ids}`;
    }
    return `${whole} counts ${leaf} as ${shown('held_offered')}, but it is ${shown('expected_offered')} ${ids}`;
  },
};

export const unplacedAssertions: CatalogueAssertion[] = [
  heldByNoRegion, placeRegionsOutOfStep, wholeLeavesOutOfStep,
];
