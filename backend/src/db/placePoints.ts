/**
 * The points a place shows: its own, and the points of its leaves, the places
 * at the bottom of its parts (ADR-0100, ADR-0211). A component of a serial
 * site is a part place with one point, and the site shows it on its map, in
 * its count of places and in a traveller's progress through it, as it shows
 * its own. A whole nested in another is shown by its leaves too: Fujisan, once
 * a curator nests the Oshino Hakkai ponds under an Oshino Hakkai of their own,
 * shows the eight ponds, the places its count counts (`whole_leaves`,
 * ADR-0206), and the springs' own point only on the springs' own card. For a
 * whole none of whose parts is a whole, its leaves are its parts.
 *
 * Every reader of "the points of a place" composes this module and never
 * reads `experience_locations` by `experience_id` alone, so a component moving
 * into a part place changes nothing a reader sees. A place shows its own
 * points and its leaves' points: this module is the one statement of that
 * rule, in the three shapes a read takes. A place's regions are not read from
 * points: a place is placed by its own ground (`db/init/09-placement.sql`).
 *
 * - `overPlacePoints` writes a reader's query once per arm and unions the arms
 *   at the top of the statement, for a read over many places (a region's
 *   points). Each arm is planned on its own, as the read was before parts
 *   existed: joined inside a query, one union of both arms made the planner
 *   sort every point of the catalogue before the region filter, 30 ms more on
 *   Italy's locations read on 2026-10-13.
 * - `placePointsSql` is the same rule as a derived table of (place, point),
 *   for a read about one place, where the place's id reaches both arms.
 * - `madeOfSql` and `shownBySql` are the rule for places already known (a
 *   correlated count, a write for given places): the places themselves and
 *   their parts, and a point whose own place is one of them.
 *
 * A read about one place that comes from an outer row takes the arms as well:
 * `pointsShownSql` is them as a table of the place's points,
 * `somePointShownSql` as a test that one of them meets a condition, and
 * `wholeFocusSql` as the frame of a whole's points.
 *
 * Read the other way, from a point to the places that show it:
 * `withWholesSql` adds the wholes of given places, `wholeOfSql` names the
 * whole of a part, and `answeringPlaceSql` names the one place a curator's
 * write on a point is judged and locked under.
 *
 * A traveller's visits read the same rule through `db/visits.ts`: a point
 * counts as visited when its own place is.
 */

import { claimedSql } from './claims.js';
import {
  MEMBERSHIPS, componentRecordSql, kindRecordSql, placeHoldsKindSql, placeOfferedSql, siteMembershipSql,
} from './membership.js';

/** One way a place shows a point: the tables it is read from, and the place it is shown by. */
export interface PlacePointArm {
  /** The FROM clause: binds `el` (the point) and `e` (the place that shows it). */
  from: string;
  /** The id of the place that shows the point, as a column expression. */
  placeId: string;
  /**
   * The places this arm shows points for, as a `SELECT` of ids: wholes for the
   * leaves' arm, whose rows repeat their whole. Absent on the place's own arm,
   * which is how a read tells a point the place owns from one it shows for a
   * place below it.
   */
  wholes?: string;
}

/**
 * The place's own points, and its leaves' points shown by the whole: a
 * whole's leaves are read from `whole_leaves`, at any depth, never from its
 * direct parts, so a nested whole is shown by the places its count counts.
 */
export const PLACE_POINT_ARMS: readonly PlacePointArm[] = [
  {
    from: 'experience_locations el JOIN experiences e ON e.id = el.experience_id',
    placeId: 'el.experience_id',
  },
  {
    from: `whole_leaves wl
           JOIN experience_locations el ON el.experience_id = wl.leaf_id
           JOIN experiences e ON e.id = wl.whole_id`,
    placeId: 'wl.whole_id',
    wholes: 'SELECT whole_id FROM whole_leaves',
  },
];

/**
 * A query over the points places show: `arm` writes one SELECT given an arm's
 * FROM clause and its place column, and the arms are joined by UNION ALL. An
 * ORDER BY goes outside, over the union's own column names.
 */
export function overPlacePoints(arm: (source: PlacePointArm) => string): string {
  return PLACE_POINT_ARMS.map(source => `(${arm(source)})`).join('\nUNION ALL\n');
}

