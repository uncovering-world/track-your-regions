/**
 * Each part of a serial World Heritage site outlined as itself (ADR-0242),
 * read from the OpenStreetMap layer after each swap onto the part's record in
 * its site (source World Heritage components, ADR-0198), beside the site
 * outlines (`siteOutlines.ts`), and after a run for the sites of the places
 * it moved (`placesOutlines.ts`, #3293). A serial site holds no outline: the Berlin
 * Modernism Housing Estates are seven estates, each drawn, hovered and ticked
 * as itself.
 *
 * A part takes its outline by this order of trust, the first that gives one:
 *
 * 1. **Its reference and its item agree**: an area tagged with the component's
 *    reference exactly (`ref:whc=456-007`, never the `bis` of a `ter`) that
 *    carries the part's own Wikidata item too, at any distance. The list's
 *    point is what is wrong then: Thessaloniki's Panagia Chalkeon stands 1.5 km
 *    from the point the list gives it, on way 50445383. The part's point moves
 *    onto the object (`followTheirRecords`, `db/partFieldsWriter.ts`).
 *    So does an area tagged with the site's number that carries the part's own
 *    item (ADR-0286): St Leonard's in Lipnica Murowana is way 228793723,
 *    21.6 km from the list's point. Joined with such an area are the areas
 *    carrying the same item within `PART_PIECE_REACH_M` of it: Avdat's ruins
 *    carry both ids and lie in the national park that carries the item, and
 *    the Augusteum stands 36 m from the Lutherhaus.
 * 2. **Its reference**, on an area within `PART_REACH_M` of the part's pin and
 *    nearer to it than to any other part: a mapper's numbering off by one
 *    names the neighbour, which stands nearer. Nor where an area carrying the
 *    part's own item, which tier 4 could give it, lies apart from it and
 *    nearer the pin (ADR-0244): Zisa Palace's reference is on a university
 *    building 277 m off, its item on the palace 19 m from the list's point,
 *    which tier 4 then gives it.
 * 3. **The site's own areas**, those tagged with the site's number, each
 *    polygon of each object apart: the one holding this part's pin alone, or
 *    holding none and nearest to it within the reach, with no other part about
 *    as near. Trier's Cathedral and Liebfrauenkirche touch and stay two;
 *    Siemensstadt takes its three pieces; the German mine buildings tagged
 *    with Mount Wuyi's number, 8,940 km away, are no part's. A polygon over
 *    twice the area the part's own item draws is not its ground
 *    (`PART_OVER_ITS_ITEM`: Werrikimbe is its park, not the parks beside it).
 *    A polygon the part is only nearest to is its own when it is a piece of an
 *    object another piece of which holds its pin, or when it covers a quarter
 *    of its item's area at least (`PART_UNDER_ITS_ITEM`), or, where no item
 *    draws an area, when it lies within its own reach of the pin
 *    (`PART_PIECE_REACH_M`): Mount Wuyi's second part is no 1.6 ha piece
 *    794 m off.
 * 4. **Its item**, on an area within the reach that is no administrative or
 *    cadastral boundary: Britz's Hufeisensiedlung is way 256541563 by
 *    Q644490, which carries no reference; Pingyao's county is never Pingyao.
 *    The layer keeps whole every area carrying a part's item that is no
 *    such boundary (`partItems`), where it would otherwise keep a point:
 *    Sint-Romboutskathedraal's church, the Big Wild Goose Pagoda.
 * 5. **A ring of its site's relation** (ADR-0243): a polygon of a member of
 *    the `type=site` relation tagged with the site's number that is an area,
 *    a closed way or a multipolygon the layer keeps whole for it (#2742),
 *    that holds the part's pin and no other part's, under the bounds tier 3
 *    puts on a polygon holding the pin. A ring carries no tag and no role, so
 *    holding the pin alone is all that makes it the part's: a ring holding no
 *    pin is no part's, however near. Kin Bineola is its 567 ha unit of Chaco
 *    Culture's relation 9808426.
 *
 * At every tier (ADR-0288):
 *
 * - an object over `PART_OVER_ITS_OWN_AREA` times the part's own inscribed
 *   area (#2811) is not the part's, each object judged by itself, and a lower
 *   tier may still give the part one: Tell Eridu's reference is on its buffer
 *   zone of 1,048 ha, its item on the city. A site whose areas do not add up
 *   measures nothing (`areasAreYardstickSql`), so a slip in a figure takes no
 *   outline away: the Cité du Rivage ancienne, 7.2 ha, is given 0.0547. A part
 *   with no area of its own, or on such a site, is bounded by the property
 *   alone. Nothing is held for being narrow: a building is nearly always the
 *   right one in its inscribed grounds;
 * - a `place=region` is no part's (Marmolada, Brenta);
 * - an item two parts of one site carry names neither, at tiers 1 and 4: the
 *   list puts Dzordzor's chapel and its village at one point, under one item.
 *
 * An area that holds another part's pin is never one part's at any tier, unless
 * that part stands on an outline of its own inside it, which is drawn above it:
 * Pompeii's area around the Villa dei Misteri, once the Villa holds its own.
 * Such an area, at any distance where it names the part by two ids, and an
 * area tagged with one of the part's ids alone that lies past the reach, and
 * one refused as far wider than the part, is held for a person
 * (`PART_OUTLINES_HELD_SQL`, the check `part-outline-held`).
 * An outline over three times the site's inscribed property is no part's
 * (`outline_over_the_property()`), as it is no site's.
 *
 * A part whose point lies off its own outline stands on it (`place_stands_at()`,
 * ADR-0244): at any distance on an object of tier 1, within
 * 500 m of its point on an object only one of its ids names, so a small part
 * under the hectare that makes an area is drawn on the building, not at the
 * list's point. Farther off, the part keeps its point and is held for a person
 * (`PART_POINTS_HELD_SQL`). The site's follower moves a part in no kind
 * (`followTheirRecords`); a part in one follows by trigger, as its outline is
 * written (`shown_reading()`).
 *
 * The views are written by `db/recordGeometryWriter.ts`; whether a part then
 * gives up its coordinate for its outline is `place_ground()`'s, and its
 * regions follow from it in the same commit (`settle_place_ground()`, #3351).
 */

