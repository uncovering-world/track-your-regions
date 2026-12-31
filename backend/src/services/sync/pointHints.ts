/**
 * Where a component the World Heritage list placed only roughly may really
 * stand (#1853): the hints the curator's card draws beside the place, worked
 * out by the *Find component items* pass for the component's record (a part's
 * in its site, or a site's of its own line) and kept in
 * `experience_point_hints`, since the card reads no workbench table (ADR-0124).
 *
 * Four sources, three of them read locally; the one live answer, a curator's
 * question from the card, is read as it was kept:
 * - `item`, the coordinate of the component's own Wikidata item, the record's,
 *   from the subset's claims;
 * - `osm-ref`, an OpenStreetMap object of the layer (ADR-0134) that carries
 *   the record's World Heritage reference (`ref:whc`), at any distance:
 *   Saint Gayane church carries `1011-002`, 341 m from the point Echmiatsin's
 *   components share, and the Longmen Grottoes' object stands 10 km from the
 *   list's point;
 * - `osm-name`, up to `OSM_NAME_HINTS` objects within `OSM_NAME_RADIUS_M` of
 *   the place named like it, the place it is named after never among them
 *   (`namedAfterSql`), and the namesakes a curator asked the full
 *   OpenStreetMap for from the card (`pointNamesakes.ts`, #2243), which the
 *   layer does not keep;
 * - `party`, the row of the State Party's own table of the site's components
 *   matched to the component (`componentTables/`, #3110), read by the pass
 *   that calls this one.
 *
 * A hint within `COPIED_COORDINATE_M` of the place's coordinate is that
 * coordinate copied, not a measurement, and is left out. So is one at the
 * coordinate the list gave before the run read it from an old meridian
 * (ADR-0360): the items of Aldeaquemada's shelters repeat the sea. The finder's own
 * candidates are hints too, and the card reads their coordinates from the
 * proposals, which are serving.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS, componentRecordSql, recordAnswererSql } from '../../db/membership.js';
import { recordRoughSql } from '../../db/placePins.js';
import { componentRecordAskedSql } from '../../db/readerPredicates.js';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import { COPIED_COORDINATE_M } from './componentItemMatching.js';
import { VENUE_AMENITIES } from '../dumps/osm/layerSelection.js';
import type { TableHints } from './componentTables/matchRows.js';

/** How far an OpenStreetMap object named like the component may stand to be offered: a whole minute's cell. */
export const OSM_NAME_RADIUS_M = 2000;
/** How alike an object's name must be to the component's, by trigram similarity. */
export const OSM_NAME_SIMILARITY = 0.4;
/** How many objects named like the component a record is offered. */
export const OSM_NAME_HINTS = 3;

/**
 * An object named like the component that is the place it is named after,
 * not where it stands: a settlement or an area's boundary (the Dacian forts
 * were offered their villages, #1903), and a stream or a hill (the rock
 * shelter Barranc del Puig – Abric I was offered its ravine's stream, which
 * runs for kilometres, #2243). And a café, a restaurant or a bar, which the
 * layer keeps by the million (ADR-0191) and which is named after the sight
 * beside it, never where the sight stands: a Caffè Duomo is not the cathedral.
 * `tags` is the object's tags as `jsonb`.
 */
export function namedAfterSql(tags: string): string {
  const venues = VENUE_AMENITIES.map((value) => `'${value}'`).join(', ');
  return `(${tags} ? 'place' OR ${tags} ? 'boundary' OR ${tags} ? 'waterway'
    OR COALESCE(${tags}->>'natural' IN ('peak', 'hill', 'ridge', 'valley', 'saddle', 'mountain_range'), FALSE)
    OR COALESCE(${tags}->>'amenity' IN (${venues}), FALSE))`;
}

/** Metres in a degree of latitude, near enough for a search box. */
const METRES_PER_DEGREE = 111000;

/**
 * A component record `rec` whose place `place` the list placed only roughly
 * and nobody has placed since (`recordRoughSql`, which a curator's claim on
 * the place's coordinate answers), of a component a curator is asked about
 * (`componentRecordAskedSql`). The review queue asks about these records, and
 * the pass works out their hints.
 */