const pairOf = ({ from, placeId }: PlacePointArm): string =>
  `SELECT ${placeId} AS place_id, el.id AS location_id FROM ${from}`;

/** The (place_id, location_id) pairs of every point a place shows, as a derived table. */
export function placePointsSql(): string {
  return `(${overPlacePoints(pairOf)})`;
}

/**
 * The places a place is made of, itself among them: the place, the places
 * that are its parts and its leaves, as an int[] for `= ANY(...)`. `places`
 * is an int[] expression, `ARRAY[e.id]` for one place.
 *
 * The leaves, because a reader is shown a nested whole's leaves' points
 * (`PLACE_POINT_ARMS`), and a read or write about one of them from the whole
 * (its picture on a pin, placing the whole) has to find it. The direct parts
 * too, because a site's run and a curator's write find the site's lines on
 * them: a part that is a whole holds its line as its own point, which no
 * reader shows on the site. For a whole none of whose parts is a whole the
 * two are the same places.
 */
export function madeOfSql(places: string): string {
  return `ARRAY(SELECT unnest(${places})
    UNION ALL SELECT prt.part_id FROM experience_parts prt WHERE prt.whole_id = ANY(${places})
    UNION ALL SELECT wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = ANY(${places}))`;
}

/**
 * Whether the point `point` is one the places `places` show, their own or
 * their parts' and leaves': the predicate of a read about given places, `places` an int[]
 * expression (`ARRAY[e.id]` in a correlated read). Kept to an index probe on
 * the point's own place, which a semi-join against the arms is not: on 1,472
 * places a correlated count took 9 ms this way and 23 ms through the arms.
 */
export function shownBySql(point: string, places: string): string {
  return `${point}.experience_id = ANY(${madeOfSql(places)})`;
}

/**
 * The points a merge folded into the points the places `places` show, as a
 * derived table of (id, kept_id): each folded point and the point a reader
 * sees in its place (ADR-0088 decision 3, #1662). A folded point is hidden from
 * every reader (`offeredLocationSql`) and stays on the place that was folded, so
 * no reader composes this. A run does: the folded point still carries the
 * reference its source knows it by, and without it the source's next run finds
 * nothing to pair its point with and adds it to the place again. That is how the
 * Mogao Caves gained a second point 10.7 km from the first after their World
 * Heritage and Archaeology rows were merged.
 *
 * Followed down a chain of merges: a point folded into one that a later merge
 * folded in turn is the kept point's too. A point whose reference is the kept
 * point's own is left out, since the run finds the kept point by it.
 */
export function foldedPointsSql(places: string): string {
  return `(WITH RECURSIVE folded (id, kept_id, external_ref) AS (
      SELECT f.id, kept.id, f.external_ref FROM experience_locations kept
        JOIN experience_locations f ON f.merged_into_id = kept.id
       WHERE kept.experience_id = ANY(${madeOfSql(places)}) AND kept.merged_into_id IS NULL
      UNION
      SELECT f.id, folded.kept_id, f.external_ref FROM folded
        JOIN experience_locations f ON f.merged_into_id = folded.id)
    SELECT folded.id, folded.kept_id FROM folded JOIN experience_locations kept ON kept.id = folded.kept_id
     WHERE folded.external_ref IS DISTINCT FROM kept.external_ref)`;
}

/**
 * The places given and every whole above them, as an int[]: the places whose
 * own answer moves when the given places' points move — Ancient Thebes is
 * placed again when the Temple of Karnak's point is, and Fujisan when a pond
 * of an Oshino Hakkai nested in it is (ADR-0211).
 */
export function withWholesSql(places: string): string {
  return `ARRAY(SELECT unnest(${places}) UNION SELECT place_ancestors(${places}))`;
}

/**
 * The whole the place `place` is a part of, or NULL when it is a part of
 * none: the site a component belongs to (ADR-0100). A part of two wholes
 * answers the lower id, so every lookup names the same one.
 */
export function wholeOfSql(place: string): string {
  return `(SELECT min(prt.whole_id) FROM experience_parts prt WHERE prt.part_id = ${place})`;
}