import { inTransaction, pool } from '../../../db/index.js';
import { lockExperience } from '../../../db/experienceWriter.js';
import {
  COMPONENT_SOURCE_ID, MEMBERSHIPS, membershipAdmittedInKindSql, partRecordSql, WORLD_HERITAGE_SOURCE_ID,
} from '../../../db/membership.js';
import { claimedSql } from '../../../db/claims.js';
import { areasAreYardstickSql } from '../../../db/inscription.js';
import { followTheirRecords, partFollowsSql } from '../../../db/partFieldsWriter.js';
import { hasPinSql } from '../../../db/readerPredicates.js';
import { writeRecordViews, type ViewsWritten } from '../../../db/recordGeometryWriter.js';
import { isAreaSql, objectRefSql } from './siteOutlines.js';

/** How far from a part's pin an area may lie and still be its own: an outline's reach (`outline_reaches_place()`). */
export const PART_REACH_M = 1000;

/**
 * How far a second part is measured from a polygon for the tie: one and a
 * half times the reach plus 50 m, so a part 1,050 m off still ties one 950 m
 * off, though only the first may win the polygon.
 */
const PART_TIE_REACH_M = 1.5 * PART_REACH_M + 50;

/**
 * How many times the area the part's own item draws a polygon of the site may
 * cover and still be the part's: relation 361693 draws Werrikimbe with the
 * parks beside it, 100,767 ha against the park's 35,066 (2.9 times), while
 * every other polygon holding a part's pin is under 1.6 times its item's.
 */
export const PART_OVER_ITS_ITEM = 2;

/**
 * The share of the area the part's own item draws below which a polygon of the
 * site the part is only nearest to is a piece of it, never its ground:
 * Hattusa's 11.7 ha piece against its 59.5 ha city, Cerveteri's tombs against
 * the Banditaccia's 40 ha.
 */
export const PART_UNDER_ITS_ITEM = 0.25;

/**
 * Where the catalogue knows no area of the part, how near a polygon it is only
 * nearest to must lie to be its own: within this, or within twice the
 * polygon's own radius, farther than which the pin stands for more than the
 * piece. Mount Wuyi's second part is no 1.6 ha piece 794 m off; a wooden
 * church is its own building 9 m from the list's point. Tier 1 joins an area
 * of the part's item to one the site's number and the item name within the
 * same distance.
 */
export const PART_PIECE_REACH_M = 100;

/**
 * How many times its own inscribed area an object may cover and still be the
 * part's (ADR-0288). The Keutschacher See's lake is 666 times its pile
 * dwelling, and the nature reserve around the Sacro Monte of Ghiffa 18 times
 * the chapels, while Aztec Ruins' national monument, 11.6 times the ruins'
 * 11 ha, is the place a traveller goes to. Between twice and this many times,
 * nearly every object is the part with its grounds.
 */
export const PART_OVER_ITS_OWN_AREA = 15;

/**
 * The tags of a boundary drawn for administration, never a place: Pingyao's
 * county, Staré Město's cadastral area. One entry a tag, as the layer's flex
 * style reads them (`administrativeFile`, `layer.lua`): a key on its own is
 * carried with any value, `key=a,b` with one of those. Tier 4 refuses an area
 * carrying one, and the layer keeps such an area a point where only a
 * part's item would draw it.
 */
