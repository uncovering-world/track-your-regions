/**
 * ADR-0188: the ruin or dig OpenStreetMap maps near a place under the place's
 * own name, though without its item. A site whose item no OpenStreetMap object
 * carries is often mapped all the same: *Area archeologica dell'antica
 * Abellinum*, *Candi Muara Takus*, *Necropoli Li Muri*, each a
 * `historic=archaeological_site` with no `wikidata` tag, beside the item's
 * point. An unnamed ruin there, or one named for something else, says nothing
 * about the place: the İsa Bey Mosque and a battlefield have ruins near them.
 *
 * Read off the local layer (`osm_objects`, ADR-0134) and the item's labels in
 * the local Wikidata subset, for the places a run asks about. A ruin counts
 * where its `name` or `name:en` holds, as a whole word, a word of four letters
 * or more of any of the item's labels, accents folded, other than a word every
 * site's name may carry in the subset's languages (`telling_words()`,
 * `db/init/07-place-names.sql`, which the outline a place stands on is told by
 * too, ADR-0352). With no
 * layer in place nothing is read (null): no new place is shown by a name it
 * was not read for, and a place the tier holds keeps its standing (ADR-0175
 * decision 6).
 */

import { pool } from '../../../db/index.js';
import { layerState } from '../../dumps/osm/layerTables.js';

/** A place to look around: its item and its point. */
export interface PlaceAt { qid: string; lat: number; lon: number }

/** The ruin found near a place under its name. */
export interface NamedRuin { ref: string; name: string }

/** The ruins near each place under its name; null where no layer is in place, so nothing was read. */
export type NamedRuins = Map<string, NamedRuin> | null;

/** Each place near which the layer maps a ruin or dig under one of its names, within `radiusM`. */
export async function namedRuinsNear(places: readonly PlaceAt[], radiusM: number): Promise<NamedRuins> {
  if (!(await layerState())) return null;
  if (!places.length) return new Map();
  const result = await pool.query<{ qid: string; ref: string; name: string }>(
    `WITH place AS (
       SELECT p.qid, ST_SetSRID(ST_MakePoint(p.lon, p.lat), 4326) AS at
         FROM unnest($1::text[], $2::float8[], $3::float8[]) AS p(qid, lat, lon)
     ),
     word AS (
       SELECT DISTINCT l.id AS qid, w AS word
         FROM wikidata_labels l, telling_words(l.label, generic_site_words()) w
        WHERE l.id = ANY($1::text[])
     )
     SELECT DISTINCT ON (place.qid) place.qid,
            CASE o.osm_type WHEN 'N' THEN 'node' WHEN 'W' THEN 'way' ELSE 'relation' END || '/' || o.osm_id AS ref,
            coalesce(o.tags->>'name:en', o.tags->>'name') AS name
       FROM place
       JOIN osm_objects o
         -- A box the spatial index answers first, wider in longitude towards the poles.
         ON o.geom && ST_Expand(place.at, $4 / 111320.0 / greatest(cos(radians(ST_Y(place.at))), 0.05), $4 / 111320.0)
        AND ST_DWithin(o.geom::geography, place.at::geography, $4)
        AND o.tags->>'historic' IN ('archaeological_site', 'ruins')
      -- A whole word of the ruin's name: "tell" is no word of "Castello", nor "roma" of "romano".
      WHERE EXISTS (
        SELECT 1 FROM word
         WHERE word.qid = place.qid
           AND (lower(unaccent(coalesce(o.tags->>'name', ''))) ~ ('\\m' || word.word || '\\M')
             OR lower(unaccent(coalesce(o.tags->>'name:en', ''))) ~ ('\\m' || word.word || '\\M')))
      ORDER BY place.qid, ST_Distance(o.geom::geography, place.at::geography), ref`,
    [places.map((p) => p.qid), places.map((p) => p.lat), places.map((p) => p.lon), radiusM],
  );
  return new Map(result.rows.map((row) => [row.qid, { ref: row.ref, name: row.name }]));
}
