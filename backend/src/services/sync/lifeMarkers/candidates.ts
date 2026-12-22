/**
 * The markers of the OpenStreetMap layer that name a listed person (ADR-0277):
 * a plaque, a stone, a stele or a tablet whose `subject:wikidata` tag is the
 * item of someone in `db/famous-people/people.jsonl`. OpenStreetMap says who
 * the marker is about, so no name is matched here.
 *
 * The object's own `wikidata` tag is not read: it names the marker's item or
 * the person's, by the mapper's habit, and the place is known by its object
 * alone (ADR-0277 decision 6).
 */

import { pool } from '../../../db/index.js';
import type { ListedPerson } from '../../famousPeople/people.js';

/** The `memorial` values that are markers: what was made to commemorate, never a building (ADR-0131). */
export const MARKER_KINDS = ['plaque', 'blue_plaque', 'stone', 'stele', 'tablet'] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];

/** One marker of the layer that names at least one listed person. */
export interface LifeMarker {
  /** The object, as `node/12853567920`: what the source knows the place by. */
  ref: string;
  kind: MarkerKind;
  lon: number;
  lat: number;
  /** What it says, or null for one the map gives no words of. */
  inscription: string | null;
  /** The listed people it names, in the tag's order. */
  people: ListedPerson[];
  wikimediaCommons: string | null;
  image: string | null;
}

/** An object of the layer as the read answers it. */
export interface MarkerRow {
  osm_type: string;
  osm_id: string;
  kind: MarkerKind;
  subjects: string;
  inscription: string | null;
  wikimedia_commons: string | null;
  image: string | null;
  lon: number;
  lat: number;
}

const OBJECTS: Readonly<Record<string, string>> = { N: 'node', W: 'way', R: 'relation' };

/** The listed people a `subject:wikidata` tag names: several are parted by semicolons, and each counts once. */
export function listedSubjects(tag: string, people: ReadonlyMap<string, ListedPerson>): ListedPerson[] {
  const items = new Set(tag.split(';').map(item => item.trim()));
  return [...items].flatMap(item => people.get(item) ?? []);
}

/** The layer's rows as markers, those that name nobody listed left out. */
export function markersOf(rows: readonly MarkerRow[], people: ReadonlyMap<string, ListedPerson>): LifeMarker[] {
  return rows.flatMap((row) => {
    const named = listedSubjects(row.subjects, people);
    if (named.length === 0) return [];
    return [{
      ref: `${OBJECTS[row.osm_type.trim()]}/${row.osm_id}`,
      kind: row.kind, lon: row.lon, lat: row.lat,
      inscription: row.inscription?.trim() || null,
      people: named, wikimediaCommons: row.wikimedia_commons, image: row.image,
    }];
  });
}

/** Every marker of the layer in place that names a listed person. */
export async function readLifeMarkers(people: ReadonlyMap<string, ListedPerson>): Promise<LifeMarker[]> {
  const { rows } = await pool.query<MarkerRow>(
    `SELECT o.osm_type, o.osm_id::text AS osm_id, o.tags->>'memorial' AS kind, o.tags->>'subject:wikidata' AS subjects,
            -- The words on the marker, or their English where the map keeps them by language alone.
            COALESCE(NULLIF(btrim(o.tags->>'inscription'), ''), o.tags->>'inscription:en') AS inscription,
            o.tags->>'wikimedia_commons' AS wikimedia_commons, o.tags->>'image' AS image,
            ST_X(stands.point) AS lon, ST_Y(stands.point) AS lat
       FROM osm_objects o
      -- A marker mapped as an area stands at a point of it, never at a corner.
      CROSS JOIN LATERAL (SELECT ST_PointOnSurface(o.geom) AS point) stands
      WHERE o.tags->>'historic' = 'memorial' AND o.tags->>'memorial' = ANY($1::text[]) AND o.tags ? 'subject:wikidata'
      ORDER BY o.osm_type, o.osm_id`,
    [[...MARKER_KINDS]],
  );
  return markersOf(rows, people);
}