export const ADMINISTRATIVE_TAGS = ['admin_level', 'boundary=administrative,cadastral'] as const;

/** The tags `tags` of a layer object hold one of `ADMINISTRATIVE_TAGS`. */
export function administrativeTagsSql(tags: string): string {
  return `(${ADMINISTRATIVE_TAGS.map((entry) => {
    const [key, values] = entry.split('=');
    if (values === undefined) return `${tags} ? '${key}'`;
    const literals = values.split(',').map(value => `'${value}'`).join(', ');
    return `COALESCE(${tags}->>'${key}' IN (${literals}), false)`;
  }).join(' OR ')})`;
}

/**
 * The items of the parts of the serial sites the World Heritage list admits,
 * of the parts tier 4 reads (a pin, not merged, not gone): the layer keeps
 * whole an area carrying one, so the part's own area is there to read
 * (`drawnItems`, `layer.lua`). A rule of the cut, so the layer's digest reads
 * it (`layerRules.ts`).
 */
export const PART_ITEMS_SQL = `
  SELECT DISTINCT item FROM ${MEMBERSHIPS} r
   CROSS JOIN LATERAL unnest(r.wikidata_items) AS item
   JOIN experiences pe ON pe.id = r.experience_id
  WHERE ${partRecordSql('r')} AND item ~ '^Q[1-9][0-9]*$'
    AND ${hasPinSql('pe')} AND pe.merged_into_id IS NULL AND NOT pe.gone
    AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                 WHERE m.experience_id = r.whole_id AND m.source_id = ${WORLD_HERITAGE_SOURCE_ID}
                   AND ${membershipAdmittedInKindSql('m')})
  ORDER BY 1`;

/** The items of the parts tier 4 reads: the areas the layer keeps whole for a part's outline. */
export async function partItems(): Promise<string[]> {
  const result = await pool.query<{ item: string }>(PART_ITEMS_SQL);
  return result.rows.map(row => row.item);
}

/**
 * The layer object `alias` may be a part's outline at some tier: an area, and
 * no `place=region`, which names a stretch of country rather than a place in
 * it. The massif of Brenta is drawn with 71,009 ha around an inscribed 11,135.
 */
function mayOutlineAPartSql(alias: string): string {
  return `(${isAreaSql(alias)} AND ${alias}.tags->>'place' IS DISTINCT FROM 'region')`;
}

/** `m2` is too much ground to be the part's, whose own inscribed area is `ownHa`, NULL where nothing measures it. */
function wideSql(m2: string, ownHa: string): string {
  return `COALESCE(${m2} / 10000 > ${PART_OVER_ITS_OWN_AREA} * ${ownHa}, false)`;
}

/** Another part of the site of `p` carries the item of the layer object `o` too, so the item names neither (ADR-0286, ADR-0288). */
const SHARED_ITEM_SQL = `EXISTS (SELECT 1 FROM parts twin
                        WHERE twin.whole_id = p.whole_id AND twin.part_id <> p.part_id AND o.wikidata = ANY (twin.items))`;

/**
 * Whether the area `geom` holds the pin of `x`, a part of the same site, as
 * that part's: not where `x` stands on an outline of its own lying inside the
 * area, a smaller place drawn above it.
 */
function holdsPinOfSql(geom: string, x: string): string {
  return `(ST_Covers(${geom}, ${x}.pin)
           AND NOT (${x}.own IS NOT NULL AND ST_CoveredBy(${x}.own, ${geom}) AND ST_Area(${x}.own) < ST_Area(${geom})))`;
}

/**
 * The condition that keeps a read of the parts' outlines to the serial sites
 * of the places `$n` names (#3293): the site `whole` is one of them, or holds
 * one as a part. Every part of such a site is read, since a part's outline
 * turns on its siblings' pins: a sibling moved into an area frees it for none.
 */
export function sitesOfPlacesSql(whole: string, n: number): string {
  return `(${whole} = ANY($${n}::int[])
           OR EXISTS (SELECT 1 FROM experience_parts touched
                       WHERE touched.whole_id = ${whole} AND touched.part_id = ANY($${n}::int[])))`;
}

/**
 * The statement's common part, over the layer in place, over every serial
 * site, or with `scope`, a condition on the site's record `m`, over some
 * (`sitesOfPlacesSql`). It yields `parts` (each part's record in its site, with the part's pin),
 * `judged` (each area tagged with a part's reference, carrying its item, or
 * carrying its item and the site's number, with what it holds of the other
 * parts), `given` (each polygon of the site's own areas, with the parts whose
 * pins it holds and the parts within the tie's reach by distance, of which only
 * one within the reach may win it)
 * and `ringed` (each ring of the site's relation holding a part's pin, with
 * the parts whose pins it holds).
 */