/**
 * The name of the serial site the place `place` (an id expression) is a part
 * of, or NULL: what a part is read by where it is in no kind of its own, on
 * the near-places card and its catalogue check (#1250). The same whole as
 * `wholeOfSql`.
 */
export function partOfNameSql(place: string): string {
  return `(SELECT whole_name.name FROM experiences whole_name WHERE whole_name.id = ${wholeOfSql(place)})`;
}

/**
 * The same whole as `partOfNameSql`, as a jsonb object a queue card names it
 * by (#2158), or NULL: its id, which the card opens it by (#2293), its name, the World Heritage id its site's run knows it
 * by and its page on the World Heritage list, and the reference the list gives
 * the part ("1209-002"). A part found through Wikidata's "part of" or named by
 * a curator carries no reference and no site membership, so those are null.
 */
export function partOfFactsSql(place: string): string {
  return `(SELECT jsonb_build_object(
             'id', whole_facts.id,
             'name', whole_facts.name,
             'unesco_id', site_facts.external_id,
             'unesco_url', whole_facts.metadata->>'unescoUrl',
             'component_ref', part_rec.external_id)
           FROM experience_parts part_facts
           JOIN experiences whole_facts ON whole_facts.id = part_facts.whole_id
           LEFT JOIN ${MEMBERSHIPS} site_facts ON part_facts.reason = 'component' AND ${siteMembershipSql('site_facts', 'part_facts')}
           LEFT JOIN ${MEMBERSHIPS} part_rec ON part_rec.experience_id = part_facts.part_id
                                            AND part_rec.whole_id = part_facts.whole_id AND ${componentRecordSql('part_rec')}
          WHERE part_facts.part_id = ${place} AND part_facts.whole_id = ${wholeOfSql(place)})`;
}

/**
 * The place a curator answers for a point under, as an expression over the
 * point `point`: the site that shows it when the point's own place is one of
 * its parts and holds no kind of its own (ADR-0100), and its own place
 * otherwise. Its scope, its source and its lock are the ones a write on the
 * point is judged and taken under, as the site's are for a component. A part
 * that holds a kind of its own is a place in its own right (ADR-0100 decision
 * 2): the Karnak Temple Complex, once the Temple of Karnak is merged into it,
 * answers for its own point under its own source, regions and history (#1250).
 * A part of two sites answers to the lower id, so every lookup names the same
 * one.
 */
export function answeringPlaceSql(point = 'el'): string {
  return answeringPlaceOfSql(`${point}.experience_id`);
}

/**
 * The same rule for a place: the site it is a part of where it holds no kind
 * of its own, and itself otherwise. What a curator's scope over the place is
 * asked through, as a write on its point is.
 */
export function answeringPlaceOfSql(place: string): string {
  return `COALESCE(CASE WHEN NOT ${placeHoldsKindSql(place)}
                        THEN ${wholeOfSql(place)} END, ${place})`;
}

/**
 * The points one place shows, as a FROM item binding `point` to every column
 * of `experience_locations`: the place's own points and its leaves', one arm
 * each by an equality on `place`, so each arm is an index probe for the outer
 * row it is asked about. The shape for a read that comes from an outer row (a
 * region list's count, a card's points); joined beside that row it needs
 * LATERAL. As a filter (`shownBySql`) the places' array is computed again for
 * every row the plan meets wherever the plan reaches the points from
 * elsewhere: the review queue's first page took 4.2 s that way on the
 * development catalogue on 2026-10-13, against 260 ms before parts.
 */
export function pointsShownSql(place: string, point = 'el'): string {
  // The arms' own aliases are named after `point`, so a `place` that names an
  // outer alias (the finder's `wl.whole_id`) is never captured inside them.
  const own = `${point}_own`;
  const link = `${point}_wl`;
  const ofLeaf = `${point}_of_leaf`;
  return `(SELECT ${own}.* FROM experience_locations ${own} WHERE ${own}.experience_id = ${place}
        UNION ALL
        SELECT ${ofLeaf}.* FROM whole_leaves ${link}
          JOIN experience_locations ${ofLeaf} ON ${ofLeaf}.experience_id = ${link}.leaf_id
         WHERE ${link}.whole_id = ${place}) AS ${point}`;
}

