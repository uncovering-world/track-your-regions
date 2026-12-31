/**
 * The outline of a place whose own object OpenStreetMap maps away from the
 * point its source gives (ADR-0357): Neamț Monastery's walls, 0.9 km from
 * Wikidata's coordinate. It is read for every kind that reads no outline of its
 * own, from the layer after each swap, and after a run for the places it moved
 * (`placesOutlines.ts`), and held on the kind's record with the object's names,
 * by which `place_stands_at()` puts the place on it (ADR-0352).
 *
 * The object is an area under the record's own Wikidata item that carries the
 * place's name, over `NAMED_AWAY_M` and at most `NAMED_REACH_M` from the
 * record's point. Nothing is read where any object of that item stands nearer,
 * the point being then on the place, or may stand nearer (`unmeasuredSql`).
 * Farther off, an item is as often on another place's object: a Carlton House in
 * Boston carries the London palace's. Nor is anything read for a place that
 * does not stand today, or from an object that carries the name by a translation alone where
 * a namesake stands at the point (`namesakeSql`).
 * `awaySql` is the one statement of which outlines are taken.
 *
 * The layer keeps an area under any of these records' items whole
 * (`PLACE_ITEMS_SQL`), near or far, so what a build keeps never depends on what
 * the last one drew.
 */