function partAreasSql(scope: string): string {
  return `
  sites AS MATERIALIZED (
    SELECT DISTINCT ON (m.experience_id) m.experience_id AS whole_id, m.external_id AS whc, i.area_ha,
           ${areasAreYardstickSql('m.experience_id')} AS adds_up
      FROM ${MEMBERSHIPS} m LEFT JOIN record_heritage_inscriptions i ON i.record_id = m.id
     WHERE m.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND ${membershipAdmittedInKindSql('m')} AND m.external_id ~ '^[0-9]+$'
       AND EXISTS (SELECT 1 FROM experience_parts its_parts WHERE its_parts.whole_id = m.experience_id)
       AND ${scope}
     ORDER BY m.experience_id, m.id),
  pins AS MATERIALIZED (
    SELECT ep.whole_id, pe.id AS part_id, pe.pin,
           CASE WHEN ST_Covers(pe.boundary, pe.pin) THEN pe.boundary END AS own
      FROM experience_parts ep JOIN experiences pe ON pe.id = ep.part_id
     WHERE ep.whole_id IN (SELECT whole_id FROM sites)
       AND ${hasPinSql('pe')} AND pe.merged_into_id IS NULL AND NOT pe.gone),
  parts AS MATERIALIZED (
    SELECT r.id AS record_id, r.whole_id, r.experience_id AS part_id, r.external_id AS ref,
           COALESCE(r.wikidata_items, '{}') AS items, x.pin,
           -- What the part was inscribed with, where the site's areas measure anything.
           CASE WHEN s.adds_up THEN inscribed.area_ha END AS own_ha
      FROM ${MEMBERSHIPS} r JOIN pins x ON x.whole_id = r.whole_id AND x.part_id = r.experience_id
      JOIN sites s ON s.whole_id = r.whole_id
      LEFT JOIN record_heritage_inscriptions inscribed ON inscribed.record_id = r.id
     WHERE r.source_id = ${COMPONENT_SOURCE_ID} AND r.whole_id <> r.experience_id),
  objects AS MATERIALIZED (
    SELECT p.record_id, p.whole_id, p.part_id, p.pin, 'ref' AS by, ${objectRefSql('o')} AS ref, o.geom,
           'ref:whc=' || p.ref || CASE WHEN o.wikidata = ANY (p.items) THEN ' wikidata=' || o.wikidata ELSE '' END AS tag,
           false AS shared, ${wideSql('ST_Area(o.geom::geography)', 'p.own_ha')} AS wide
      FROM parts p JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' = p.ref
     WHERE ${mayOutlineAPartSql('o')}
    UNION ALL
    SELECT p.record_id, p.whole_id, p.part_id, p.pin, 'item', ${objectRefSql('o')}, o.geom, 'wikidata=' || o.wikidata,
           ${SHARED_ITEM_SQL}, ${wideSql('ST_Area(o.geom::geography)', 'p.own_ha')}
      FROM parts p JOIN osm_objects o ON o.wikidata = ANY (p.items)
     WHERE ${mayOutlineAPartSql('o')} AND NOT ${administrativeTagsSql('o.tags')}
    UNION ALL
    -- The site's number and the part's own item on one area.
    SELECT p.record_id, p.whole_id, p.part_id, p.pin, 'number', ${objectRefSql('o')}, o.geom,
           'ref:whc=' || (o.tags->>'ref:whc') || ' wikidata=' || o.wikidata,
           false, ${wideSql('ST_Area(o.geom::geography)', 'p.own_ha')}
      FROM sites s JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (s.whc, s.whc || 'rev')
      JOIN parts p ON p.whole_id = s.whole_id AND o.wikidata = ANY (p.items)
     WHERE ${mayOutlineAPartSql('o')} AND NOT ${SHARED_ITEM_SQL}),
  judged AS MATERIALIZED (
    SELECT c.record_id, c.whole_id, c.by, c.ref, c.tag, c.geom, c.shared, c.wide,
           ST_Covers(c.geom, c.pin) AS holds,
           ST_DWithin(c.geom::geography, c.pin::geography, ${PART_REACH_M}) AS near,
           ST_Distance(c.geom::geography, c.pin::geography) AS from_pin,
           count(x.part_id) FILTER (WHERE ${holdsPinOfSql('c.geom', 'x')}) AS others,
           COALESCE(bool_or(ST_DWithin(c.geom::geography, x.pin::geography, ${PART_REACH_M})
                            AND ST_Distance(c.geom::geography, x.pin::geography)
                                < ST_Distance(c.geom::geography, c.pin::geography)), false) AS nearer
      FROM objects c LEFT JOIN pins x ON x.whole_id = c.whole_id AND x.part_id <> c.part_id
     GROUP BY c.record_id, c.whole_id, c.part_id, c.pin, c.by, c.ref, c.tag, c.geom, c.shared, c.wide),
  polygons AS MATERIALIZED (
    SELECT s.whole_id, ${objectRefSql('o')} AS ref, 'ref:whc=' || (o.tags->>'ref:whc') AS tag, piece.geom
      FROM sites s JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (s.whc, s.whc || 'rev')
     CROSS JOIN LATERAL ST_Dump(o.geom) piece
     WHERE ${mayOutlineAPartSql('o')} AND ST_Dimension(piece.geom) = 2),
  measured AS MATERIALIZED (
    SELECT g.whole_id, g.ref, g.tag, g.geom, x.part_id, ${holdsPinOfSql('g.geom', 'x')} AS holds,
           ST_Distance(g.geom::geography, x.pin::geography) AS d
      FROM polygons g JOIN pins x ON x.whole_id = g.whole_id
     WHERE ST_DWithin(g.geom::geography, x.pin::geography, ${PART_TIE_REACH_M})),
  given AS MATERIALIZED (
    SELECT m.whole_id, m.ref, m.tag, m.geom, ST_Area(m.geom::geography) AS m2,
           array_agg(m.part_id ORDER BY m.d, m.part_id) FILTER (WHERE m.holds) AS holding,
           array_agg(m.part_id ORDER BY m.d, m.part_id) AS nearest,
           array_agg(m.d ORDER BY m.d, m.part_id) AS distances
      FROM measured m
     GROUP BY m.whole_id, m.ref, m.tag, m.geom),
  rings AS MATERIALIZED (
    -- Each polygon of the members of the site's site relation that are
    -- areas, which the layer keeps whole and names the relation on (#2742):
    -- a closed member way's area, a member multipolygon's pieces. The
    -- relation is credited (ADR-0243).
    SELECT s.whole_id, ${objectRefSql('o')} AS ref, 'type=site ref:whc=' || (o.tags->>'ref:whc') AS tag, piece.geom
      FROM sites s JOIN osm_objects o ON o.tags ? 'ref:whc' AND o.tags->>'ref:whc' IN (s.whc, s.whc || 'rev')
      JOIN osm_objects member ON member.site_relations @> ARRAY['relation/' || o.osm_id]
     CROSS JOIN LATERAL ST_Dump(member.geom) piece
     WHERE o.osm_type = 'R' AND o.tags->>'type' = 'site' AND ${mayOutlineAPartSql('member')} AND ST_Dimension(piece.geom) = 2),
  ringed AS MATERIALIZED (
    SELECT g.whole_id, g.ref, g.tag, g.geom, ST_Area(g.geom::geography) AS m2,
           array_agg(x.part_id ORDER BY x.part_id) FILTER (WHERE ${holdsPinOfSql('g.geom', 'x')}) AS holding
      FROM rings g JOIN pins x ON x.whole_id = g.whole_id AND ST_Covers(g.geom, x.pin)
     GROUP BY g.whole_id, g.ref, g.tag, g.geom),
  item_areas AS MATERIALIZED (
    -- An object that is not the part's says nothing of how large the part is.
    SELECT DISTINCT ON (its.record_id) its.record_id, ST_Area(its.geom::geography) AS m2
      FROM objects its
     WHERE its.by = 'item' AND NOT its.wide AND NOT its.shared
     ORDER BY its.record_id, ST_Distance(its.geom::geography, its.pin::geography), ST_Area(its.geom) DESC)`;
}