export function roughRecordOpenSql(rec: string, place: string): string {
  return `${componentRecordSql(rec)} AND ${componentRecordAskedSql(rec, place)} AND ${recordRoughSql(rec, place)} IS NOT NULL`;
}

/**
 * Every hint for the record `rec` of the place `pl`, before its distance is
 * worked out: its item's coordinate, the layer's object carrying its
 * reference, the layer's namesakes of the place near it, the namesakes a
 * curator asked the full OpenStreetMap for, while the place keeps the name
 * and coordinate it was asked with, and the rows of the State Parties' tables
 * matched to it, bound as `jsonb` at `tables`.
 */
const hintsSql = (tables: string) => `
  SELECT 'item' AS source, rec.wikidata_items[1] AS ref, NULL::text AS label,
         ST_SetSRID(ST_MakePoint((c.value->>'longitude')::float8, (c.value->>'latitude')::float8), 4326) AS at,
         NULL::jsonb AS tags
    FROM (SELECT c.value FROM wikidata_claims c
           WHERE c.subject = rec.wikidata_items[1] AND c.property = 'P625' AND c.rank >= 0 AND c.value ? 'latitude'
           ORDER BY c.rank DESC LIMIT 1) c
  UNION ALL
  SELECT 'osm-ref', o.osm_type || o.osm_id, COALESCE(o.tags->>'name:en', o.tags->>'name'), ST_PointOnSurface(o.geom), o.tags
    FROM osm_objects o
   WHERE o.tags ? 'ref:whc' AND o.tags->>'ref:whc' = rec.external_id
  UNION ALL
  SELECT * FROM (
    SELECT 'osm-name', o.osm_type || o.osm_id, COALESCE(o.tags->>'name:en', o.tags->>'name'), ST_PointOnSurface(o.geom), o.tags
      FROM osm_objects o
     WHERE NOT names_nothing(pl.name)
       -- A box the spatial index answers first, the radius in degrees, wider in
       -- longitude as the meridians close towards the poles.
       AND o.geom && ST_Expand(pl.location,
             ${OSM_NAME_RADIUS_M / METRES_PER_DEGREE} / greatest(cos(radians(ST_Y(pl.location))), 0.05),
             ${OSM_NAME_RADIUS_M / METRES_PER_DEGREE})
       AND ST_DWithin(o.geom::geography, pl.location::geography, ${OSM_NAME_RADIUS_M})
       -- A copy of the place's coordinate takes no namesake's place before it is left out.
       AND NOT ST_DWithin(o.geom::geography, pl.location::geography, ${COPIED_COORDINATE_M})
       AND o.tags->>'ref:whc' IS DISTINCT FROM rec.external_id
       AND NOT ${namedAfterSql('o.tags')}
       -- A street's line (ADR-0194) runs for its length, and no point on it is
       -- where a component named like the street stands.
       AND o.street_item IS NULL
       AND (similarity(lower(o.tags->>'name'), lower(pl.name)) >= ${OSM_NAME_SIMILARITY}
            OR similarity(lower(o.tags->>'name:en'), lower(pl.name)) >= ${OSM_NAME_SIMILARITY})
     ORDER BY ST_Distance(o.geom::geography, pl.location::geography)
     LIMIT ${OSM_NAME_HINTS}) named
  UNION ALL
  -- What the full OpenStreetMap answered when a curator asked from the card
  -- (pointNamesakes.ts, #2243): standing only while the place keeps the name
  -- and the coordinate it was asked with.
  SELECT 'osm-name', o->>'ref', o->>'label',
         ST_SetSRID(ST_MakePoint((o->>'longitude')::float8, (o->>'latitude')::float8), 4326), o->'tags'
    FROM experience_point_name_asks a, jsonb_array_elements(a.objects) o
   WHERE a.record_id = rec.id AND ${namesAskedSql('a', 'pl')}
  UNION ALL
  SELECT 'party', t.ref, t.label, ST_SetSRID(ST_MakePoint(t.longitude, t.latitude), 4326), NULL::jsonb
    FROM jsonb_to_recordset(${tables}) AS t("recordId" integer, ref text, label text, latitude float8, longitude float8)
   WHERE t."recordId" = rec.id`;