import { pool } from '../../../db/index.js';
import { membershipAdmittedInKindSql, MEMBERSHIPS, refusedKeepsGroundSql, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { placeStandsSql, TODAY } from '../../../db/readDays.js';
import { placesScopeSql, writeRecordViews, type ViewsWritten } from '../../../db/recordGeometryWriter.js';
import { BRIDGES_SOURCE_ID } from '../bridges/source.js';
import { ARCHAEOLOGY_SOURCE_ID } from '../passes.js';
import { SQUARES_SOURCE_ID } from '../squares/source.js';
import { administrativeTagsSql } from './partOutlines.js';
import { isAreaSql, objectRefSql } from './siteOutlines.js';

/** How far from the record's point the object lies at least: as near as an outline lets a point stay (`place_stands_at()`). */
export const NAMED_AWAY_M = 250;

/** How far from the record's point the object may lie. */
export const NAMED_REACH_M = 10_000;

/** The sources whose own readers draw their places: none of their records is read here. */
const DRAWN_SOURCES = [WORLD_HERITAGE_SOURCE_ID, ARCHAEOLOGY_SOURCE_ID, BRIDGES_SOURCE_ID, SQUARES_SOURCE_ID].join(', ');

/** The record `m` is of a kind that reads no outline of its own, and known by an item. */
function undrawnSql(m: string): string {
  return `${m}.kind_id IS NOT NULL AND ${m}.source_id NOT IN (${DRAWN_SOURCES}) AND ${m}.external_id ~ '^Q\\d+$'`;
}

/**
 * The place `e` of the record `m` may take an outline here: no curator set where
 * it stands, chose the source whose point it takes or kept the point it holds,
 * and no other source draws it. A choice of a source stands while its record
 * counts, and a point kept is `kept_as_held()`'s, as `shown_reading()` asks both.
 */
function openSql(m: string, e: string): string {
  return `${e}.merged_into_id IS NULL AND NOT 'location' = ANY (${e}.curated_fields)
    AND NOT EXISTS (SELECT 1 FROM experience_view_choices c JOIN counted_views(${e}.id) v ON v.record_id = c.chosen_membership_id
                     WHERE c.experience_id = ${e}.id AND c.field = 'location')
    AND 'location' <> ALL (kept_as_held(${e}.id))
    AND NOT EXISTS (SELECT 1 FROM record_geometries held JOIN ${MEMBERSHIPS} other ON other.id = held.record_id
                     WHERE held.experience_id = ${e}.id
                       AND (other.source_id IN (${DRAWN_SOURCES}) OR other.kind_id IS NULL))`;
}

/** The place `e` of the record `m` takes the outline of its object where that stands away from its point. */
function takesOutlineSql(m: string, e: string): string {
  return `${undrawnSql(m)} AND ${membershipAdmittedInKindSql(m)} AND ${openSql(m, e)} AND ${placeStandsSql(e, TODAY)}`;
}

/** The object `o`, `metres` from its record's point, is taken for the outline of the place: its own object, and away from the point. */
function awaySql(o: string): string {
  const administrative = administrativeTagsSql(`${o}.tags`);
  return `${o}.metres > ${NAMED_AWAY_M} AND ${o}.metres <= ${NAMED_REACH_M} AND ${isAreaSql(o)} AND NOT ${administrative}`;
}

/**
 * The way or relation `o` is held as a bare point, so how near it comes is not
 * known: a group, a route, an open line, an administrative boundary. The point
 * of the group of temples called Pura Lempuyang Luhur is 852 m from Wikidata's
 * coordinate, and one of its temples is 34 m from it.
 */
function unmeasuredSql(o: string): string {
  return `(${o}.osm_type <> 'N' AND ST_Dimension(${o}.geom) = 0)`;
}

/**
 * The object `near` has no shape at all, a relation whose ring is broken for
 * now (#3875), so how near it comes is not known either; and the record does
 * not hold the outline of the object `a` already, which nothing that breaks
 * beside it takes away.
 */
function brokenBesideSql(near: string, a: string): string {
  return `(${near}.geom IS NULL AND NOT EXISTS (
    SELECT 1 FROM record_geometries g
     WHERE g.record_id = ${a}.record_id AND g.role = 'outline' AND ${objectRefSql(a)} = ANY (g.object_refs)))`;
}

/**
 * The names of the place `e`, each without the bracket it may end with, which
 * says where the place is and not what it is called: the Round Tower (Mardakan)
 * is not the Quadrangular castle Mardakan, 0.7 km from it, though that castle
 * carries the tower's item. Compared beside the whole names, never instead: the
 * Old Town Hall (Munich) is not any Old Town Hall.
 */
function bareNamesSql(e: string): string {
  return `(SELECT array_agg(COALESCE(NULLIF(regexp_replace(known.name, '\\s*\\([^()]*\\)\\s*$', ''), ''), known.name))
             FROM unnest(names_of_place(${e})) known(name))`;
}

/**
 * One of the names `object` is the place's of `a`: by its whole names, and by a
 * word that is not only in the bracket, unless a whole name is the same.
 */
function carriesNameSql(a: string, object: string): string {
  return `(names_one_place(${a}.names, ${object})
    AND (names_one_place(${a}.bare_names, ${object})
         OR EXISTS (SELECT name_match_key(p) FROM unnest(${a}.names) p WHERE name_match_key(p) <> ''
                    INTERSECT SELECT name_match_key(o) FROM unnest(${object}) o)))`;
}

/**
 * The object `a` carries the place's name in a translation alone, and an object
 * whose own name it is stands within `NAMED_AWAY_M` of the record's point: the
 * cemetery at Montpelier in Virginia, `name:nl` "Montpelier", 0.5 km from the
 * mansion of that name.
 */
function namesakeSql(a: string): string {
  const ownTags = `(SELECT jsonb_object_agg(tag.key, tag.value) FROM jsonb_each(${a}.tags) tag WHERE tag.key NOT LIKE '%:%')`;
  const ownNames = `COALESCE(osm_object_names(${ownTags}), '{}')`;
  return `(NOT ${carriesNameSql(a, ownNames)}
    AND EXISTS (SELECT 1 FROM osm_objects namesake
                 WHERE namesake.geom && ST_Buffer(${a}.point::geography, ${NAMED_AWAY_M})::geometry
                   AND ST_DWithin(namesake.geom::geography, ${a}.point::geography, ${NAMED_AWAY_M})
                   AND EXISTS (SELECT name_match_key(p) FROM unnest(${a}.names || ${a}.bare_names) p WHERE name_match_key(p) <> ''
                               INTERSECT SELECT name_match_key(o) FROM regexp_split_to_table(namesake.tags->>'name', ';') o)))`;
}

/**
 * The outlines, one a record: of several objects the nearest, and of those as
 * near the one with the lower id. The names are compared last, on the few
 * places with nothing near their point. The objects are looked up item by item
 * (`OFFSET 0` keeps the lookup apart): joined freely, the planner reads the
 * whole layer's index instead, minutes for thirteen thousand items.
 */
function namedOutlinesSql(scope: string): string {
  return `
  WITH records AS MATERIALIZED (
    SELECT m.id AS record_id, m.experience_id, m.external_id AS item,
           COALESCE(m.accepted_location, m.reported_location) AS point
      FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
     WHERE ${takesOutlineSql('m', 'e')} AND ${scope}),
  objects AS MATERIALIZED (
    SELECT records.record_id, records.experience_id, records.point, o.osm_type, o.osm_id, o.geom, o.tags,
           ST_Distance(o.geom::geography, records.point::geography) AS metres
      FROM records CROSS JOIN LATERAL (SELECT * FROM osm_objects WHERE wikidata = records.item OFFSET 0) o
     WHERE records.point IS NOT NULL),
  away AS MATERIALIZED (
    SELECT a.*, names_of_place(a.experience_id) AS names, ${bareNamesSql('a.experience_id')} AS bare_names FROM objects a
     WHERE ${awaySql('a')}
       AND NOT EXISTS (SELECT 1 FROM objects near
                        WHERE near.record_id = a.record_id AND (near.metres <= ${NAMED_AWAY_M} OR ${unmeasuredSql('near')}
                               OR ${brokenBesideSql('near', 'a')})))
  SELECT DISTINCT ON (a.record_id) a.record_id, a.geom, ARRAY[${objectRefSql('a')}] AS object_refs,
         NULL::text AS tag_read, osm_object_names(a.tags) AS object_names
    FROM away a
   WHERE ${carriesNameSql('a', 'osm_object_names(a.tags)')} AND NOT ${namesakeSql('a')}
   ORDER BY a.record_id, a.metres, a.osm_type, a.osm_id`;
}

/**
 * Write the outline of every such place the layer in place draws, current to
 * `layerInstant`, and take away the ones it no longer gives, save one whose
 * relation is broken for now (#3875). Answers the places
 * whose outline changed. With `places`, only the records of those places are
 * read and written.
 */
export function writeNamedOutlines(layerInstant: Date, places?: readonly number[]): Promise<ViewsWritten> {
  return writeRecordViews(pool, {
    role: 'outline',
    viewsSql: namedOutlinesSql(places ? placesScopeSql('m', 1) : 'TRUE'),
    ownedSql: `SELECT r.id FROM ${MEMBERSHIPS} r
                WHERE ${undrawnSql('r')} AND NOT ${refusedKeepsGroundSql('r')} AND ${places ? placesScopeSql('r', 1) : 'TRUE'}`,
    stillDrawnSql: `SELECT r.id FROM ${MEMBERSHIPS} r JOIN experiences e ON e.id = r.experience_id WHERE ${takesOutlineSql('r', 'e')}`,
    params: places ? [[...places]] : [],
    door: 'local',
    readAt: layerInstant,
  });
}

/**
 * The items of the places read here: an area carrying one is kept whole, unless
 * it is an administrative boundary. A rule of the cut, so the layer's digest
 * reads it (`layerRules.ts`).
 */
export const PLACE_ITEMS_SQL = `
  SELECT DISTINCT m.external_id AS item FROM ${MEMBERSHIPS} m
   WHERE ${undrawnSql('m')} AND ${membershipAdmittedInKindSql('m')}
   ORDER BY 1`;

/** The items of the places read here: the areas the layer keeps whole for their outline. */
export async function placeItems(): Promise<string[]> {
  const result = await pool.query<{ item: string }>(PLACE_ITEMS_SQL);
  return result.rows.map(row => row.item);
}