/**
 * Each part's areas at each tier, and the first tier that gives it one: rows
 * `(record_id, tier, ref, tag, geom)` of `kept`. Two parts about as near a
 * polygon holding neither pin are a tie, which gives it to neither: the
 * second's distance under one and a half times the first's plus 50 m
 * (Hronsek's church and belfry, 4 m and 24 m from one piece). `scope` as for
 * `partAreasSql`.
 */
function partTiersSql(scope: string): string {
  return `
  ${partAreasSql(scope)},
  offered AS (
    SELECT j.record_id, 1 AS tier, j.ref, j.tag, j.geom, j.wide FROM judged j
     WHERE j.tag LIKE '% wikidata=%' AND j.others = 0
    UNION ALL
    -- Joined with an area named by the site's number and the item: each area
    -- beside it that carries the same item. Avdat's ruins carry both, and lie in
    -- the national park that carries the item.
    SELECT j.record_id, 1, j.ref, j.tag, j.geom, j.wide FROM judged j
     WHERE j.by = 'item' AND j.others = 0
       AND EXISTS (SELECT 1 FROM judged named
                    WHERE named.record_id = j.record_id AND named.by = 'number' AND named.others = 0 AND NOT named.wide
                      AND named.ref <> j.ref AND named.tag LIKE '% ' || j.tag
                      AND ST_DWithin(named.geom::geography, j.geom::geography, ${PART_PIECE_REACH_M}))
    UNION ALL
    SELECT j.record_id, 2, j.ref, j.tag, j.geom, j.wide FROM judged j
     WHERE j.by = 'ref' AND j.near AND j.others = 0 AND NOT j.nearer
       -- Nor where an area the part's own item draws, which tier 4 could give
       -- it, lies apart from it and nearer its pin: the reference was copied
       -- onto a neighbour, as Zisa Palace's onto a university building 277 m
       -- from the palace its item outlines.
       AND NOT EXISTS (SELECT 1 FROM judged its
                        WHERE its.record_id = j.record_id AND its.by = 'item' AND its.near AND its.others = 0
                          AND NOT its.shared AND NOT its.wide
                          AND NOT ST_Intersects(its.geom, j.geom) AND its.from_pin < j.from_pin)
    UNION ALL
    SELECT p.record_id, 3, g.ref, g.tag, g.geom, ${wideSql('g.m2', 'p.own_ha')}
      FROM given g JOIN parts p ON p.whole_id = g.whole_id LEFT JOIN item_areas i ON i.record_id = p.record_id
     WHERE NOT COALESCE(g.m2 > ${PART_OVER_ITS_ITEM} * i.m2, false)
       AND ((cardinality(g.holding) = 1 AND g.holding[1] = p.part_id)
         OR (g.holding IS NULL AND g.nearest[1] = p.part_id AND g.distances[1] <= ${PART_REACH_M}
             AND (cardinality(g.distances) = 1 OR g.distances[2] >= 1.5 * g.distances[1] + 50)
             AND (EXISTS (SELECT 1 FROM given own
                           WHERE own.whole_id = g.whole_id AND own.ref = g.ref
                             AND cardinality(own.holding) = 1 AND own.holding[1] = p.part_id)
                  OR CASE WHEN i.m2 IS NOT NULL THEN g.m2 >= ${PART_UNDER_ITS_ITEM} * i.m2
                          ELSE g.distances[1] <= greatest(${PART_PIECE_REACH_M}, 2 * sqrt(g.m2 / pi())) END)))
    UNION ALL
    SELECT j.record_id, 4, j.ref, j.tag, j.geom, j.wide FROM judged j
     WHERE j.by = 'item' AND j.near AND j.others = 0 AND NOT j.shared
    UNION ALL
    SELECT p.record_id, 5, g.ref, g.tag, g.geom, ${wideSql('g.m2', 'p.own_ha')}
      FROM ringed g JOIN parts p ON p.whole_id = g.whole_id LEFT JOIN item_areas i ON i.record_id = p.record_id
     WHERE cardinality(g.holding) = 1 AND g.holding[1] = p.part_id
       AND NOT COALESCE(g.m2 > ${PART_OVER_ITS_ITEM} * i.m2, false)),
  candidates AS (
    -- Each object by itself: one far wider than the part is not the part's,
    -- and leaves the tier's others.
    SELECT o.record_id, o.tier, o.ref, o.tag, o.geom FROM offered o WHERE NOT o.wide),
  tiers AS (
    -- Each tier's areas joined, as the outline would be: the property's bound
    -- holds of the whole outline, never of each piece alone.
    SELECT c.record_id, c.tier, ST_Union(c.geom) AS geom
      FROM candidates c GROUP BY c.record_id, c.tier),
  chosen AS MATERIALIZED (
    SELECT DISTINCT ON (t.record_id) t.record_id, t.tier
      FROM tiers t JOIN parts p ON p.record_id = t.record_id JOIN sites s ON s.whole_id = p.whole_id
     WHERE NOT outline_over_the_property(t.geom, s.area_ha)
     ORDER BY t.record_id, t.tier),
  kept AS (SELECT c.* FROM candidates c JOIN chosen USING (record_id, tier))`;
}

