/**
 * Where a place is, in words, read from its placement and never from a stored
 * field (ADR-0232 decision 5): a place's country is not stored, so a reader
 * that names where a place is composes one of these over `experience_regions`,
 * which placement writes. A country is read under a point of view
 * (`place_countries()`, `db/init/13-countries.sql`, #2135).
 */

/**
 * The point of view a reader names when its use case names none, as an SQL
 * expression for its id: the canon's, else GADM's. Until the canon brings
 * points of view, the base-layer view (GADM) is the one reading (ADR-0232
 * decision 5), and the registry holds no canon row.
 */
export const neutralPovSql = `coalesce((SELECT id FROM points_of_view WHERE kind = 'canon'),
                                      (SELECT id FROM points_of_view WHERE key = 'gadm'))`;

/**
 * The names of the base-layer leaf regions a place is placed in, in name order,
 * as a `text[]`; NULL where it is placed in none. What a curator's place line
 * and the search hint show where a place is: the Øresund Bridge "Hovedstaden,
 * Skåne", the Uffizi "Toscana" (ADR-0232 decision 5: a screen shows a country
 * only where a use case needs one). The base-layer view is read whether its
 * match review is open or closed (`base_layer`, `base_layer_done`,
 * `finalizedSourceType`, #2953). `experience` is an SQL expression for the
 * place's id.
 */
export function placeLeafRegionNamesSql(experience: string): string {
  return `(SELECT array_agg(DISTINCT leaf.name::text ORDER BY leaf.name::text)
             FROM experience_regions er
             JOIN regions leaf ON leaf.id = er.region_id AND leaf.is_leaf
             JOIN world_views w ON w.id = leaf.world_view_id AND w.source_type IN ('base_layer', 'base_layer_done')
            WHERE er.experience_id = ${experience})`;
}

/**
 * The base-layer world view a place's countries are read and set in, as an SQL
 * expression for its id: the first such view its own ground is placed in, else
 * the first such view, whose leaves carry the countries (`attributions`,
 * #2135). Its match review open or closed, as above. `experience` is an SQL
 * expression for the place's id.
 */
export function placeBaseViewSql(experience: string): string {
  return `coalesce(
            (SELECT min(leaf.world_view_id)
               FROM experience_shape_regions esr
               JOIN regions leaf ON leaf.id = esr.region_id
               JOIN world_views w ON w.id = leaf.world_view_id AND w.source_type IN ('base_layer', 'base_layer_done')
              WHERE esr.experience_id = ${experience}),
            (SELECT min(w.id) FROM world_views w WHERE w.source_type IN ('base_layer', 'base_layer_done')))`;
}

/**
 * The names of the countries a place is in under a point of view
 * (`place_countries()`, the registry's names, #2135), in name order, as a
 * `text[]`; NULL where it is in none. What a suggestion's question tells a
 * model of where a place is: Haghpat and Sanahin "Armenia", the Struve Geodetic
 * Arc its ten. `experience` is an SQL expression for the place's id, `pov` one
 * for the point of view's, the neutral one by default.
 */
export function placeCountryNamesSql(experience: string, pov: string = neutralPovSql): string {
  return `(SELECT array_agg(DISTINCT c.name ORDER BY c.name)
             FROM place_countries(ARRAY[${experience}], ${pov}) pc
             JOIN countries c ON c.id = pc.country_id)`;
}