/**
 * Where the whole `place` is (#2122), as a json object `{bbox, anchorPoint}`
 * over the points it shows that `shown` admits (a predicate over the point
 * alias it is given), or NULL where it shows none. A whole has no coordinate
 * of its own: a reader is sent to its places, and a map frames it by them.
 *
 * Measured by `geometry_focus()`, the one rule a region's frame is measured
 * by, so a whole whose places lie either side of the antimeridian is a
 * window across it (`west > east`, with the anchor in it) rather than the
 * world, and one spread past `near_global_deg()` keeps the plain box. Nothing
 * in TypeScript decides it again (`regionFocusAntimeridian.test.ts`). Its
 * degrees are sent to six places, about 11 cm, since what `geometry_focus()`
 * snaps to 1e-9 comes out of the float arithmetic as `37.383833333000005`.
 */
export function wholeFocusSql(place: string, shown: (point: string) => string): string {
  const degrees = (value: string) => `round(${value}::numeric, 6)`;
  return `(SELECT json_build_object(
             'bbox', json_build_array(${['west', 'south', 'east', 'north'].map(edge => degrees(`wf.${edge}`)).join(', ')}),
             'anchorPoint', json_build_array(${degrees('wf.center_lng')}, ${degrees('wf.center_lat')}))
           FROM geometry_focus((SELECT ST_Collect(wf_el.location) FROM ${pointsShownSql(place, 'wf_el')}
                                 WHERE ${shown('wf_el')})) wf
          WHERE wf.west IS NOT NULL)`;
}

/**
 * Whether some point the place `place` shows meets `where`, past the joins
 * `joins` from it: an EXISTS per arm, joined by OR, so the own arm is the
 * question as it was asked before parts, which the planner can answer from
 * either side (from a region's placements, from the open candidates), and the
 * leaves' arm a probe of a table that holds only wholes' leaves. `point` is
 * bound to the point in both, and `where` reads it.
 */
export function somePointShownSql(place: string, point: string, where: string, joins = ''): string {
  return `(EXISTS (SELECT 1 FROM experience_locations ${point} ${joins}
                  WHERE ${point}.experience_id = ${place} AND ${where})
       OR EXISTS (SELECT 1 FROM whole_leaves ${point}_leaf
                    JOIN experience_locations ${point} ON ${point}.experience_id = ${point}_leaf.leaf_id ${joins}
                   WHERE ${point}_leaf.whole_id = ${place} AND ${where}))`;
}

/**
 * What a reader calls the point `point`. A serial site's part is a place, and
 * its point is called what the part is (ADR-0156): Beffroi de Mons, or the
 * name a curator gave the part. Where the list names the component nothing
 * (`names_nothing()`: it calls two parts of Tarraco "The ") the part is named
 * for its own Wikipedia article, "Roman villa of Centcelles", and where it has
 * none for its site with the reference, which beside the site's other points
 * would repeat both, so the point keeps a null, which the web labels by the
 * reference or the coordinate (`locationLabel`): "1708-003" for a section of
 * the Via Appia. A part another kind brought and a merge made a site's part
 * names itself (#1250), and its point is called by its own name where it has
 * one and the part's otherwise (#1924): Etchmiadzin Cathedral's point was
 * listed by its coordinates. Any other point is called by its own name.
 *
 * The part names itself by a kind a reader is shown (`placeOfferedSql`): a
 * membership waiting for a curator, or one its kind's rule refused, changes
 * nothing a reader reads (ADR-0025 decision 5). Mount Fuji, a part of
 * Fujisan with a Places of worship membership still unread, keeps its point
 * called Mount Fuji rather than the component's listed "Fujisan Moutain Area"
 * (#2283).
 */
export function pointNameSql(point = 'el'): string {
  return pointNameBySql(point, placeOfferedSql('prt_name'));
}

/**
 * `pointNameSql` as the catalogue holds the part, by any membership of a real
 * kind (`placeHoldsKindSql`), read or not, as the writers that name a
 * part's point ask it: what the World Heritage reading compares with UNESCO's
 * list, never a reader's read.
 */
export function pointNameAsHeldSql(point = 'el'): string {
  return pointNameBySql(point, placeHoldsKindSql('prt_name.id'));
}