/**
 * Each part's outline the layer in place draws, by record: the statement the
 * writer runs, over every serial site, or with `scope` over some.
 */
function partOutlinesSql(scope: string): string {
  return `
  WITH ${partTiersSql(scope)}
  SELECT kept.record_id, ST_Union(kept.geom) AS geom,
         array_agg(DISTINCT kept.ref ORDER BY kept.ref) AS object_refs, min(kept.tag) AS tag_read,
         NULL::text[] AS object_names
    FROM kept
   GROUP BY kept.record_id`;
}

/**
 * The areas held for a person, of the parts the layer gives no outline:
 * `(whole_id, part_id, ref, why)`, `why` being `several` for an area that holds
 * this part's pin, or lies within the reach of it, and holds another part's
 * too, or names this part by two ids and holds another's, however far
 * (Pompeii's area and the Villa dei Misteri; a ring of the site's relation
 * around the Colline Saint-Nicaise and the Champagne cellars under it), and `far` for an area that
 * carries only one of the part's ids and lies past the reach (way 169651622,
 * by one of Cité de Rimbert's ids), and `wide` for one a tier would give the
 * part but for its size against the part's own inscribed area (the Keutschacher
 * See around its pile dwelling). A part whose outline a curator corrected is
 * answered (ADR-0354). The check `part-outline-held` lists them.
 */
