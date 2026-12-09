/**
 * Where a place is, in words, read from its placement and never from a stored
 * field (ADR-0232 decision 5): a place's country is not stored, so a reader
 * that names where a place is composes one of these over `experience_regions`,
 * which placement writes. Until the canon brings points of view, the base-layer
 * world view (GADM) is the one reading, as `place_countries()`
 * (`db/init/09-placement.sql`) reads it.
 */

/**
 * The names of the base-layer leaf regions a place is placed in, in name order,
 * as a `text[]`; NULL where it is placed in none. What a curator's place line
 * and the search hint show where a place is: the Øresund Bridge "Hovedstaden,
 * Skåne", the Uffizi "Toscana" (ADR-0232 decision 5: a screen shows a country
 * only where a use case needs one). `experience` is an SQL expression for the
 * place's id.
 */
export function placeLeafRegionNamesSql(experience: string): string {
  return `(SELECT array_agg(DISTINCT leaf.name::text ORDER BY leaf.name::text)
             FROM experience_regions er
             JOIN regions leaf ON leaf.id = er.region_id AND leaf.is_leaf
             JOIN world_views w ON w.id = leaf.world_view_id AND w.source_type = 'base_layer'
            WHERE er.experience_id = ${experience})`;
}

/**
 * The names of the countries a place is placed in (`place_countries()`, each
 * read by its GADM code and named after its country's division, #2135), in
 * name order, as a `text[]`; NULL where it is placed in none. What a suggestion's
 * question tells a model of where a place is: Haghpat and Sanahin "Armenia", the
 * Struve Geodetic Arc its ten. `experience` is an SQL expression for the place's id.
 */
export function placeCountryNamesSql(experience: string): string {
  return `(SELECT array_agg(c.name ORDER BY c.name) FROM place_countries(ARRAY[${experience}]) c)`;
}