/**
 * A point's name, `kinded` saying over `prt_name` whether its part names
 * itself. A part no list names (a curator's, a Wikidata statement's) is called
 * by its own name: only a component's name can be its site's with the
 * reference.
 */
function pointNameBySql(point: string, kinded: string): string {
  const own = `CASE WHEN NOT names_nothing(${point}.name) THEN ${point}.name END`;
  return `CASE WHEN ${pointOfPartSql(point)}
               THEN (SELECT CASE WHEN ${kinded} THEN COALESCE(${own}, prt_name.name)
                                 WHEN NOT names_nothing(${point}.name) OR ${claimedSql('prt_name', 'name')}
                                      OR prt_name.metadata ? 'wikipediaUrl' OR NOT ${pointOfComponentSql(point)}
                                 THEN prt_name.name END
                       FROM experiences prt_name WHERE prt_name.id = ${point}.experience_id)
               ELSE ${own} END`;
}

/**
 * The picture a reader sees on the point `point`, as two select-list columns
 * `image_url` and `image_credit`: a serial site's part's own, off the part row
 * (ADR-0156 decision 3), with the credit taken from that row. A part another
 * kind brought holds its picture there as every place does: the Church of the
 * Intercession on the Nerl shows its own, not its site's montage (#1946). A
 * point of any other place holds no picture of its own, which the place holds
 * (#2117), so it reads null, as does a part with none, and the web fills it
 * with the site's picture and says so (`pointPicture`).
 */
export function pointPictureSql(point = 'el'): string {
  const ofPart = (column: string) => `(SELECT ${column} FROM experiences prt_pic WHERE prt_pic.id = ${point}.experience_id)`;
  return `CASE WHEN ${pointOfPartSql(point)} THEN ${ofPart("NULLIF(prt_pic.image_url, '')")} END AS image_url,
          CASE WHEN ${pointOfPartSql(point)} THEN ${ofPart("prt_pic.metadata -> 'imageCredit'")} END AS image_credit`;
}

/**
 * The English Wikipedia article a reader follows from the point `point`, as
 * the select-list column `wikipedia_url` (#1963): a serial site's part's own,
 * off the part row (ADR-0156 decision 3), as `pointPictureSql` reads the
 * picture. Never the site's: a part's article is the part's. Null where it
 * holds none, and on a point of any other place, whose article is the
 * place's (#2117).
 */
export function pointArticleSql(point = 'el'): string {
  return `CASE WHEN ${pointOfPartSql(point)}
               THEN (SELECT NULLIF(prt_art.metadata ->> 'wikipediaUrl', '') FROM experiences prt_art
                      WHERE prt_art.id = ${point}.experience_id) END AS wikipedia_url`;
}

/**
 * The line under a point's name (#1270): a serial site's part's subtitle, off
 * the part row (ADR-0156 decision 3), as the select-list column
 * `description`. A point of any other place has none: the place's subtitle
 * is the place's (#2117).
 */
export function pointSubtitleSql(point = 'el'): string {
  return `CASE WHEN ${pointOfPartSql(point)}
               THEN (SELECT NULLIF(prt_sub.subtitle, '') FROM experiences prt_sub WHERE prt_sub.id = ${point}.experience_id)
               END AS description`;
}

/**
 * What a curator has claimed on the point `point`, as a point's read names it:
 * the point's own claims, and for a serial site's part the claims on its row's
 * picture, subtitle and article (ADR-0156 decision 3), the subtitle's under the
 * name a point's read gives the line, `description`, and on its name where the
 * point is called by it: a part that holds a kind of its own names itself, and
 * its point keeps its own name and claim (`pointNameSql`), by a kind a reader
 * is shown, as the name is.
 */
export function pointClaimsSql(point = 'el'): string {
  return pointClaimsBySql(point, placeOfferedSql('prt_own'));
}

/** `pointClaimsSql` as the catalogue holds the part, as `pointNameAsHeldSql` names its point: a run's record of a point. */
export function pointClaimsAsHeldSql(point = 'el'): string {
  return pointClaimsBySql(point, placeHoldsKindSql('prt_own.id'));
}