export const PART_OUTLINES_HELD_SQL = `
  WITH ${partTiersSql('TRUE')},
  held AS (
    SELECT j.record_id, j.ref, CASE WHEN j.others > 0 THEN 'several' ELSE 'far' END AS why
      FROM judged j
     WHERE (j.others > 0 AND (j.holds OR j.near OR j.tag LIKE '% wikidata=%'))
        -- Far, by one of the two ids only: an object naming the part by both,
        -- refused for its size alone, is not held, whichever id this row read.
        OR (NOT j.near AND j.tag NOT LIKE '% wikidata=%'
            AND NOT EXISTS (SELECT 1 FROM judged both_ids
                             WHERE both_ids.record_id = j.record_id AND both_ids.ref = j.ref AND both_ids.tag LIKE '% wikidata=%'))
    UNION
    SELECT p.record_id, g.ref, 'several'
      FROM (SELECT whole_id, ref, holding FROM given UNION ALL SELECT whole_id, ref, holding FROM ringed) g
      JOIN parts p ON p.whole_id = g.whole_id
     WHERE cardinality(g.holding) > 1 AND p.part_id = ANY (g.holding)
    UNION
    SELECT o.record_id, o.ref, 'wide' FROM offered o WHERE o.wide)
  SELECT p.whole_id, p.part_id, held.ref, min(held.why) AS why
    FROM held JOIN parts p ON p.record_id = held.record_id
   WHERE NOT EXISTS (SELECT 1 FROM chosen WHERE chosen.record_id = held.record_id)
     AND NOT EXISTS (SELECT 1 FROM experiences e WHERE e.id = p.part_id AND ${claimedSql('e', 'boundary')})
   GROUP BY p.whole_id, p.part_id, held.ref`;

/**
 * The parts held for a person whose own outline the layer gives lies too far
 * off to stand them on it (`place_stands_at()`, #2816): an object named by one
 * of the part's ids over 500 m from the point the part stands at, as rows
 * `(whole_id, part_id, ref, why, metres, here, on_outline)`, `why` being `far`,
 * with both points. Susan-ri Tomb, tagged with its component's reference
 * alone, lies 981 m from the list's point. A part a curator placed is the
 * curator's, as is one whose point's source a curator chose while that source
 * counts (`counted_views()`, as `shown_reading()` asks), and a part standing on its
 * outline holds no point to ask about.
 */
export const PART_POINTS_HELD_SQL = `
  SELECT DISTINCT ON (r.experience_id) r.whole_id, r.experience_id AS part_id,
         array_to_string(stood.objects, ', ') AS ref, 'far' AS why, stood.metres, part.location AS here,
         stood.on_outline
    FROM ${MEMBERSHIPS} r
    JOIN experiences part ON part.id = r.experience_id
   CROSS JOIN LATERAL place_stands_at(part.id, part.location, NULL) stood
   WHERE ${partRecordSql('r')} AND stood.far AND NOT ${claimedSql('part', 'location')}
     AND 'location' <> ALL (kept_as_held(part.id))
     AND NOT EXISTS (
       SELECT 1 FROM experience_view_choices c JOIN counted_views(part.id) v ON v.record_id = c.chosen_membership_id
        WHERE c.experience_id = part.id AND c.field = 'location')
     AND part.merged_into_id IS NULL AND NOT part.gone
   ORDER BY r.experience_id, r.whole_id`;

/**
 * Write the outline of every part of a serial site the layer in place draws,
 * current to `layerInstant`, on the part's record in its site: an outline
 * where the layer draws one, none where it no longer does or the site's kind
 * refuses it, and the one read before while its relation is broken (#3875). Answers the parts whose outline changed. With `places`, only
 * the parts of the sites of those places are read and written
 * (`sitesOfPlacesSql`, #3293): every other part keeps the outline it holds.
 */