/**
 * The namesakes question `a` still stands for the place `pl` of its record: the
 * place keeps the name and the coordinate it was asked with. What the card
 * offers the question by, the hints read and a repeated question reuses.
 */
export function namesAskedSql(a: string, pl: string): string {
  return `${a}.asked_name = ${pl}.name AND ST_Equals(${a}.asked_location, ${pl}.location)`;
}

/** What a pass worked out: the records it read, and the hints it kept for them. */
export interface PointHintsReport {
  points: number;
  hints: number;
}

/** No State Party's table read: a pass of one site that lists none. */
export const NO_TABLES: TableHints = { hints: [], reports: [], unread: [] };

/**
 * Work out the hints of every open rough record, or of the records one site
 * answers for (`recordAnswererSql`), and keep them in place of the ones an
 * earlier pass kept for the same records, with the rows of the tables the pass
 * read (`tables`). A part of a site whose table could not be read keeps the
 * rows the last pass kept. A whole pass also drops the hints of records no
 * longer asked about.
 */
export async function findPointHints(siteId?: number, tables: TableHints = NO_TABLES): Promise<PointHintsReport> {
  const ofSite = siteId === undefined ? 'TRUE' : `${recordAnswererSql('rec')} = $1`;
  const params = siteId === undefined ? [] : [siteId];
  if (siteId === undefined) {
    await pool.query(
      `DELETE FROM experience_point_hints h
        WHERE NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} rec JOIN experiences pl ON pl.id = rec.experience_id
                           WHERE rec.id = h.record_id AND ${roughRecordOpenSql('rec', 'pl')})`,
    );
  }
  const records = await pool.query<{ id: number }>(
    `SELECT rec.id FROM ${MEMBERSHIPS} rec JOIN experiences pl ON pl.id = rec.experience_id
      WHERE ${roughRecordOpenSql('rec', 'pl')} AND ${ofSite}`,
    params,
  );
  const ids = records.rows.map(row => row.id);
  if (ids.length === 0) return { points: 0, hints: 0 };
  const kept = await pool.query(
    `WITH gone AS (
       DELETE FROM experience_point_hints h
        WHERE h.record_id = ANY($1::int[])
          AND NOT (h.source = 'party'
                   AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} r WHERE r.id = h.record_id AND r.whole_id = ANY($3::int[])))
     ), found AS (
       -- One row per hint: an object the layer offers and the full
       -- OpenStreetMap answered too (pointNamesakes.ts) is one namesake.
       SELECT DISTINCT ON (rec.id, hint.source, hint.ref)
              rec.id AS record_id, hint.source, hint.ref, hint.label, hint.at, hint.tags,
              ST_Distance(hint.at::geography, pl.location::geography) AS metres,
              rec.published_longitude IS NOT NULL
                AND ST_DWithin(hint.at::geography,
                               ST_SetSRID(ST_MakePoint(rec.published_longitude, ST_Y(rec.reported_location)), 4326)::geography,
                               ${LOCATION_UNCHANGED_METERS}) AS as_published
         FROM ${MEMBERSHIPS} rec
         JOIN experiences pl ON pl.id = rec.experience_id
        CROSS JOIN LATERAL (${hintsSql('$2::jsonb')}) hint
        WHERE rec.id = ANY($1::int[]) AND hint.at IS NOT NULL AND hint.ref IS NOT NULL
     )
     INSERT INTO experience_point_hints (record_id, source, ref, label, location, metres, tags)
     SELECT record_id, source, ref, label, at, round(metres)::int, tags FROM found
      WHERE metres >= ${COPIED_COORDINATE_M} AND NOT COALESCE(as_published, false)`,
    [ids, JSON.stringify(tables.hints), tables.unread],
  );
  return { points: ids.length, hints: kept.rowCount ?? 0 };
}