/** A point's claims, `kinded` saying over `prt_own` whether its part names itself. */
function pointClaimsBySql(point: string, kinded: string): string {
  return `CASE WHEN ${pointOfPartSql(point)}
               THEN (SELECT COALESCE(array_agg(DISTINCT claim), '{}')::varchar[]
                       FROM (SELECT unnest(${point}.curated_fields) AS claim
                             UNION
                             SELECT CASE prt_claim WHEN 'subtitle' THEN 'description' ELSE prt_claim END
                               FROM experiences prt_own,
                                    unnest(prt_own.curated_fields) AS prt_claim
                              WHERE prt_own.id = ${point}.experience_id
                                AND (prt_claim IN ('image_url', 'subtitle', 'metadata.wikipediaUrl')
                                     OR (prt_claim = 'name' AND NOT ${kinded}))) claims)
               ELSE ${point}.curated_fields END`;
}

/**
 * The record of World Heritage components the point `point` reads as its
 * line's (ADR-0198, ADR-0200): a part holds one in each whole, and the one
 * under the point's reference, compared as the run compares it (case aside,
 * `823-001B`), is the point's, else the earliest whole's; a site's own point
 * reads the site's record of itself only under its own reference, since a
 * site's other points (a point another source placed) are no line of it.
 * `columns` is what to select of it, under `alias`.
 */
export function pointRecordSql(point: string, alias: string, columns: string): string {
  return `(SELECT ${columns} FROM ${MEMBERSHIPS} ${alias}
            WHERE ${alias}.experience_id = ${point}.experience_id AND ${componentRecordSql(alias)}
              AND (${alias}.whole_id <> ${alias}.experience_id
                   OR lower(${alias}.external_id) = lower(${point}.external_ref))
            ORDER BY (lower(${alias}.external_id) = lower(${point}.external_ref)) IS TRUE DESC, ${alias}.whole_id
            LIMIT 1)`;
}

/**
 * The Wikidata item the point `point` is, as an SQL expression: off its
 * line's record (`pointRecordSql`), a part's in its whole or a site's in itself
 * (ADR-0156 decision 2, ADR-0200). A point no record answers has none.
 */
export function pointItemSql(point = 'el'): string {
  return pointRecordSql(point, 'pi_rec', 'pi_rec.wikidata_items[1]');
}

/**
 * A curator chose the item of the point `point` (#1272): `wikidata_items`
 * among the claims of its line's record.
 */
export function pointItemClaimedSql(point = 'el'): string {
  return `COALESCE(${pointRecordSql(point, 'pc_rec', claimedSql('pc_rec', 'wikidata_items'))}, false)`;
}

/**
 * The point `point` is a line point of a part of the whole `whole` (an SQL
 * expression): `is_part_line_point()`'s rule, placed by the whole's own record
 * in a kind or by nothing, written out so the planner runs it as two index
 * probes. A SQL function holding a sub-select is not inlined, and called once
 * per rough point it cost about 70 µs, most of what `pointRoughSql` added to a
 * hot read (#2123). The spec of `pointRoughSql` holds the two to each other.
 */
export function partLinePointSql(point: string, whole: string): string {
  return `(NOT EXISTS (SELECT 1 FROM experience_location_placements line_any WHERE line_any.location_id = ${point}.id)
           OR EXISTS (SELECT 1 FROM experience_location_placements line_own
                        JOIN ${MEMBERSHIPS} line_site ON line_site.id = line_own.membership_id
                       WHERE line_own.location_id = ${point}.id AND line_site.experience_id = ${whole}
                         AND ${kindRecordSql('line_site')}))`;
}