export function writePartOutlines(layerInstant: Date, places?: readonly number[]): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'outline',
    viewsSql: partOutlinesSql(places ? sitesOfPlacesSql('m.experience_id', 1) : 'TRUE'),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE ${partRecordSql('r')} AND ${places ? sitesOfPlacesSql('r.whole_id', 1) : 'TRUE'}`,
    stillDrawnSql: `SELECT r.id FROM ${MEMBERSHIPS} r JOIN experiences part ON part.id = r.experience_id
                     WHERE ${partRecordSql('r')} AND part.merged_into_id IS NULL AND NOT part.gone
                       AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} site
                                    WHERE site.experience_id = r.whole_id AND site.source_id = ${WORLD_HERITAGE_SOURCE_ID}
                                      AND ${membershipAdmittedInKindSql('site')})`,
    params: places ? [[...places]] : [],
    door: 'local',
    readAt: layerInstant,
  });
}

/**
 * The parts not where the line each follows puts it (`partFollowsSql`), of
 * the records `recordFilter` keeps: a part a curator placed is where the claim
 * puts it.
 */
function partsOffTheirLineSql(recordFilter: string): string {
  return `SELECT f.part_id
     FROM (${partFollowsSql(recordFilter)}) f
     JOIN experiences part ON part.id = f.part_id
    WHERE part.location IS DISTINCT FROM f.location`;
}

/**
 * Let the parts whose stand an outline decides follow it (`followTheirRecords`):
 * the parts `changed`, whose outline this build added, changed or removed, and
 * every part an object in the layer names by two ids (a curator's kept outline
 * whose object is gone names it no longer), and every part not where its line
 * puts it, so a part a stopped build left behind is moved by the next. Each
 * site's parts under the site's lock, one site at a time, as the site's run
 * writes them. With `places`, only the parts of the sites of those places
 * (`sitesOfPlacesSql`). Answers those parts.
 */
export async function followPartOutlines(changed: readonly number[], places?: readonly number[]): Promise<number[]> {
  const scope = (record: string) => (places ? sitesOfPlacesSql(`${record}.whole_id`, 2) : 'TRUE');
  const parts = await pool.query<{ whole_id: number; parts: number[] }>(
    `SELECT r.whole_id, array_agg(DISTINCT r.experience_id ORDER BY r.experience_id) AS parts
       FROM ${MEMBERSHIPS} r
      WHERE ${partRecordSql('r')} AND ${scope('r')}
        AND (r.experience_id = ANY($1::int[])
             OR EXISTS (SELECT 1 FROM record_geometries g
                         WHERE g.record_id = r.id AND g.role = 'outline' AND g.tag_read LIKE 'ref:whc=% wikidata=%'
                           AND g.missing_since IS NULL)
             -- A part not where the line it follows puts it: its object lost a
             -- tag, or a stopped build left it there, and this read brings it back.
             OR r.experience_id IN (${partsOffTheirLineSql(scope('rec'))}))
      GROUP BY r.whole_id
      ORDER BY r.whole_id`,
    places ? [changed, [...places]] : [changed],
  );
  for (const { whole_id: site } of parts.rows) {
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, site);
      if (locked) await followTheirRecords(client, locked.lock, null);
    });
  }
  return [...new Set(parts.rows.flatMap(row => row.parts))].sort((a, b) => a - b);
}

/** What one read of the parts' outlines did. */
export interface PartOutlinesRead {
  /** How many parts hold an outline once it is read. */
  held: number;
  /** The parts whose outline was added, changed or removed. */
  changed: number[];
  /** The parts keeping the outline read before while its relation is broken, by name and id. */
  broken: string[];
}

/**
 * At most how many times one build reads the parts' outlines: each read can
 * free one more ring of nested areas, and a deeper nesting is read on by the
 * next build.
 */
export const PART_READ_PASSES = 4;

/**
 * Read the parts' outlines from the layer in place, current to `layerInstant`,
 * and let the parts follow them; then read them again while a read changes
 * one, up to `PART_READ_PASSES`, since a part that now stands on an outline of
 * its own inside a larger area frees that area for the part around it (the
 * Wieliczka mine's area around the Saltworks Castle, once the castle stands on
 * its object), and let those follow too. With `places`, only the parts of
 * the sites of those places are read and followed (#3293); a layer build
 * reads every one.
 */
export async function readPartOutlines(layerInstant: Date, places?: readonly number[]): Promise<PartOutlinesRead> {
  const changed = new Set<number>();
  let held = 0;
  let broken: string[] = [];
  for (let pass = 0; pass < PART_READ_PASSES; pass++) {
    const written = await writePartOutlines(layerInstant, places);
    ({ held, broken } = written);
    for (const id of written.changed) changed.add(id);
    // The first pass follows every part an object names or left; a later one
    // only the parts it changed, and none once a pass changes nothing.
    if (pass > 0 && written.changed.length === 0) break;
    await followPartOutlines(written.changed, places);
  }
  return { held, changed: [...changed].sort((a, b) => a - b), broken };
}
