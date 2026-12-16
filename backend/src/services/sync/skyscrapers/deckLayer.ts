/**
 * What the OpenStreetMap layer maps beside each skyscraper that could be its
 * observation deck (#3075, ADR-0134): every object within `DECK_METRES` of
 * the building's point or of an object carrying its item that is a
 * viewpoint, says `viewpoint=yes`, or carries a name `DECK_NAME` matches.
 * Which of them is a witness is `decks.ts`'s rule; this read is the set it
 * judges, in one statement for the whole batch, the box around each point
 * first as the spatial index answers it.
 *
 * The layer is read only where its build kept the viewpoints
 * (`selectsTourism`), as the venue test reads it only where the build kept
 * the venues (ADR-0191 decision 3): a layer cut without them holds the few
 * another tag kept, and is never read as a map with no deck.
 */

import { pool } from '../../../db/index.js';
import { selectsTourism } from '../../dumps/osm/layerSelection.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { isQid } from '../wikidataUtils.js';

/**
 * How far a deck may stand from the building's point. Measured on the 586
 * places the kind admitted on 2026-12-16: the decks the layer maps beside
 * them stand at most 57 m from the building, and a wider reach catches the
 * next tower's (SHIBUYA SKY stands 82 m from Shibuya Hikarie).
 */
export const DECK_METRES = 60;

/**
 * A name that names a deck, in the languages its decks are mapped in: an
 * observatory or observation deck, a sky deck, a viewing deck or gallery, a
 * lookout, a mirador, an Aussicht, a смотровая, a 展望台, a 觀景台
 * or 观景台, a 전망대. Read case-blind, by Postgres here (its source) and by `decks.ts`.
 */
export const DECK_NAME = /(observ|sky ?deck|viewing (deck|gallery)|lookout|mirador|aussicht|smotrov|смотров|展望|觀景|观景|전망)/iu;

/**
 * A name that names an astronomical observatory, which `observ` also reads and
 * which is no deck: a 天文台. From a word's start, so a Gastronomie is none.
 */
export const ASTRONOMY_NAME = /(\bastronom|天文)/iu;

/** An object mapped beside a skyscraper, with the tags a deck is read from. */
export interface DeckObject {
  /** As an OSM reference is quoted: `node/3060887211`. */
  ref: string;
  metres: number;
  tourism: string | null;
  viewpoint: string | null;
  /** Whether the public may go there: `private` and `no` say it may not. */
  access: string | null;
  /** Its English name, or its own where it has none. */
  name: string | null;
}

/** A skyscraper asked about: its item and its point. */
export interface DeckQuestion {
  qid: string;
  lat: number;
  lon: number;
}

/** What the layer maps beside each skyscraper asked, or why the layer was not read. */
export type DeckLayerRead = { byItem: Map<string, DeckObject[]>; unread?: undefined } | { unread: string };

/** How the layer is read: `layerDeckReader`, or a test's. */
export type ReadDeckLayer = (places: readonly DeckQuestion[]) => Promise<DeckLayerRead>;

const KINDS: Record<string, string> = { N: 'node', W: 'way', R: 'relation' };
/** Metres in a degree of latitude, near enough for a search box. */
const METRES_PER_DEGREE = 111_000;

interface DeckRow {
  qid: string;
  osm_type: string;
  osm_id: string;
  metres: number;
  tourism: string | null;
  viewpoint: string | null;
  access: string | null;
  name: string | null;
}

/** The layer's objects beside each place, nearest reading first; an object near both the building's point and its mapped object is answered once. */
export function layerDeckReader(): ReadDeckLayer {
  return async (places) => {
    const layer = await layerState();
    if (!layer) return { unread: 'No OpenStreetMap layer is in place, so no observation deck is read from the map' };
    if (!selectsTourism(layer.selection)) {
      return { unread: 'The OpenStreetMap layer in place was cut without its viewpoints, so no observation deck is read from the map' };
    }
    const asked = places.filter((place) => isQid(place.qid));
    const byItem = new Map<string, DeckObject[]>(asked.map((place) => [place.qid, []]));
    if (!asked.length) return { byItem };
    const result = await pool.query<DeckRow>(
      `WITH asked AS (
         SELECT a.qid, a.lat, ST_SetSRID(ST_MakePoint(a.lon, a.lat), 4326) AS at
           FROM unnest($1::text[], $2::float8[], $3::float8[]) AS a(qid, lat, lon)
       ), points AS (
         SELECT qid, lat, at FROM asked
         UNION ALL
         SELECT a.qid, a.lat, o.geom FROM asked a JOIN osm_objects o ON o.wikidata = a.qid
       )
       SELECT DISTINCT ON (p.qid, v.osm_type, v.osm_id)
              p.qid, v.osm_type, v.osm_id::text AS osm_id, ST_Distance(v.geom::geography, p.at::geography) AS metres,
              v.tags->>'tourism' AS tourism, v.tags->>'viewpoint' AS viewpoint, v.tags->>'access' AS access,
              coalesce(v.tags->>'name:en', v.tags->>'name') AS name
         FROM points p
         JOIN osm_objects v
           -- The box first, wider in longitude as the meridians close towards the poles.
           ON v.geom && ST_Expand(p.at, $4 / greatest(cos(radians(p.lat)), 0.05), $4)
          AND ST_DWithin(v.geom::geography, p.at::geography, $5)
        WHERE v.tags->>'tourism' = 'viewpoint' OR v.tags->>'viewpoint' = 'yes'
           OR coalesce(v.tags->>'name:en', v.tags->>'name') ~* $6
        ORDER BY p.qid, v.osm_type, v.osm_id, metres`,
      [
        asked.map((place) => place.qid), asked.map((place) => place.lat), asked.map((place) => place.lon),
        DECK_METRES / METRES_PER_DEGREE, DECK_METRES, DECK_NAME.source,
      ],
    );
    for (const row of result.rows) {
      byItem.get(row.qid)!.push({
        ref: `${KINDS[row.osm_type.trim()]}/${row.osm_id}`, metres: Math.round(Number(row.metres)),
        tourism: row.tourism, viewpoint: row.viewpoint, access: row.access, name: row.name,
      });
    }
    return { byItem };
  };
}