/**
 * Why the point `point` stands only roughly where its component is, as an SQL
 * expression, `whole-minute` or `shared`, or NULL where it stands well enough
 * (#1853, ADR-0213 decision 5): "approximate", the one statement every reader
 * composes, the ring a visitor's map draws and the *Where is it?* card alike.
 * How roughly the list placed the line is its record's
 * (`reported_location_rough`, read through `pointRecordSql`), resolved by the
 * site's run for the site's area (`listingRoughSql`, `partFieldsWriter.ts`),
 * never stored on the place. The point is rough while it carries no curator's
 * claim on its coordinate (a curator who placed it, or kept the list's point,
 * answered where it stands), still stands at the record's coordinate (to the
 * sixth decimal, as the list is read), and is the line's own point
 * (`partLinePointSql`: another kind's point on a part is that kind's). Only
 * a point whose place holds a rough record, or which keeps a stored reason
 * (below), looks for its record, and the line test runs only for a rough
 * line's point, so a hot read pays next to nothing for every other point.
 *
 * A move the list made waits for a curator under a gated source: the point a
 * reader sees keeps the list's old coordinate while the record already holds
 * the new one, and an unread arrival names the point it replaces
 * (`withdrawal_deferred_for_location_id`). The record says nothing of the old
 * coordinate, so such a point keeps the reason the run stored when it was the
 * list's (`experience_locations.approximate`): the coordinate on screen is
 * still the rough one, until the arrival is published, or for good once it is
 * refused. The point's claim, coordinate and stored reason stand for the
 * place's until the points go (#2124).
 */
export function pointRoughSql(point = 'el'): string {
  const rec = 'rough_rec';
  const sixth = (axis: 'X' | 'Y', geom: string) => `round(ST_${axis}(${geom})::numeric, 6)`;
  const heldBack = `EXISTS (SELECT 1 FROM experience_locations rough_arrival
                             WHERE rough_arrival.withdrawal_deferred_for_location_id = ${point}.id
                               AND rough_arrival.merged_into_id IS NULL)`;
  const reason = pointRecordSql(point, rec, `CASE
      WHEN ${sixth('X', `${point}.location`)} <> ${sixth('X', `${rec}.reported_location`)}
        OR ${sixth('Y', `${point}.location`)} <> ${sixth('Y', `${rec}.reported_location`)}
        OR ${rec}.reported_location IS NULL
        THEN CASE WHEN ${point}.approximate IS NOT NULL AND ${heldBack} THEN ${point}.approximate END
      WHEN ${rec}.reported_location_rough IS NULL THEN NULL
      WHEN ${rec}.whole_id <> ${rec}.experience_id AND NOT ${partLinePointSql(point, `${rec}.whole_id`)} THEN NULL
      ELSE ${rec}.reported_location_rough END`);
  // The place holds a rough record, or the point a stored reason: an
  // uncorrelated set, hashed once per statement, so every other point is
  // answered without a lookup.
  return `CASE WHEN ${claimedSql(point, 'location')} THEN NULL
               WHEN ${point}.approximate IS NOT NULL
                 OR ${point}.experience_id IN (SELECT rough_place.experience_id FROM ${MEMBERSHIPS} rough_place
                                                WHERE rough_place.reported_location_rough IS NOT NULL)
               THEN ${reason} END`;
}

/**
 * Some component already is the item `item` (an SQL expression): a record of
 * a list line carries it, a part's or a site's own (ADR-0200), since a
 * component is one item and an item one component.
 */
export function itemHeldSql(item: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held_rec
                   WHERE ${componentRecordSql('held_rec')} AND held_rec.wikidata_items @> ARRAY[(${item})::text])`;
}

/**
 * The point `point` is the point of a part of a whole, whose own row holds its
 * picture, subtitle and article (ADR-0156 decision 3): what a reader shows and
 * a curator corrects for such a point is the part row's, never the point's.
 * Whoever made it a part: UNESCO's list, a Wikidata statement or a curator's
 * word. The Giralda, which a curator put into Seville's site, is listed among
 * the site's places by its name and shows its own picture (#2531).
 */
export function pointOfPartSql(point = 'el'): string {
  return `EXISTS (SELECT 1 FROM experience_parts pop WHERE pop.part_id = ${point}.experience_id)`;
}

/**
 * The point `point` is the point of a component of a serial site, a part the
 * World Heritage list names: what a run of the list writes from it (the
 * part's name, coordinate and reference, its picture, subtitle and article
 * from the component's item, a held proposal about it) is written for such a
 * point only. A part a curator or a Wikidata statement made is not the list's
 * to write.
 */
export function pointOfComponentSql(point = 'el'): string {
  return `EXISTS (SELECT 1 FROM experience_parts poc WHERE poc.part_id = ${point}.experience_id AND poc.reason = 'component')`;
}
