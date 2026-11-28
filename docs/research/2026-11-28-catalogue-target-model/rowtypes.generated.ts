/**
 * GENERATED from the loaded schema's catalogue (pg_proc) by gen-rowtypes.sql (#2634, ADR-0064). Do not edit: the
 * smoke's runner writes it after loading model.sql, and the smoke fails when this file and the loaded schema differ.
 *
 * One shape per function the application may execute: its arguments (Args: a SQL function takes a NULL unless it is
 * strict; one with a default may be left out) and its result (Row for a TABLE, OUT or SETOF row, Result for a
 * scalar), typed as schema.generated.ts types a column: int8 and numeric arrive as strings, timestamps as Date, a
 * geometry as hex EWKB, JSON as unknown. A result carries no NOT NULL, so every column is nullable, as a view's.
 */

/** above_cut_floor(km2 float8, at geometry) RETURNS bool */
export interface AboveCutFloorArgs {
  km2: number | null;
  at: string | null;
}
export type AboveCutFloorResult = boolean | null;

/** added_land(rel int2, p_ids text[], p_geoms geometry[], p_source text, p_licence text) RETURNS int4 */
export interface AddedLandArgs {
  rel: number | null;
  p_ids: string[] | null;
  p_geoms: string[] | null;
  p_source: string | null;
  p_licence: string | null;
}
export type AddedLandResult = number | null;

/** answer_misfit(p_visit int4, p_question text, p_where int4, g geometry, m int4, p_key int4) RETURNS bool */
export interface AnswerMisfitArgs {
  p_visit: number | null;
  p_question: string | null;
  p_where: number | null;
  g: string | null;
  m: number | null;
  p_key: number | null;
}
export type AnswerMisfitResult = boolean | null;

/** answer_ticks(p_user int4, p_ticks int4[], p_back bool) RETURNS int4[] */
export interface AnswerTicksArgs {
  p_user: number | null;
  p_ticks: number[] | null;
  p_back: boolean | null;
}
export type AnswerTicksResult = number[] | null;

/** attributions_on(rel int2, p_pov int2, day int4) RETURNS TABLE (region_id int4, country_id int2, no_country_basis text) */
export interface AttributionsOnArgs {
  rel: number | null;
  p_pov?: number | null;
  day?: number | null;
}
export interface AttributionsOnRow {
  region_id: number | null;
  country_id: number | null;
  no_country_basis: string | null;
}

/** basis_parents(p_basis int4, p_regions int4[]) RETURNS int4[] */
export interface BasisParentsArgs {
  p_basis: number | null;
  p_regions: number[] | null;
}
export type BasisParentsResult = number[] | null;

/** bbox_min_zoom(ext float8[]) RETURNS int2 */
export interface BboxMinZoomArgs {
  ext: number[] | null;
}
export type BboxMinZoomResult = number | null;

/** brick_allowance() RETURNS float8 */
export type BrickAllowanceArgs = Record<string, never>;
export type BrickAllowanceResult = number | null;

/** brick_pieces_of(g geometry) RETURNS SETOF geometry */
export interface BrickPiecesOfArgs {
  g: string | null;
}
export type BrickPiecesOfRow = string | null;

/** brick_successors(region int4, a int2, b int2) RETURNS TABLE (region_id int4) */
export interface BrickSuccessorsArgs {
  region: number | null;
  a: number | null;
  b: number | null;
}
export interface BrickSuccessorsRow {
  region_id: number | null;
}

/** build_canon_shapes(rel int2) RETURNS int4 */
export interface BuildCanonShapesArgs {
  rel: number | null;
}
export type BuildCanonShapesResult = number | null;

/** canon_carry(region int4, from_rel int2, to_rel int2) RETURNS TABLE (region_id int4, carried bool, replaced bool) */
export interface CanonCarryArgs {
  region: number | null;
  from_rel: number | null;
  to_rel: number | null;
}
export interface CanonCarryRow {
  region_id: number | null;
  carried: boolean | null;
  replaced: boolean | null;
}

/** canon_hidden(rel int2) RETURNS TABLE (place_id int4, region_id int4) */
export interface CanonHiddenArgs {
  rel: number | null;
}
export interface CanonHiddenRow {
  place_id: number | null;
  region_id: number | null;
}

/** canon_listing_kinds(regions int4[], rel int2, on_days int4range) RETURNS TABLE (region_id int4, place_id int4, how text, kind_id int4) */
export interface CanonListingKindsArgs {
  regions: number[] | null;
  rel?: number | null;
  on_days?: string | null;
}
export interface CanonListingKindsRow {
  region_id: number | null;
  place_id: number | null;
  how: string | null;
  kind_id: number | null;
}

/** canon_region_counts(parent int4, rel int2, on_days int4range) RETURNS TABLE (region_id int4, kind_id int4, places int4) */
export interface CanonRegionCountsArgs {
  parent?: number | null;
  rel?: number | null;
  on_days?: string | null;
}
export interface CanonRegionCountsRow {
  region_id: number | null;
  kind_id: number | null;
  places: number | null;
}

/** canon_region_name(region int4) RETURNS text */
export interface CanonRegionNameArgs {
  region: number | null;
}
export type CanonRegionNameResult = string | null;

/** canon_region_order(p_regions int4[]) RETURNS int4[] */
export interface CanonRegionOrderArgs {
  p_regions: number[] | null;
}
export type CanonRegionOrderResult = number[] | null;

/** canon_step(cur int4[], a int2, b int2) RETURNS TABLE (nxt int4[], ok bool, gone bool) */
export interface CanonStepArgs {
  cur: number[] | null;
  a: number | null;
  b: number | null;
}
export interface CanonStepRow {
  nxt: number[] | null;
  ok: boolean | null;
  gone: boolean | null;
}

/** canon_under(rel int2, region int4) RETURNS TABLE (region_id int4) */
export interface CanonUnderArgs {
  rel: number | null;
  region: number | null;
}
export interface CanonUnderRow {
  region_id: number | null;
}

/** canon_under_key(rel int2, key text) RETURNS TABLE (region_id int4) */
export interface CanonUnderKeyArgs {
  rel: number | null;
  key: string | null;
}
export interface CanonUnderKeyRow {
  region_id: number | null;
}

/** canon_walk(from_rel int2, to_rel int2) RETURNS TABLE (release_id int2) */
export interface CanonWalkArgs {
  from_rel: number | null;
  to_rel: number | null;
}
export interface CanonWalkRow {
  release_id: number | null;
}

/** catalogue_items() RETURNS SETOF text */
export type CatalogueItemsArgs = Record<string, never>;
export type CatalogueItemsRow = string | null;

/** children_focus_arc(p_region_id int4) RETURNS (OUT west float8, OUT south float8, OUT east float8, OUT north float8, OUT center_lng float8, OUT center_lat float8, OUT covers_globe bool) */
export interface ChildrenFocusArcArgs {
  p_region_id: number | null;
}
export interface ChildrenFocusArcRow {
  west: number | null;
  south: number | null;
  east: number | null;
  north: number | null;
  center_lng: number | null;
  center_lat: number | null;
  covers_globe: boolean | null;
}

/** civil_day(y int4, m int4, d int4) RETURNS int4 */
export interface CivilDayArgs {
  y: number | null;
  m: number | null;
  d: number | null;
}
export type CivilDayResult = number | null;

/** claim_hatches(p_pov int2, box geometry) RETURNS TABLE (place_id int4, outline geometry) */
export interface ClaimHatchesArgs {
  p_pov: number | null;
  box?: string | null;
}
export interface ClaimHatchesRow {
  place_id: number | null;
  outline: string | null;
}

/** claim_line(p_place int4, p_region int4, rel int2) RETURNS TABLE (role text, country_id int2) */
export interface ClaimLineArgs {
  p_place: number | null;
  p_region?: number | null;
  rel?: number | null;
}
export interface ClaimLineRow {
  role: string | null;
  country_id: number | null;
}

/** claim_scope_fits(sc text, kind int2, place int4, work int4) RETURNS bool */
export interface ClaimScopeFitsArgs {
  sc: string | null;
  kind: number | null;
  place: number | null;
  work: number | null;
}
export type ClaimScopeFitsResult = boolean | null;

/** class_sightings(p_user int4, p_ticks int4[]) RETURNS TABLE (class_id int4, visit_id int4, where_place_id int4, where_region_key_id int4, where_point geometry, where_radius_m int4, captive bool, where_answer_id int4, where_visit_id int4) */
export interface ClassSightingsArgs {
  p_user: number | null;
  p_ticks?: number[] | null;
}
export interface ClassSightingsRow {
  class_id: number | null;
  visit_id: number | null;
  where_place_id: number | null;
  where_region_key_id: number | null;
  where_point: string | null;
  where_radius_m: number | null;
  captive: boolean | null;
  where_answer_id: number | null;
  where_visit_id: number | null;
}

/** clean_seams(p_vertex_budget int8, p_reach float8) RETURNS void */
export interface CleanSeamsArgs {
  p_vertex_budget: string | null;
  p_reach: number | null;
}
export type CleanSeamsResult = void;

/** clean_units(p_provider int2, p_vertex_budget int8, p_snap float8, p_reach float8) RETURNS int4 */
export interface CleanUnitsArgs {
  p_provider: number | null;
  p_vertex_budget?: string | null;
  p_snap?: number | null;
  p_reach?: number | null;
}
export type CleanUnitsResult = number | null;

/** compose_depth(p_at int4[], t_node int4[], t_parent int4[], t_o int4[], t_leads int4[], c_node int4[], c_ord int4[], c_place int4[], c_work int4[], c_from int4[], c_days int4multirange[]) RETURNS TABLE (node_id int4, ord int4, place_id int4, work_id int4, from_node_id int4, unit_id int4, days int4multirange) */
export interface ComposeDepthArgs {
  p_at: number[] | null;
  t_node: number[] | null;
  t_parent: number[] | null;
  t_o: number[] | null;
  t_leads: number[] | null;
  c_node: number[] | null;
  c_ord: number[] | null;
  c_place: number[] | null;
  c_work: number[] | null;
  c_from: number[] | null;
  c_days: string[] | null;
}
export interface ComposeDepthRow {
  node_id: number | null;
  ord: number | null;
  place_id: number | null;
  work_id: number | null;
  from_node_id: number | null;
  unit_id: number | null;
  days: string | null;
}

/** compute_region_outlines(world_view int4, regions int4[]) RETURNS int4 */
export interface ComputeRegionOutlinesArgs {
  world_view: number | null;
  regions: number[] | null;
}
export type ComputeRegionOutlinesResult = number | null;

/** countries_in(p_user int4, p_days int4range, p_pov int2) RETURNS TABLE (country_id int2) */
export interface CountriesInArgs {
  p_user: number | null;
  p_days: string | null;
  p_pov?: number | null;
}
export interface CountriesInRow {
  country_id: number | null;
}

/** country_changed(p_place int4, region_then int4, rel_then int2, day int4, rel int2, p_pov int2, p_day int4) RETURNS bool */
export interface CountryChangedArgs {
  p_place: number | null;
  region_then: number | null;
  rel_then: number | null;
  day: number | null;
  rel: number | null;
  p_pov: number | null;
  p_day: number | null;
}
export type CountryChangedResult = boolean | null;

/** country_leaves(p_country int2, rel int2, p_pov int2, day int4) RETURNS TABLE (region_id int4) */
export interface CountryLeavesArgs {
  p_country: number | null;
  rel: number | null;
  p_pov: number | null;
  day?: number | null;
}
export interface CountryLeavesRow {
  region_id: number | null;
}

/** country_lines(country_key text, p_rel int2, p_pov int2, p_counted int4[]) RETURNS TABLE (access text, k int4, n int4) */
export interface CountryLinesArgs {
  country_key: string | null;
  p_rel: number | null;
  p_pov: number | null;
  p_counted: number[] | null;
}
export interface CountryLinesRow {
  access: string | null;
  k: number | null;
  n: number | null;
}

/** country_of(p_key text, p_item text) RETURNS int2 */
export interface CountryOfArgs {
  p_key: string | null;
  p_item: string | null;
}
export type CountryOfResult = number | null;

/** country_places(country_key text, rel int2, p_pov int2, box geometry, on_days int4range) RETURNS TABLE (place_id int4, region_id int4, cause text, location geometry, kinds int4[]) */
export interface CountryPlacesArgs {
  country_key: string | null;
  rel?: number | null;
  p_pov?: number | null;
  box?: string | null;
  on_days?: string | null;
}
export interface CountryPlacesRow {
  place_id: number | null;
  region_id: number | null;
  cause: string | null;
  location: string | null;
  kinds: number[] | null;
}

/** country_progress(p_user int4, country_key text, p_pov int2) RETURNS TABLE (access text, k int4, n int4) */
export interface CountryProgressArgs {
  p_user: number | null;
  country_key: string | null;
  p_pov?: number | null;
}
export interface CountryProgressRow {
  access: string | null;
  k: number | null;
  n: number | null;
}

/** criteria_set(codes text[]) RETURNS text[] */
export interface CriteriaSetArgs {
  codes: string[] | null;
}
export type CriteriaSetResult = string[] | null;

/** current_release(days int4range) RETURNS int2 */
export interface CurrentReleaseArgs {
  days?: string | null;
}
export type CurrentReleaseResult = number | null;

/** cut_floor() RETURNS float8 */
export type CutFloorArgs = Record<string, never>;
export type CutFloorResult = number | null;

/** cut_parts(p_parent int8, p_by int4, p_unit int4) RETURNS TABLE (side text, part int2, geom geometry) */
export interface CutPartsArgs {
  p_parent: string | null;
  p_by: number | null;
  p_unit: number | null;
}
export interface CutPartsRow {
  side: string | null;
  part: number | null;
  geom: string | null;
}

/** day_label(day int4) RETURNS text */
export interface DayLabelArgs {
  day: number | null;
}
export type DayLabelResult = string | null;

/** default_shape(has_parts bool, parts_span_m float8, types text[], line geometry, outline geometry, located bool, no_ground bool) RETURNS text */
export interface DefaultShapeArgs {
  has_parts: boolean | null;
  parts_span_m: number | null;
  types: string[] | null;
  line: string | null;
  outline: string | null;
  located: boolean | null;
  no_ground: boolean | null;
}
export type DefaultShapeResult = string | null;

/** derive_release(rel int2) RETURNS int4 */
export interface DeriveReleaseArgs {
  rel: number | null;
}
export type DeriveReleaseResult = number | null;

/** derive_view_due() RETURNS int4 */
export type DeriveViewDueArgs = Record<string, never>;
export type DeriveViewDueResult = number | null;

/** derived_correspondence(a int2, b int2) RETURNS TABLE (from_region_id int4, to_region_id int4, from_ext text, to_ext text, relation text) */
export interface DerivedCorrespondenceArgs {
  a: number | null;
  b: number | null;
}
export interface DerivedCorrespondenceRow {
  from_region_id: number | null;
  to_region_id: number | null;
  from_ext: string | null;
  to_ext: string | null;
  relation: string | null;
}

/** draw_divisions(provider int2) RETURNS int4 */
export interface DrawDivisionsArgs {
  provider: number | null;
}
export type DrawDivisionsResult = number | null;

/** draw_region_sets(world_view int4) RETURNS int4 */
export interface DrawRegionSetsArgs {
  world_view?: number | null;
}
export type DrawRegionSetsResult = number | null;

/** drop_small_parts(geom geometry, min_part_area float8) RETURNS geometry */
export interface DropSmallPartsArgs {
  geom: string | null;
  min_part_area: number | null;
}
export type DropSmallPartsResult = string | null;

/** edge_rung(z int4) RETURNS text */
export interface EdgeRungArgs {
  z: number | null;
}
export type EdgeRungResult = string | null;

/** edtf_day(t text, first bool) RETURNS int4 */
export interface EdtfDayArgs {
  t: string | null;
  first: boolean | null;
}
export type EdtfDayResult = number | null;

/** edtf_days(from_t text, until_t text, known_by int4) RETURNS int4range */
export interface EdtfDaysArgs {
  from_t: string | null;
  until_t: string | null;
  known_by?: number | null;
}
export type EdtfDaysResult = string | null;

/** edtf_ok(t text) RETURNS bool */
export interface EdtfOkArgs {
  t: string | null;
}
export type EdtfOkResult = boolean | null;

/** edtf_year(t text, first bool) RETURNS int8 */
export interface EdtfYearArgs {
  t: string | null;
  first: boolean | null;
}
export type EdtfYearResult = string | null;

/** edtf_years(from_t text, until_t text) RETURNS int8range */
export interface EdtfYearsArgs {
  from_t: string | null;
  until_t: string | null;
}
export type EdtfYearsResult = string | null;

/** feed_read_kinds(p_map int2, p_feed text, p_place int4, p_work int4, p_days int4range) RETURNS TABLE (kind_id int4) */
export interface FeedReadKindsArgs {
  p_map: number | null;
  p_feed: string | null;
  p_place: number | null;
  p_work: number | null;
  p_days?: string | null;
}
export interface FeedReadKindsRow {
  kind_id: number | null;
}

/** fold_fault(tbl text, id int4, old_into int4, new_into int4) RETURNS text */
export interface FoldFaultArgs {
  tbl: string | null;
  id: number | null;
  old_into: number | null;
  new_into: number | null;
}
export type FoldFaultResult = string | null;

/** fold_visit(p_kept int4, p_gone int4) RETURNS void */
export interface FoldVisitArgs {
  p_kept: number | null;
  p_gone: number | null;
}
export type FoldVisitResult = void;

/** fold_warranted(is_place bool, id int4, old_into int4, new_into int4) RETURNS bool */
export interface FoldWarrantedArgs {
  is_place: boolean | null;
  id: number | null;
  old_into: number | null;
  new_into: number | null;
}
export type FoldWarrantedResult = boolean | null;

/** geo_area_km2(g geometry) RETURNS float8 */
export interface GeoAreaKm2Args {
  g: string | null;
}
export type GeoAreaKm2Result = number | null;

/** geometry_focus(g geometry) RETURNS (OUT west float8, OUT south float8, OUT east float8, OUT north float8, OUT center_lng float8, OUT center_lat float8, OUT near_global bool) */
export interface GeometryFocusArgs {
  g: string | null;
}
export interface GeometryFocusRow {
  west: number | null;
  south: number | null;
  east: number | null;
  north: number | null;
  center_lng: number | null;
  center_lat: number | null;
  near_global: boolean | null;
}

/** ground_matters(g geometry, reach float8, km2 float8) RETURNS bool */
export interface GroundMattersArgs {
  g: string | null;
  reach: number | null;
  km2: number | null;
}
export type GroundMattersResult = boolean | null;

/** ground_over_time(p_user int4, p_basis int4, p_pov int2, p_ticks int4[], p_read int4[]) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, view_region_id int4, own_point bool, trip_days int4range, valid_days int4range) */
export interface GroundOverTimeArgs {
  p_user: number | null;
  p_basis: number | null;
  p_pov: number | null;
  p_ticks: number[] | null;
  p_read: number[] | null;
}
export interface GroundOverTimeRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  view_region_id: number | null;
  own_point: boolean | null;
  trip_days: string | null;
  valid_days: string | null;
}

/** ground_parts(bs int8[], rs int4[]) RETURNS TABLE (brick_id int8, part int4) */
export interface GroundPartsArgs {
  bs: string[] | null;
  rs: number[] | null;
}
export interface GroundPartsRow {
  brick_id: string | null;
  part: number | null;
}

/** ground_share_min() RETURNS float8 */
export type GroundShareMinArgs = Record<string, never>;
export type GroundShareMinResult = number | null;

/** ground_union(parts geometry[]) RETURNS geometry */
export interface GroundUnionArgs {
  parts: string[] | null;
}
export type GroundUnionResult = string | null;

/** grounds_within(p_places int4[], p_keys int4[], p_points geometry[], p_radii int4[], p_in int4[], p_country text, p_pov int2) RETURNS TABLE (w int4) */
export interface GroundsWithinArgs {
  p_places: number[] | null;
  p_keys: number[] | null;
  p_points: string[] | null;
  p_radii: number[] | null;
  p_in: number[] | null;
  p_country?: string | null;
  p_pov?: number | null;
}
export interface GroundsWithinRow {
  w: number | null;
}

/** held_within_reach(g geometry, rel int2, reach float8) RETURNS TABLE (region_id int4, dist float8) */
export interface HeldWithinReachArgs {
  g: string | null;
  rel: number | null;
  reach?: number | null;
}
export interface HeldWithinReachRow {
  region_id: number | null;
  dist: number | null;
}

/** hull_defaults() RETURNS jsonb */
export type HullDefaultsArgs = Record<string, never>;
export type HullDefaultsResult = unknown | null;

/** identifier_move_fault(o identifiers, n identifiers) RETURNS text */
export interface IdentifierMoveFaultArgs {
  o: string | null;
  n: string | null;
}
export type IdentifierMoveFaultResult = string | null;

/** immutable_unaccent(text) RETURNS text */
export interface ImmutableUnaccentArgs {
  arg1: string | null;
}
export type ImmutableUnaccentResult = string | null;

/** is_curator(u int4) RETURNS bool */
export interface IsCuratorArgs {
  u: number | null;
}
export type IsCuratorResult = boolean | null;

/** is_hull_params(p jsonb) RETURNS bool */
export interface IsHullParamsArgs {
  p: unknown | null;
}
export type IsHullParamsResult = boolean | null;

/** is_picture_credit(c jsonb) RETURNS bool */
export interface IsPictureCreditArgs {
  c: unknown | null;
}
export type IsPictureCreditResult = boolean | null;

/** is_picture_url(u text) RETURNS bool */
export interface IsPictureUrlArgs {
  u: string | null;
}
export type IsPictureUrlResult = boolean | null;

/** item_label(it text, langs text[]) RETURNS text */
export interface ItemLabelArgs {
  it: string | null;
  langs: string[] | null;
}
export type ItemLabelResult = string | null;

/** itinerary_stops(itinerary int4) RETURNS TABLE (ordinal int2, place_id int4) */
export interface ItineraryStopsArgs {
  itinerary: number | null;
}
export interface ItineraryStopsRow {
  ordinal: number | null;
  place_id: number | null;
}

/** key_canon(region int4, rel int2) RETURNS TABLE (region_id int4, carried bool, replaced bool) */
export interface KeyCanonArgs {
  region: number | null;
  rel: number | null;
}
export interface KeyCanonRow {
  region_id: number | null;
  carried: boolean | null;
  replaced: boolean | null;
}

/** key_ground(p_key int4, p_country text, p_pov int2, p_rel int2) RETURNS TABLE (region_id int4, brick_id int8) */
export interface KeyGroundArgs {
  p_key: number | null;
  p_country?: string | null;
  p_pov?: number | null;
  p_rel?: number | null;
}
export interface KeyGroundRow {
  region_id: number | null;
  brick_id: string | null;
}

/** key_places(p_key int4, p_days int4range, p_country text, p_pov int2) RETURNS TABLE (place_id int4) */
export interface KeyPlacesArgs {
  p_key: number | null;
  p_days?: string | null;
  p_country?: string | null;
  p_pov?: number | null;
}
export interface KeyPlacesRow {
  place_id: number | null;
}

/** kind_visits(p_user int4, on_days int4range) RETURNS TABLE (kind_id int4, places int4) */
export interface KindVisitsArgs {
  p_user: number | null;
  on_days?: string | null;
}
export interface KindVisitsRow {
  kind_id: number | null;
  places: number | null;
}

/** land_region_key(p_key int4, p_region int4, p_change int4) RETURNS int4 */
export interface LandRegionKeyArgs {
  p_key: number | null;
  p_region: number | null;
  p_change?: number | null;
}
export type LandRegionKeyResult = number | null;

/** leaf_or_nearest(g geometry, rel int2) RETURNS TABLE (region_id int4, cause text) */
export interface LeafOrNearestArgs {
  g: string | null;
  rel: number | null;
}
export interface LeafOrNearestRow {
  region_id: number | null;
  cause: string | null;
}

/** licence_credit(licence text, whose text) RETURNS text */
export interface LicenceCreditArgs {
  licence: string | null;
  whose: string | null;
}
export type LicenceCreditResult = string | null;

/** licence_holders(licence text, whose text) RETURNS TABLE (n int4, part text, holder text, named int4) */
export interface LicenceHoldersArgs {
  licence: string | null;
  whose: string | null;
}
export interface LicenceHoldersRow {
  n: number | null;
  part: string | null;
  holder: string | null;
  named: number | null;
}

/** line_cut_shape(p_parent int8, p_by int4, p_side text) RETURNS geometry */
export interface LineCutShapeArgs {
  p_parent: string | null;
  p_by: number | null;
  p_side: string | null;
}
export type LineCutShapeResult = string | null;

/** line_reaches_place(line geometry, point geometry) RETURNS bool */
export interface LineReachesPlaceArgs {
  line: string | null;
  point: string | null;
}
export type LineReachesPlaceResult = boolean | null;

/** line_side(line geometry, pt geometry) RETURNS text */
export interface LineSideArgs {
  line: string | null;
  pt: string | null;
}
export type LineSideResult = string | null;

/** lists_holding(ps int4[], ws int4[]) RETURNS int4[] */
export interface ListsHoldingArgs {
  ps: number[] | null;
  ws: number[] | null;
}
export type ListsHoldingResult = number[] | null;

/** lock_space(name text) RETURNS int4 */
export interface LockSpaceArgs {
  name: string | null;
}
export type LockSpaceResult = number | null;

/** log_settings() RETURNS TABLE (name text, expected text, held text) */
export type LogSettingsArgs = Record<string, never>;
export interface LogSettingsRow {
  name: string | null;
  expected: string | null;
  held: string | null;
}

/** map_asks() RETURNS TABLE (ask text, map_id int2, about text, value text, subjects int4, asked_at timestamptz) */
export type MapAsksArgs = Record<string, never>;
export interface MapAsksRow {
  ask: string | null;
  map_id: number | null;
  about: string | null;
  value: string | null;
  subjects: number | null;
  asked_at: Date | null;
}

/** map_by(p_user int4, p_day int4) RETURNS TABLE (region_id int4, paint text) */
export interface MapByArgs {
  p_user: number | null;
  p_day: number | null;
}
export interface MapByRow {
  region_id: number | null;
  paint: string | null;
}

/** map_closing(p_user int4, p_maps int2[], p_day int4) RETURNS TABLE (map_id int2, level int2, line text, k int4, n int4, wild int4) */
export interface MapClosingArgs {
  p_user: number | null;
  p_maps: number[] | null;
  p_day?: number | null;
}
export interface MapClosingRow {
  map_id: number | null;
  level: number | null;
  line: string | null;
  k: number | null;
  n: number | null;
  wild: number | null;
}

/** map_coverage(p_map int2) RETURNS TABLE (kind_id int2, subjects int4, placed int4) */
export interface MapCoverageArgs {
  p_map: number | null;
}
export interface MapCoverageRow {
  kind_id: number | null;
  subjects: number | null;
  placed: number | null;
}

/** map_depth_max() RETURNS int4 */
export type MapDepthMaxArgs = Record<string, never>;
export type MapDepthMaxResult = number | null;

/** map_draw(p_map int2, p_langs text[], p_drafts bool, p_user int4) RETURNS TABLE (node_id int4, key text, item text, parent_id int4, parent_why text, name text, name_lang text, gloss text, gloss_lang text, article text, article_lang text, valid_from text, valid_until text, first_year int8, last_year int8, season text, is_scale bool, bounded bool, terms jsonb, edges jsonb, regions jsonb) */
export interface MapDrawArgs {
  p_map: number | null;
  p_langs?: string[] | null;
  p_drafts?: boolean | null;
  p_user?: number | null;
}
export interface MapDrawRow {
  node_id: number | null;
  key: string | null;
  item: string | null;
  parent_id: number | null;
  parent_why: string | null;
  name: string | null;
  name_lang: string | null;
  gloss: string | null;
  gloss_lang: string | null;
  article: string | null;
  article_lang: string | null;
  valid_from: string | null;
  valid_until: string | null;
  first_year: string | null;
  last_year: string | null;
  season: string | null;
  is_scale: boolean | null;
  bounded: boolean | null;
  terms: unknown | null;
  edges: unknown | null;
  regions: unknown | null;
}

/** map_edge_fault(p_map int2, p_kind text, p_node int4, p_target int4) RETURNS text */
export interface MapEdgeFaultArgs {
  p_map: number | null;
  p_kind: string | null;
  p_node: number | null;
  p_target: number | null;
}
export type MapEdgeFaultResult = string | null;

/** map_edges_fault(p_map int2, p_kind text, p_node int4) RETURNS text */
export interface MapEdgesFaultArgs {
  p_map: number | null;
  p_kind: string | null;
  p_node?: number | null;
}
export type MapEdgesFaultResult = string | null;

/** map_findings(p_map int2) RETURNS TABLE (node_id int4, finding text, ord int2, item text, place_id int4, work_id int4) */
export interface MapFindingsArgs {
  p_map: number | null;
}
export interface MapFindingsRow {
  node_id: number | null;
  finding: string | null;
  ord: number | null;
  item: string | null;
  place_id: number | null;
  work_id: number | null;
}

/** map_goals_fit(p_map int2, p_node int4) RETURNS void */
export interface MapGoalsFitArgs {
  p_map: number | null;
  p_node: number | null;
}
export type MapGoalsFitResult = void;

/** map_lock(p_map int2) RETURNS void */
export interface MapLockArgs {
  p_map: number | null;
}
export type MapLockResult = void;

/** map_node_merge_fits(p_node int4, p_survivor int4, named bool) RETURNS void */
export interface MapNodeMergeFitsArgs {
  p_node: number | null;
  p_survivor: number | null;
  named: boolean | null;
}
export type MapNodeMergeFitsResult = void;

/** map_scale_periods(p_map int2) RETURNS TABLE (top_id int4, node_id int4, parent_id int4, is_scale bool, years int8range) */
export interface MapScalePeriodsArgs {
  p_map: number | null;
}
export interface MapScalePeriodsRow {
  top_id: number | null;
  node_id: number | null;
  parent_id: number | null;
  is_scale: boolean | null;
  years: string | null;
}

/** map_scope(p_map int2, p_user int4) RETURNS TABLE (wild bool, region_key_ids int4[], region_names text[]) */
export interface MapScopeArgs {
  p_map: number | null;
  p_user?: number | null;
}
export interface MapScopeRow {
  wild: boolean | null;
  region_key_ids: number[] | null;
  region_names: string[] | null;
}

/** map_seen(p_user int4, p_maps int2[], p_key int4, p_country text, p_pov int2) RETURNS TABLE (map_id int2, place_id int4, work_id int4, wild bool, here bool) */
export interface MapSeenArgs {
  p_user: number | null;
  p_maps: number[] | null;
  p_key?: number | null;
  p_country?: string | null;
  p_pov?: number | null;
}
export interface MapSeenRow {
  map_id: number | null;
  place_id: number | null;
  work_id: number | null;
  wild: boolean | null;
  here: boolean | null;
}

/** map_slice(p_user int4, p_map int2, p_key int4, p_country text, p_pov int2) RETURNS TABLE (level int2, n int4, seen_anywhere int4, seen_here int4) */
export interface MapSliceArgs {
  p_user: number | null;
  p_map: number | null;
  p_key: number | null;
  p_country?: string | null;
  p_pov?: number | null;
}
export interface MapSliceRow {
  level: number | null;
  n: number | null;
  seen_anywhere: number | null;
  seen_here: number | null;
}

/** map_text(p_map int2, p_node int4, p_vocab text, p_term text, p_langs text[], p_what text, p_drafts bool) RETURNS TABLE (txt text, lang text) */
export interface MapTextArgs {
  p_map: number | null;
  p_node: number | null;
  p_vocab: string | null;
  p_term: string | null;
  p_langs: string[] | null;
  p_what: string | null;
  p_drafts?: boolean | null;
}
export interface MapTextRow {
  txt: string | null;
  lang: string | null;
}

/** map_tree_depth(p_node int4, p_target int4) RETURNS int4 */
export interface MapTreeDepthArgs {
  p_node: number | null;
  p_target: number | null;
}
export type MapTreeDepthResult = number | null;

/** map_uncovered(p_map int2) RETURNS TABLE (place_id int4, work_id int4, kinds int2[], carries text) */
export interface MapUncoveredArgs {
  p_map: number | null;
}
export interface MapUncoveredRow {
  place_id: number | null;
  work_id: number | null;
  kinds: number[] | null;
  carries: string | null;
}

/** maps_shown(p_user int4) RETURNS TABLE (map_id int2) */
export interface MapsShownArgs {
  p_user: number | null;
}
export interface MapsShownRow {
  map_id: number | null;
}

/** mark_all() RETURNS int4 */
export type MarkAllArgs = Record<string, never>;
export type MarkAllResult = number | null;

/** mark_bounds_passed() RETURNS int4 */
export type MarkBoundsPassed0Args = Record<string, never>;
export type MarkBoundsPassed0Result = number | null;

/** mark_bounds_passed(from_day int4, to_day int4) RETURNS int4 */
export interface MarkBoundsPassed2Args {
  from_day: number | null;
  to_day: number | null;
}
export type MarkBoundsPassed2Result = number | null;

/** mark_maps(ids int2[], on_pairs bool, on_lists bool) RETURNS void */
export interface MarkMapsArgs {
  ids: number[] | null;
  on_pairs?: boolean | null;
  on_lists?: boolean | null;
}
export type MarkMapsResult = void;

/** mark_places(ids int4[], on_ground bool, on_reach bool) RETURNS void */
export interface MarkPlacesArgs {
  ids: number[] | null;
  on_ground?: boolean | null;
  on_reach?: boolean | null;
}
export type MarkPlacesResult = void;

/** mark_views(views int4[], region_ids int4[]) RETURNS void */
export interface MarkViewsArgs {
  views: number[] | null;
  region_ids?: number[] | null;
}
export type MarkViewsResult = void;

/** mark_works(ids int4[], on_reach bool) RETURNS void */
export interface MarkWorksArgs {
  ids: number[] | null;
  on_reach?: boolean | null;
}
export type MarkWorksResult = void;

/** member_bricks(region int4, r int2) RETURNS TABLE (brick_id int8) */
export interface MemberBricksArgs {
  region: number | null;
  r: number | null;
}
export interface MemberBricksRow {
  brick_id: string | null;
}

/** member_hits(r int2, g geometry, canon_key text, provider int2, unit_key text, clip_key text) RETURNS TABLE (rel_brick int8, leaf int4, covers bool, part geometry) */
export interface MemberHitsArgs {
  r: number | null;
  g: string | null;
  canon_key: string | null;
  provider: number | null;
  unit_key: string | null;
  clip_key: string | null;
}
export interface MemberHitsRow {
  rel_brick: string | null;
  leaf: number | null;
  covers: boolean | null;
  part: string | null;
}

/** member_offers(question int4) RETURNS TABLE (region_id int4) */
export interface MemberOffersArgs {
  question: number | null;
}
export interface MemberOffersRow {
  region_id: number | null;
}

/** membership_carry(s int4[]) RETURNS TABLE (place_id int4, through_id int4) */
export interface MembershipCarryArgs {
  s: number[] | null;
}
export interface MembershipCarryRow {
  place_id: number | null;
  through_id: number | null;
}

/** membership_records(s int4[]) RETURNS TABLE (place_id int4, kind_id int2, any_accepted bool, any_proposed bool, present int4multirange, wtype text) */
export interface MembershipRecordsArgs {
  s: number[] | null;
}
export interface MembershipRecordsRow {
  place_id: number | null;
  kind_id: number | null;
  any_accepted: boolean | null;
  any_proposed: boolean | null;
  present: string | null;
  wtype: string | null;
}

/** membership_state(curator bool, verdict text, accepted bool, proposed bool, recorded bool, kept bool, carried bool) RETURNS text */
export interface MembershipStateArgs {
  curator: boolean | null;
  verdict: string | null;
  accepted: boolean | null;
  proposed: boolean | null;
  recorded: boolean | null;
  kept: boolean | null;
  carried: boolean | null;
}
export type MembershipStateResult = string | null;

/** mercator(g geometry) RETURNS geometry */
export interface MercatorArgs {
  g: string | null;
}
export type MercatorResult = string | null;

/** mirror_faults(rel int2, prov int2, pv int2, lo text[]) RETURNS text */
export interface MirrorFaultsArgs {
  rel: number | null;
  prov: number | null;
  pv: number | null;
  lo: string[] | null;
}
export type MirrorFaultsResult = string | null;

/** mirror_provider(rel int2) RETURNS int4 */
export interface MirrorProviderArgs {
  rel: number | null;
}
export type MirrorProviderResult = number | null;

/** move_key_holders(p_from int4, p_to int4, p_change int4) RETURNS void */
export interface MoveKeyHoldersArgs {
  p_from: number | null;
  p_to: number | null;
  p_change?: number | null;
}
export type MoveKeyHoldersResult = void;

/** move_key_ticks(p_from int4, p_to int4, p_change int4) RETURNS void */
export interface MoveKeyTicksArgs {
  p_from: number | null;
  p_to: number | null;
  p_change: number | null;
}
export type MoveKeyTicksResult = void;

/** move_tick(p_visit int4, p_key int4, p_change int4) RETURNS int4 */
export interface MoveTickArgs {
  p_visit: number | null;
  p_key: number | null;
  p_change: number | null;
}
export type MoveTickResult = number | null;

/** move_view_ticks(world_view int4) RETURNS TABLE (visit_id int4, from_region int4, to_canon_region int4, to_region int4, counted bool) */
export interface MoveViewTicksArgs {
  world_view: number | null;
}
export interface MoveViewTicksRow {
  visit_id: number | null;
  from_region: number | null;
  to_canon_region: number | null;
  to_region: number | null;
  counted: boolean | null;
}

/** name_apart(place int4) RETURNS text */
export interface NameApartArgs {
  place: number | null;
}
export type NameApartResult = string | null;

/** name_match_key(name text) RETURNS text */
export interface NameMatchKeyArgs {
  name: string | null;
}
export type NameMatchKeyResult = string | null;

/** navigation_point(place int4) RETURNS geometry */
export interface NavigationPointArgs {
  place: number | null;
}
export type NavigationPointResult = string | null;

/** near_border_m(approximate varchar) RETURNS float8 */
export interface NearBorderMArgs {
  approximate?: string | null;
}
export type NearBorderMResult = number | null;

/** near_global_deg() RETURNS float8 */
export type NearGlobalDegArgs = Record<string, never>;
export type NearGlobalDegResult = number | null;

/** nearest_leaf(p_g geometry, rel int2, among int4[]) RETURNS TABLE (region_id int4, dist float8) */
export interface NearestLeafArgs {
  p_g: string | null;
  rel: number | null;
  among?: number[] | null;
}
export interface NearestLeafRow {
  region_id: number | null;
  dist: number | null;
}

/** nearest_leaf_reach_m() RETURNS float8 */
export type NearestLeafReachMArgs = Record<string, never>;
export type NearestLeafReachMResult = number | null;

/** neutral_pov() RETURNS int2 */
export type NeutralPovArgs = Record<string, never>;
export type NeutralPovResult = number | null;

/** node_beside(p_node int4) RETURNS TABLE (node_id int4, relation text) */
export interface NodeBesideArgs {
  p_node: number | null;
}
export interface NodeBesideRow {
  node_id: number | null;
  relation: string | null;
}

/** node_card(p_node int4, p_langs text[], p_user int4) RETURNS TABLE (node_id int4, name text, name_lang text, gloss text, gloss_lang text, article text, article_lang text, picture_url text, picture_credit jsonb, path text) */
export interface NodeCardArgs {
  p_node: number | null;
  p_langs?: string[] | null;
  p_user?: number | null;
}
export interface NodeCardRow {
  node_id: number | null;
  name: string | null;
  name_lang: string | null;
  gloss: string | null;
  gloss_lang: string | null;
  article: string | null;
  article_lang: string | null;
  picture_url: string | null;
  picture_credit: unknown | null;
  path: string | null;
}

/** node_compositions_of(p_nodes int4[], p_only int4[]) RETURNS TABLE (node_id int4, ord int4, place_id int4, work_id int4, from_node_id int4, unit_id int4, days int4multirange) */
export interface NodeCompositionsOfArgs {
  p_nodes: number[] | null;
  p_only?: number[] | null;
}
export interface NodeCompositionsOfRow {
  node_id: number | null;
  ord: number | null;
  place_id: number | null;
  work_id: number | null;
  from_node_id: number | null;
  unit_id: number | null;
  days: string | null;
}

/** node_countries(p_node int4, p_pov int2) RETURNS TABLE (country_id int2) */
export interface NodeCountriesArgs {
  p_node: number | null;
  p_pov?: number | null;
}
export interface NodeCountriesRow {
  country_id: number | null;
}

/** node_listings_of(p_nodes int4[], p_places int4[], p_works int4[]) RETURNS TABLE (list_id int4, node_id int4, place_id int4, work_id int4, unit_place_id int4, unit_work_id int4, days int4multirange) */
export interface NodeListingsOfArgs {
  p_nodes: number[] | null;
  p_places?: number[] | null;
  p_works?: number[] | null;
}
export interface NodeListingsOfRow {
  list_id: number | null;
  node_id: number | null;
  place_id: number | null;
  work_id: number | null;
  unit_place_id: number | null;
  unit_work_id: number | null;
  days: string | null;
}

/** node_lists(p_nodes int4[], p_days int4range, p_places int4[], p_works int4[]) RETURNS TABLE (list_id int4, node_id int4, place_id int4, work_id int4, unit_place_id int4, unit_work_id int4) */
export interface NodeListsArgs {
  p_nodes: number[] | null;
  p_days?: string | null;
  p_places?: number[] | null;
  p_works?: number[] | null;
}
export interface NodeListsRow {
  list_id: number | null;
  node_id: number | null;
  place_id: number | null;
  work_id: number | null;
  unit_place_id: number | null;
  unit_work_id: number | null;
}

/** node_lists_out_of_step() RETURNS TABLE (family text, side text, row_text text) */
export type NodeListsOutOfStepArgs = Record<string, never>;
export interface NodeListsOutOfStepRow {
  family: string | null;
  side: string | null;
  row_text: string | null;
}

/** node_path(p_node int4, p_langs text[]) RETURNS text */
export interface NodePathArgs {
  p_node: number | null;
  p_langs?: string[] | null;
}
export type NodePathResult = string | null;

/** node_reach(p_node int4) RETURNS TABLE (node_id int4) */
export interface NodeReachArgs {
  p_node: number | null;
}
export interface NodeReachRow {
  node_id: number | null;
}

/** node_region_keys(p_node int4) RETURNS TABLE (region_key_id int4) */
export interface NodeRegionKeysArgs {
  p_node: number | null;
}
export interface NodeRegionKeysRow {
  region_key_id: number | null;
}

/** node_representatives(p_node int4, p_user int4, p_day int4) RETURNS TABLE (ord int4, place_id int4, work_id int4, from_node_id int4, seen bool) */
export interface NodeRepresentativesArgs {
  p_node: number | null;
  p_user?: number | null;
  p_day?: number | null;
}
export interface NodeRepresentativesRow {
  ord: number | null;
  place_id: number | null;
  work_id: number | null;
  from_node_id: number | null;
  seen: boolean | null;
}

/** node_stated_pairs(p_places int4[], ws int4[], p_maps int2[]) RETURNS TABLE (node_id int4, place_id int4, work_id int4, basis text, by_curator bool) */
export interface NodeStatedPairsArgs {
  p_places: number[] | null;
  ws: number[] | null;
  p_maps: number[] | null;
}
export interface NodeStatedPairsRow {
  node_id: number | null;
  place_id: number | null;
  work_id: number | null;
  basis: string | null;
  by_curator: boolean | null;
}

/** node_tree(p_nodes int4[]) RETURNS TABLE (id int4, parent_id int4, depth int4, o int4, leads int4) */
export interface NodeTreeArgs {
  p_nodes: number[] | null;
}
export interface NodeTreeRow {
  id: number | null;
  parent_id: number | null;
  depth: number | null;
  o: number | null;
  leads: number | null;
}

/** nodes_composing(ps int4[], ws int4[]) RETURNS int4[] */
export interface NodesComposingArgs {
  ps: number[] | null;
  ws: number[] | null;
}
export type NodesComposingResult = number[] | null;

/** nodes_seen(p_user int4, p_nodes int4[], p_key int4, p_country text, p_pov int2) RETURNS TABLE (node_id int4, seen int4, wild int4, here int4, listed bool) */
export interface NodesSeenArgs {
  p_user: number | null;
  p_nodes: number[] | null;
  p_key?: number | null;
  p_country?: string | null;
  p_pov?: number | null;
}
export interface NodesSeenRow {
  node_id: number | null;
  seen: number | null;
  wild: number | null;
  here: number | null;
  listed: boolean | null;
}

/** offered_kinds(p int4, on_days int4range) RETURNS TABLE (kind_id int4) */
export interface OfferedKindsArgs {
  p: number | null;
  on_days: string | null;
}
export interface OfferedKindsRow {
  kind_id: number | null;
}

/** offered_subject_kinds(p_place int4, p_work int4, p_days int4range) RETURNS TABLE (kind_id int4) */
export interface OfferedSubjectKindsArgs {
  p_place: number | null;
  p_work: number | null;
  p_days?: string | null;
}
export interface OfferedSubjectKindsRow {
  kind_id: number | null;
}

/** outline_pairs(places int4[]) RETURNS TABLE (place_id int4, version_id int4, other_version_id int4, agreement float8) */
export interface OutlinePairsArgs {
  places: number[] | null;
}
export interface OutlinePairsRow {
  place_id: number | null;
  version_id: number | null;
  other_version_id: number | null;
  agreement: number | null;
}

/** outline_parent_units(provider int2) RETURNS int4 */
export interface OutlineParentUnitsArgs {
  provider: number | null;
}
export type OutlineParentUnitsResult = number | null;

/** outline_reaches_place(outline geometry, point geometry) RETURNS bool */
export interface OutlineReachesPlaceArgs {
  outline: string | null;
  point: string | null;
}
export type OutlineReachesPlaceResult = boolean | null;

/** own_area_redundant(rel int2, region int4, ground geometry) RETURNS bool */
export interface OwnAreaRedundantArgs {
  rel: number | null;
  region: number | null;
  ground: string | null;
}
export type OwnAreaRedundantResult = boolean | null;

/** own_land_shape(p_by int4, p_side text, p_minus int8[]) RETURNS geometry */
export interface OwnLandShapeArgs {
  p_by: number | null;
  p_side: string | null;
  p_minus: string[] | null;
}
export type OwnLandShapeResult = string | null;

/** own_work_tables(names text[]) RETURNS bool */
export interface OwnWorkTablesArgs {
  names: string[] | null;
}
export type OwnWorkTablesResult = boolean | null;

/** paint_over_time(p_user int4, p_basis int4, p_regions int4[]) RETURNS TABLE (region_id int4, paint text, valid_days int4range) */
export interface PaintOverTimeArgs {
  p_user: number | null;
  p_basis: number | null;
  p_regions: number[] | null;
}
export interface PaintOverTimeRow {
  region_id: number | null;
  paint: string | null;
  valid_days: string | null;
}

/** paint_stored_on(p_user int4, p_basis int4, p_regions int4[]) RETURNS TABLE (days int4range, region_id int4, paint text) */
export interface PaintStoredOnArgs {
  p_user: number | null;
  p_basis: number | null;
  p_regions: number[] | null;
}
export interface PaintStoredOnRow {
  days: string | null;
  region_id: number | null;
  paint: string | null;
}

/** paint_under_pov(p_user int4, p_basis int4, p_pov int2, p_regions int4[]) RETURNS TABLE (days int4range, region_id int4, paint text) */
export interface PaintUnderPovArgs {
  p_user: number | null;
  p_basis: number | null;
  p_pov: number | null;
  p_regions: number[] | null;
}
export interface PaintUnderPovRow {
  days: string | null;
  region_id: number | null;
  paint: string | null;
}

/** part_edges(wholes int4[]) RETURNS part_edge[] */
export interface PartEdgesArgs {
  wholes: number[] | null;
}
export type PartEdgesResult = string | null;

/** part_name_apart(part int4, whole int4, langs text[]) RETURNS text */
export interface PartNameApartArgs {
  part: number | null;
  whole: number | null;
  langs?: string[] | null;
}
export type PartNameApartResult = string | null;

/** part_region_apart(part int4, whole int4) RETURNS text */
export interface PartRegionApartArgs {
  part: number | null;
  whole: number | null;
}
export type PartRegionApartResult = string | null;

/** parts_span_m(wholes int4[], edges part_edge[]) RETURNS TABLE (whole_id int4, span_m float8) */
export interface PartsSpanMArgs {
  wholes: number[] | null;
  edges: string | null;
}
export interface PartsSpanMRow {
  whole_id: number | null;
  span_m: number | null;
}

/** pickable_party_povs() RETURNS int2[] */
export type PickablePartyPovsArgs = Record<string, never>;
export type PickablePartyPovsResult = number[] | null;

/** pickable_povs(day int4) RETURNS TABLE (pov_id int2, key varchar, kind varchar, country_key varchar) */
export interface PickablePovsArgs {
  day?: number | null;
}
export interface PickablePovsRow {
  pov_id: number | null;
  key: string | null;
  kind: string | null;
  country_key: string | null;
}

/** piece_side(line geometry, piece geometry) RETURNS text */
export interface PieceSideArgs {
  line: string | null;
  piece: string | null;
}
export type PieceSideResult = string | null;

/** place_captive(p int4) RETURNS bool */
export interface PlaceCaptiveArgs {
  p: number | null;
}
export type PlaceCaptiveResult = boolean | null;

/** place_countries(p_places int4[], p_pov int2, d int4range) RETURNS TABLE (place_id int4, country_id int2, no_country_basis text, release_id int2, valid_from text, valid_until text) */
export interface PlaceCountriesArgs {
  p_places: number[] | null;
  p_pov: number | null;
  d?: string | null;
}
export interface PlaceCountriesRow {
  place_id: number | null;
  country_id: number | null;
  no_country_basis: string | null;
  release_id: number | null;
  valid_from: string | null;
  valid_until: string | null;
}

/** place_paints_no_tick(p_place int4) RETURNS bool */
export interface PlacePaintsNoTickArgs {
  p_place: number | null;
}
export type PlacePaintsNoTickResult = boolean | null;

/** place_pin(shape text, location geometry, boundary geometry, path geometry) RETURNS geometry */
export interface PlacePinArgs {
  shape: string | null;
  location: string | null;
  boundary: string | null;
  path: string | null;
}
export type PlacePinResult = string | null;

/** place_tickable(p int4) RETURNS bool */
export interface PlaceTickableArgs {
  p: number | null;
}
export type PlaceTickableResult = boolean | null;

/** places_in_danger(p_places int4[], day int4) RETURNS TABLE (place_id int4) */
export interface PlacesInDangerArgs {
  p_places: number[] | null;
  day: number | null;
}
export interface PlacesInDangerRow {
  place_id: number | null;
}

/** pov_agrees(p_pov int2) RETURNS bool */
export interface PovAgreesArgs {
  p_pov: number | null;
}
export type PovAgreesResult = boolean | null;

/** pov_disputes(p_pov int2) RETURNS TABLE (release_id int2, region_id int4) */
export interface PovDisputesArgs {
  p_pov: number | null;
}
export interface PovDisputesRow {
  release_id: number | null;
  region_id: number | null;
}

/** pov_disputes_region(p_pov int2, p_rel int2, p_own int2, p_region int4) RETURNS bool */
export interface PovDisputesRegionArgs {
  p_pov: number | null;
  p_rel: number | null;
  p_own: number | null;
  p_region: number | null;
}
export type PovDisputesRegionResult = boolean | null;

/** pov_exceptions(p_user int4, p_pov int2, p_ticks int4[], p_read int4[]) RETURNS TABLE (added bool, visit_id int4, region_id int4, state text, place_id int4, view_region_id int4, own_point bool, valid_days int4range) */
export interface PovExceptionsArgs {
  p_user: number | null;
  p_pov: number | null;
  p_ticks: number[] | null;
  p_read: number[] | null;
}
export interface PovExceptionsRow {
  added: boolean | null;
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  view_region_id: number | null;
  own_point: boolean | null;
  valid_days: string | null;
}

/** pov_split() RETURNS (OUT povs int2[], OUT same int2[]) */
export type PovSplitArgs = Record<string, never>;
export interface PovSplitRow {
  povs: number[] | null;
  same: number[] | null;
}

/** query_param_int(query_params json, name text) RETURNS int4 */
export interface QueryParamIntArgs {
  query_params: unknown | null;
  name: string | null;
}
export type QueryParamIntResult = number | null;

/** reach_deg(m float8, lat float8) RETURNS float8 */
export interface ReachDegArgs {
  m: number | null;
  lat: number | null;
}
export type ReachDegResult = number | null;

/** reach_of(p_user int4, p_day int4, p_ticks int4[]) RETURNS TABLE (tick_id int4, place_id int4, ticked_id int4) */
export interface ReachOfArgs {
  p_user: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface ReachOfRow {
  tick_id: number | null;
  place_id: number | null;
  ticked_id: number | null;
}

/** reach_travellers(p_users int4[], p_cause text) RETURNS void */
export interface ReachTravellersArgs {
  p_users: number[] | null;
  p_cause: string | null;
}
export type ReachTravellersResult = void;

/** read_days(on_days int4range) RETURNS int4range */
export interface ReadDaysArgs {
  on_days: string | null;
}
export type ReadDaysResult = string | null;

/** record_arrives(n records, gated bool) RETURNS records */
export interface RecordArrivesArgs {
  n: string | null;
  gated: boolean | null;
}
export type RecordArrivesResult = string | null;

/** record_back_to_waiting(o records, n records) RETURNS bool */
export interface RecordBackToWaitingArgs {
  o: string | null;
  n: string | null;
}
export type RecordBackToWaitingResult = boolean | null;

/** record_coordinate_approximate(rec int4) RETURNS varchar */
export interface RecordCoordinateApproximateArgs {
  rec: number | null;
}
export type RecordCoordinateApproximateResult = string | null;

/** record_outline_measure(p_place int4, p_version int4, p_other int4) RETURNS float8 */
export interface RecordOutlineMeasureArgs {
  p_place: number | null;
  p_version: number | null;
  p_other: number | null;
}
export type RecordOutlineMeasureResult = number | null;

/** refresh_world_view_ground(views int4[], touched int4[]) RETURNS void */
export interface RefreshWorldViewGroundArgs {
  views: number[] | null;
  touched?: number[] | null;
}
export type RefreshWorldViewGroundResult = void;

/** region_canon_leaf(region int4) RETURNS int4 */
export interface RegionCanonLeafArgs {
  region: number | null;
}
export type RegionCanonLeafResult = number | null;

/** region_countries(rel int2, region int4, p_pov int2, day int4) RETURNS TABLE (country_id int2, no_country_basis text, lease text) */
export interface RegionCountriesArgs {
  rel: number | null;
  region: number | null;
  p_pov: number | null;
  day?: number | null;
}
export interface RegionCountriesRow {
  country_id: number | null;
  no_country_basis: string | null;
  lease: string | null;
}

/** region_drawings(region int4) RETURNS SETOF geometry */
export interface RegionDrawingsArgs {
  region: number | null;
}
export type RegionDrawingsRow = string | null;

/** region_drawn(region int4) RETURNS bool */
export interface RegionDrawnArgs {
  region: number | null;
}
export type RegionDrawnResult = boolean | null;

/** region_gone_offers(p_key int4) RETURNS TABLE (region_id int4) */
export interface RegionGoneOffersArgs {
  p_key: number | null;
}
export interface RegionGoneOffersRow {
  region_id: number | null;
}

/** region_ground_band(parts geometry[], cuts float8[], a float8, b float8) RETURNS geometry */
export interface RegionGroundBandArgs {
  parts: string[] | null;
  cuts: number[] | null;
  a: number | null;
  b: number | null;
}
export type RegionGroundBandResult = string | null;

/** region_ground_cuts(parts geometry[], x0 float8, x1 float8, budget int8) RETURNS float8[] */
export interface RegionGroundCutsArgs {
  parts: string[] | null;
  x0: number | null;
  x1: number | null;
  budget: string | null;
}
export type RegionGroundCutsResult = number[] | null;

/** region_ground_geom(region int4, budget int8) RETURNS geometry */
export interface RegionGroundGeomArgs {
  region: number | null;
  budget?: string | null;
}
export type RegionGroundGeomResult = string | null;

/** region_ground_parts(region int4) RETURNS geometry[] */
export interface RegionGroundPartsArgs {
  region: number | null;
}
export type RegionGroundPartsResult = string[] | null;

/** region_has_ground(region int4) RETURNS bool */
export interface RegionHasGroundArgs {
  region: number | null;
}
export type RegionHasGroundResult = boolean | null;

/** region_keys_meet(a int4, b int4) RETURNS bool */
export interface RegionKeysMeetArgs {
  a: number | null;
  b: number | null;
}
export type RegionKeysMeetResult = boolean | null;

/** region_place_kinds(view_region int4, on_days int4range) RETURNS TABLE (place_id int4, how text, kind_id int4) */
export interface RegionPlaceKindsArgs {
  view_region: number | null;
  on_days?: string | null;
}
export interface RegionPlaceKindsRow {
  place_id: number | null;
  how: string | null;
  kind_id: number | null;
}

/** region_set_owed(v int4, parent int4) RETURNS bool */
export interface RegionSetOwedArgs {
  v: number | null;
  parent: number | null;
}
export type RegionSetOwedResult = boolean | null;

/** region_subtree(region int4) RETURNS SETOF int4 */
export interface RegionSubtreeArgs {
  region: number | null;
}
export type RegionSubtreeRow = number | null;

/** region_suggestions(p_key int4, p_limit int4, p_country text, p_pov int2, p_user int4) RETURNS TABLE (line int4, map_id int2, node_id int4, class_id int4, place_id int4, work_id int4) */
export interface RegionSuggestionsArgs {
  p_key: number | null;
  p_limit: number | null;
  p_country?: string | null;
  p_pov?: number | null;
  p_user?: number | null;
}
export interface RegionSuggestionsRow {
  line: number | null;
  map_id: number | null;
  node_id: number | null;
  class_id: number | null;
  place_id: number | null;
  work_id: number | null;
}

/** region_up(region int4) RETURNS SETOF int4 */
export interface RegionUpArgs {
  region: number | null;
}
export type RegionUpRow = number | null;

/** region_view_key(region int4) RETURNS int4 */
export interface RegionViewKeyArgs {
  region: number | null;
}
export type RegionViewKeyResult = number | null;

/** regional_tier_sources(kind int2, canon_unit int4, own_unit int4) RETURNS SETOF int2 */
export interface RegionalTierSourcesArgs {
  kind: number | null;
  canon_unit?: number | null;
  own_unit?: number | null;
}
export type RegionalTierSourcesRow = number | null;

/** regions_covering(region int4) RETURNS SETOF int4 */
export interface RegionsCoveringArgs {
  region: number | null;
}
export type RegionsCoveringRow = number | null;

/** release_credits(rel int2) RETURNS TABLE (credit text, licence text, source text) */
export interface ReleaseCreditsArgs {
  rel: number | null;
}
export interface ReleaseCreditsRow {
  credit: string | null;
  licence: string | null;
  source: string | null;
}

/** release_cut_off_parts(rel int2) RETURNS TABLE (region_id int4, geom geometry, at geometry, km2 float8) */
export interface ReleaseCutOffPartsArgs {
  rel: number | null;
}
export interface ReleaseCutOffPartsRow {
  region_id: number | null;
  geom: string | null;
  at: string | null;
  km2: number | null;
}

/** release_day(rel int2) RETURNS int4 */
export interface ReleaseDayArgs {
  rel: number | null;
}
export type ReleaseDayResult = number | null;

/** release_days(rel int2) RETURNS int4range */
export interface ReleaseDaysArgs {
  rel: number | null;
}
export type ReleaseDaysResult = string | null;

/** release_edition(rel int2, p_name text, p_pin text, p_label text, p_left_out text[]) RETURNS int2 */
export interface ReleaseEditionArgs {
  rel: number | null;
  p_name: string | null;
  p_pin: string | null;
  p_label: string | null;
  p_left_out?: string[] | null;
}
export type ReleaseEditionResult = number | null;

/** release_leaves(rel int2) RETURNS TABLE (region_id int4) */
export interface ReleaseLeavesArgs {
  rel: number | null;
}
export interface ReleaseLeavesRow {
  region_id: number | null;
}

/** release_notes(rel int2) RETURNS TABLE (note text, subject text) */
export interface ReleaseNotesArgs {
  rel: number | null;
}
export interface ReleaseNotesRow {
  note: string | null;
  subject: string | null;
}

/** release_off_share() RETURNS float8 */
export type ReleaseOffShareArgs = Record<string, never>;
export type ReleaseOffShareResult = number | null;

/** release_overlaps() RETURNS TABLE (x_unit int4, y_unit int4) */
export type ReleaseOverlapsArgs = Record<string, never>;
export interface ReleaseOverlapsRow {
  x_unit: number | null;
  y_unit: number | null;
}

/** release_piece_km2() RETURNS float8 */
export type ReleasePieceKm2Args = Record<string, never>;
export type ReleasePieceKm2Result = number | null;

/** release_problems(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseProblemsArgs {
  rel: number | null;
}
export interface ReleaseProblemsRow {
  problem: string | null;
  subject: string | null;
}

/** release_ready(rel int2, label text) RETURNS void */
export interface ReleaseReadyArgs {
  rel: number | null;
  label: string | null;
}
export type ReleaseReadyResult = void;

/** release_record_problems(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseRecordProblemsArgs {
  rel: number | null;
}
export interface ReleaseRecordProblemsRow {
  problem: string | null;
  subject: string | null;
}

/** release_region_problems(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseRegionProblemsArgs {
  rel: number | null;
}
export interface ReleaseRegionProblemsRow {
  problem: string | null;
  subject: string | null;
}

/** release_region_statements(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseRegionStatementsArgs {
  rel: number | null;
}
export interface ReleaseRegionStatementsRow {
  problem: string | null;
  subject: string | null;
}

/** release_rough_problems(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseRoughProblemsArgs {
  rel: number | null;
}
export interface ReleaseRoughProblemsRow {
  problem: string | null;
  subject: string | null;
}

/** release_rule_problems(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseRuleProblemsArgs {
  rel: number | null;
}
export interface ReleaseRuleProblemsRow {
  problem: string | null;
  subject: string | null;
}

/** release_shapes_unread() RETURNS int4 */
export type ReleaseShapesUnreadArgs = Record<string, never>;
export type ReleaseShapesUnreadResult = number | null;

/** release_stretches() RETURNS TABLE (days int4range, release_id int2, read_day int4) */
export type ReleaseStretchesArgs = Record<string, never>;
export interface ReleaseStretchesRow {
  days: string | null;
  release_id: number | null;
  read_day: number | null;
}

/** release_strips(rel int2) RETURNS TABLE (problem text, subject text, geom geometry, km2 float8, blocks bool) */
export interface ReleaseStripsArgs {
  rel: number | null;
}
export interface ReleaseStripsRow {
  problem: string | null;
  subject: string | null;
  geom: string | null;
  km2: number | null;
  blocks: boolean | null;
}

/** release_unheld_ground(rel int2) RETURNS TABLE (problem text, subject text) */
export interface ReleaseUnheldGroundArgs {
  rel: number | null;
}
export interface ReleaseUnheldGroundRow {
  problem: string | null;
  subject: string | null;
}

/** releases_on(days int4range) RETURNS TABLE (release_id int2, rank int8) */
export interface ReleasesOnArgs {
  days?: string | null;
}
export interface ReleasesOnRow {
  release_id: number | null;
  rank: string | null;
}

/** representative_subjects(p_item text, p_place int4, p_work int4) RETURNS TABLE (place_id int4, work_id int4) */
export interface RepresentativeSubjectsArgs {
  p_item: string | null;
  p_place: number | null;
  p_work: number | null;
}
export interface RepresentativeSubjectsRow {
  place_id: number | null;
  work_id: number | null;
}

/** retraction_leaves_gated_value(o claim_versions) RETURNS bool */
export interface RetractionLeavesGatedValueArgs {
  o: string | null;
}
export type RetractionLeavesGatedValueResult = boolean | null;

/** rough_ground_km2() RETURNS float8 */
export type RoughGroundKm2Args = Record<string, never>;
export type RoughGroundKm2Result = number | null;

/** rough_ground_m() RETURNS float8 */
export type RoughGroundMArgs = Record<string, never>;
export type RoughGroundMResult = number | null;

/** rough_pieces_near_places(rel int2) RETURNS TABLE (piece_id int4, donor text, receiver text, area_km2 float8, place_id int4, distance_m float8) */
export interface RoughPiecesNearPlacesArgs {
  rel: number | null;
}
export interface RoughPiecesNearPlacesRow {
  piece_id: number | null;
  donor: string | null;
  receiver: string | null;
  area_km2: number | null;
  place_id: number | null;
  distance_m: number | null;
}

/** same_bricks(a int2, f int4, b int2, t int4) RETURNS bool */
export interface SameBricksArgs {
  a: number | null;
  f: number | null;
  b: number | null;
  t: number | null;
}
export type SameBricksResult = boolean | null;

/** same_typography(stored text, incoming text) RETURNS bool */
export interface SameTypographyArgs {
  stored: string | null;
  incoming: string | null;
}
export type SameTypographyResult = boolean | null;

/** scale_at(p_map int2, p_year text) RETURNS TABLE (scale_id int4, node_id int4) */
export interface ScaleAtArgs {
  p_map: number | null;
  p_year: string | null;
}
export interface ScaleAtRow {
  scale_id: number | null;
  node_id: number | null;
}

/** season_days(w text) RETURNS int4multirange */
export interface SeasonDaysArgs {
  w: string | null;
}
export type SeasonDaysResult = string | null;

/** section_length_km(p_place int4) RETURNS numeric */
export interface SectionLengthKmArgs {
  p_place: number | null;
}
export type SectionLengthKmResult = string | null;

/** seed_bricks() RETURNS int4 */
export type SeedBricksArgs = Record<string, never>;
export type SeedBricksResult = number | null;

/** seen_ground_of(p_user int4, p_rel int2, p_ws int4[]) RETURNS SETOF where_brick */
export interface SeenGroundOfArgs {
  p_user: number | null;
  p_rel: number | null;
  p_ws: number[] | null;
}
export type SeenGroundOfRow = string | null;

/** seen_of(p_user int4, p_ticks int4[]) RETURNS TABLE (tick_id int4, place_id int4, work_id int4, at_place_id int4, answer_id int4, where_visit_id int4, captive bool, own_tick bool, sided bool) */
export interface SeenOfArgs {
  p_user: number | null;
  p_ticks: number[] | null;
}
export interface SeenOfRow {
  tick_id: number | null;
  place_id: number | null;
  work_id: number | null;
  at_place_id: number | null;
  answer_id: number | null;
  where_visit_id: number | null;
  captive: boolean | null;
  own_tick: boolean | null;
  sided: boolean | null;
}

/** seen_subjects(p_user int4) RETURNS TABLE (place_id int4, work_id int4, where_place_id int4, where_region_key_id int4, where_point geometry, where_radius_m int4, captive bool, sighting int4, where_id int4) */
export interface SeenSubjectsArgs {
  p_user: number | null;
}
export interface SeenSubjectsRow {
  place_id: number | null;
  work_id: number | null;
  where_place_id: number | null;
  where_region_key_id: number | null;
  where_point: string | null;
  where_radius_m: number | null;
  captive: boolean | null;
  sighting: number | null;
  where_id: number | null;
}

/** settle_later_batch(n int4) RETURNS int4 */
export interface SettleLaterBatchArgs {
  n: number | null;
}
export type SettleLaterBatchResult = number | null;

/** settle_now() RETURNS void */
export type SettleNowArgs = Record<string, never>;
export type SettleNowResult = void;

/** settle_traveller(p_user int4) RETURNS int4 */
export interface SettleTravellerArgs {
  p_user: number | null;
}
export type SettleTravellerResult = number | null;

/** settlement_where(p_settlement int4, p_pov int2) RETURNS TABLE (region_id int4, region_name text, country_id int2, no_country_basis text) */
export interface SettlementWhereArgs {
  p_settlement: number | null;
  p_pov?: number | null;
}
export interface SettlementWhereRow {
  region_id: number | null;
  region_name: string | null;
  country_id: number | null;
  no_country_basis: string | null;
}

/** shape_hull(g geometry, params jsonb) RETURNS (OUT hull geometry, OUT failure text) */
export interface ShapeHullArgs {
  g: string | null;
  params?: unknown | null;
}
export interface ShapeHullRow {
  hull: string | null;
  failure: string | null;
}

/** shape_pieces_drawn(z int4, joins text, cond text) RETURNS text */
export interface ShapePiecesDrawnArgs {
  z: number | null;
  joins: string | null;
  cond: string | null;
}
export type ShapePiecesDrawnResult = string | null;

/** shape_rung(z int4, with_hull bool) RETURNS text */
export interface ShapeRungArgs {
  z: number | null;
  with_hull?: boolean | null;
}
export type ShapeRungResult = string | null;

/** shape_wants_hull(p_geom geometry, p_touches_neighbour bool) RETURNS bool */
export interface ShapeWantsHullArgs {
  p_geom: string | null;
  p_touches_neighbour: boolean | null;
}
export type ShapeWantsHullResult = boolean | null;

/** shared_line(a geometry, b geometry) RETURNS geometry */
export interface SharedLineArgs {
  a: string | null;
  b: string | null;
}
export type SharedLineResult = string | null;

/** short_move_m() RETURNS float8 */
export type ShortMoveMArgs = Record<string, never>;
export type ShortMoveMResult = number | null;

/** short_move_passes(claim int4, place int4, moved geometry) RETURNS bool */
export interface ShortMovePassesArgs {
  claim: number | null;
  place: number | null;
  moved: string | null;
}
export type ShortMovePassesResult = boolean | null;

/** sibling_rungs(src refcursor, budget int8) RETURNS TABLE (id int8, geom geometry, fine geometry, medium geometry, coarse geometry, overview geometry) */
export interface SiblingRungsArgs {
  src: string | null;
  budget?: string | null;
}
export interface SiblingRungsRow {
  id: string | null;
  geom: string | null;
  fine: string | null;
  medium: string | null;
  coarse: string | null;
  overview: string | null;
}

/** sibling_rungs_band(s int2, tol float8, a float8, b float8, span float8[]) RETURNS void */
export interface SiblingRungsBandArgs {
  s: number | null;
  tol: number | null;
  a: number | null;
  b: number | null;
  span: number[] | null;
}
export type SiblingRungsBandResult = void;

/** sibling_rungs_pass(p_rung int2, p_src int2, tol float8, small float8, budget int8) RETURNS void */
export interface SiblingRungsPassArgs {
  p_rung: number | null;
  p_src: number | null;
  tol: number | null;
  small: number | null;
  budget: string | null;
}
export type SiblingRungsPassResult = void;

/** strait_ratio() RETURNS float8 */
export type StraitRatioArgs = Record<string, never>;
export type StraitRatioResult = number | null;

/** subject_badges(p_place int4, p_work int4, p_langs text[], p_user int4) RETURNS TABLE (node_id int4, map_id int2, name text, path text) */
export interface SubjectBadgesArgs {
  p_place: number | null;
  p_work?: number | null;
  p_langs?: string[] | null;
  p_user?: number | null;
}
export interface SubjectBadgesRow {
  node_id: number | null;
  map_id: number | null;
  name: string | null;
  path: string | null;
}

/** subject_fold(is_place bool, id int4) RETURNS int4 */
export interface SubjectFoldArgs {
  is_place: boolean | null;
  id: number | null;
}
export type SubjectFoldResult = number | null;

/** subject_nodes(p_place int4, p_work int4, p_langs text[], p_user int4) RETURNS TABLE (node_id int4, map_id int2, path text, bases text, by_curator bool) */
export interface SubjectNodesArgs {
  p_place: number | null;
  p_work?: number | null;
  p_langs?: string[] | null;
  p_user?: number | null;
}
export interface SubjectNodesRow {
  node_id: number | null;
  map_id: number | null;
  path: string | null;
  bases: string | null;
  by_curator: boolean | null;
}

/** subject_sort(p_place int4, p_work int4) RETURNS text */
export interface SubjectSortArgs {
  p_place: number | null;
  p_work: number | null;
}
export type SubjectSortResult = string | null;

/** subject_times(p_places int4[], ws int4[], p_maps int2[]) RETURNS TABLE (place_id int4, work_id int4, years int8multirange, days int4multirange) */
export interface SubjectTimesArgs {
  p_places: number[] | null;
  ws: number[] | null;
  p_maps: number[] | null;
}
export interface SubjectTimesRow {
  place_id: number | null;
  work_id: number | null;
  years: string | null;
  days: string | null;
}

/** take_due_questions(p_ask text, p_limit int4) RETURNS TABLE (id int8, ask varchar, closes bool, place_id int4, record_id int4, version_id int4, other_version_id int4, region_member_id int4, canon_region_id int4, map_value_id int4, map_node_term_id int4, run_id int4, marked_at timestamptz) */
export interface TakeDueQuestionsArgs {
  p_ask: string | null;
  p_limit: number | null;
}
export interface TakeDueQuestionsRow {
  id: string | null;
  ask: string | null;
  closes: boolean | null;
  place_id: number | null;
  record_id: number | null;
  version_id: number | null;
  other_version_id: number | null;
  region_member_id: number | null;
  canon_region_id: number | null;
  map_value_id: number | null;
  map_node_term_id: number | null;
  run_id: number | null;
  marked_at: Date | null;
}

/** takes_walks(p int4) RETURNS bool */
export interface TakesWalksArgs {
  p: number | null;
}
export type TakesWalksResult = boolean | null;

/** tick_closure(p_user int4, p_visits int4[]) RETURNS int4[] */
export interface TickClosureArgs {
  p_user: number | null;
  p_visits: number[] | null;
}
export type TickClosureResult = number[] | null;

/** tick_in_region(region int4, place int4, own_point geometry, view_region int4) RETURNS bool */
export interface TickInRegionArgs {
  region: number | null;
  place: number | null;
  own_point: string | null;
  view_region: number | null;
}
export type TickInRegionResult = boolean | null;

/** tick_successor(region int4) RETURNS (OUT canon_region_id int4, OUT release_id int2, OUT view_region_id int4, OUT counted bool) */
export interface TickSuccessorArgs {
  region: number | null;
}
export interface TickSuccessorRow {
  canon_region_id: number | null;
  release_id: number | null;
  view_region_id: number | null;
  counted: boolean | null;
}

/** tile_canon_regions(z int4, x int4, y int4, query_params json) RETURNS bytea */
export interface TileCanonRegionsArgs {
  z: number | null;
  x: number | null;
  y: number | null;
  query_params?: unknown | null;
}
export type TileCanonRegionsResult = Buffer | null;

/** tile_divisions(z int4, x int4, y int4, query_params json) RETURNS bytea */
export interface TileDivisionsArgs {
  z: number | null;
  x: number | null;
  y: number | null;
  query_params?: unknown | null;
}
export type TileDivisionsResult = Buffer | null;

/** today_day() RETURNS int4 */
export type TodayDayArgs = Record<string, never>;
export type TodayDayResult = number | null;

/** touched_ids_query(op text, cols text[], inputs text[]) RETURNS text */
export interface TouchedIdsQueryArgs {
  op: string | null;
  cols: string[] | null;
  inputs: string[] | null;
}
export type TouchedIdsQueryResult = string | null;

/** traveller_basis(p_user int4) RETURNS TABLE (user_id int4, basis_id int4, release_id int2, day int4, epoch int8, povs int2[], povs_same int2[]) */
export interface TravellerBasisArgs {
  p_user: number | null;
}
export interface TravellerBasisRow {
  user_id: number | null;
  basis_id: number | null;
  release_id: number | null;
  day: number | null;
  epoch: string | null;
  povs: number[] | null;
  povs_same: number[] | null;
}

/** traveller_drift(p_user int4) RETURNS TABLE (user_id int4, family text, side text, row_text text) */
export interface TravellerDriftArgs {
  p_user?: number | null;
}
export interface TravellerDriftRow {
  user_id: number | null;
  family: string | null;
  side: string | null;
  row_text: string | null;
}

/** traveller_marked(p_user int4) RETURNS bool */
export interface TravellerMarkedArgs {
  p_user: number | null;
}
export type TravellerMarkedResult = boolean | null;

/** traveller_pov_held(p_user int4, p_pov int2) RETURNS bool */
export interface TravellerPovHeldArgs {
  p_user: number | null;
  p_pov: number | null;
}
export type TravellerPovHeldResult = boolean | null;

/** traveller_povs(p_user int4) RETURNS TABLE (pov_id int2) */
export interface TravellerPovsArgs {
  p_user: number | null;
}
export interface TravellerPovsRow {
  pov_id: number | null;
}

/** traveller_release_on(p_user int4, p_day int4) RETURNS int2 */
export interface TravellerReleaseOnArgs {
  p_user: number | null;
  p_day: number | null;
}
export type TravellerReleaseOnResult = number | null;

/** traveller_write(p_user int4, p_touched int4[]) RETURNS void */
export interface TravellerWriteArgs {
  p_user: number | null;
  p_touched: number[] | null;
}
export type TravellerWriteResult = void;

/** travellers_all() RETURNS int4[] */
export type TravellersAllArgs = Record<string, never>;
export type TravellersAllResult = number[] | null;

/** travellers_reached(p_places int4[], p_works int4[]) RETURNS int4[] */
export interface TravellersReachedArgs {
  p_places: number[] | null;
  p_works: number[] | null;
}
export type TravellersReachedResult = number[] | null;

/** trip_ground(p_user int4, p_days int4range, p_on int4) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, view_region_id int4) */
export interface TripGroundArgs {
  p_user: number | null;
  p_days: string | null;
  p_on: number | null;
}
export interface TripGroundRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  view_region_id: number | null;
}

/** trip_leaves_then(p_place int4, p_days int4range, p_rel int2, p_pov int2, p_day int4) RETURNS TABLE (region_id int4, closed bool) */
export interface TripLeavesThenArgs {
  p_place: number | null;
  p_days: string | null;
  p_rel: number | null;
  p_pov: number | null;
  p_day: number | null;
}
export interface TripLeavesThenRow {
  region_id: number | null;
  closed: boolean | null;
}

/** trip_picker(p_user int4, p_key int4, p_days int4range) RETURNS TABLE (place_id int4, kind_id int4, ticked bool, ticked_then bool) */
export interface TripPickerArgs {
  p_user: number | null;
  p_key: number | null;
  p_days: string | null;
}
export interface TripPickerRow {
  place_id: number | null;
  kind_id: number | null;
  ticked: boolean | null;
  ticked_then: boolean | null;
}

/** unfold_fault(tbl text, id int4) RETURNS text */
export interface UnfoldFaultArgs {
  tbl: string | null;
  id: number | null;
}
export type UnfoldFaultResult = string | null;

/** unit_subtree(unit int4) RETURNS SETOF int4 */
export interface UnitSubtreeArgs {
  unit: number | null;
}
export type UnitSubtreeRow = number | null;

/** untypeset(t text) RETURNS text */
export interface UntypesetArgs {
  t: string | null;
}
export type UntypesetResult = string | null;

/** utc_day(t timestamptz) RETURNS int4 */
export interface UtcDayArgs {
  t: Date | null;
}
export type UtcDayResult = number | null;

/** validate_multipolygon(geom geometry) RETURNS geometry */
export interface ValidateMultipolygonArgs {
  geom: string | null;
}
export type ValidateMultipolygonResult = string | null;

/** version_answers_a_proposal(c gate_statement, v claim_versions) RETURNS bool */
export interface VersionAnswersAProposalArgs {
  c: string | null;
  v: string | null;
}
export type VersionAnswersAProposalResult = boolean | null;

/** version_ends_first_listing(v claim_versions, record int4, kind int2) RETURNS bool */
export interface VersionEndsFirstListingArgs {
  v: string | null;
  record: number | null;
  kind: number | null;
}
export type VersionEndsFirstListingResult = boolean | null;

/** version_ends_offer(c gate_statement, v claim_versions, days int4range) RETURNS bool */
export interface VersionEndsOfferArgs {
  c: string | null;
  v: string | null;
  days: string | null;
}
export type VersionEndsOfferResult = boolean | null;

/** version_hold(c gate_statement, v claim_versions) RETURNS (OUT held bool, OUT passed_as text) */
export interface VersionHoldArgs {
  c: string | null;
  v: string | null;
}
export interface VersionHoldRow {
  held: boolean | null;
  passed_as: string | null;
}

/** version_passes_as(c gate_statement, v claim_versions) RETURNS text */
export interface VersionPassesAsArgs {
  c: string | null;
  v: string | null;
}
export type VersionPassesAsResult = string | null;

/** version_person_fault(c gate_statement, v claim_versions) RETURNS text */
export interface VersionPersonFaultArgs {
  c: string | null;
  v: string | null;
}
export type VersionPersonFaultResult = string | null;

/** version_point_passes(c gate_statement, v claim_versions) RETURNS text */
export interface VersionPointPassesArgs {
  c: string | null;
  v: string | null;
}
export type VersionPointPassesResult = string | null;

/** version_relates_itself(c gate_statement, v claim_versions) RETURNS bool */
export interface VersionRelatesItselfArgs {
  c: string | null;
  v: string | null;
}
export type VersionRelatesItselfResult = boolean | null;

/** version_said(v claim_versions) RETURNS version_said_row */
export interface VersionSaidArgs {
  v: string | null;
}
export type VersionSaidResult = string | null;

/** version_said_before(v claim_versions, picture bool) RETURNS TABLE (refused_again bool, restated bool, stands bool) */
export interface VersionSaidBeforeArgs {
  v: string | null;
  picture: boolean | null;
}
export interface VersionSaidBeforeRow {
  refused_again: boolean | null;
  restated: boolean | null;
  stands: boolean | null;
}

/** version_speaker_fault(c gate_statement, v claim_versions) RETURNS text */
export interface VersionSpeakerFaultArgs {
  c: string | null;
  v: string | null;
}
export type VersionSpeakerFaultResult = string | null;

/** version_unedited(n claim_versions, o claim_versions) RETURNS bool */
export interface VersionUneditedArgs {
  n: string | null;
  o: string | null;
}
export type VersionUneditedResult = boolean | null;

/** version_value_fault(c gate_statement, v claim_versions) RETURNS text */
export interface VersionValueFaultArgs {
  c: string | null;
  v: string | null;
}
export type VersionValueFaultResult = string | null;

/** version_word_passes(c gate_statement, v claim_versions, was claim_versions) RETURNS text */
export interface VersionWordPassesArgs {
  c: string | null;
  v: string | null;
  was: string | null;
}
export type VersionWordPassesResult = string | null;

/** view_canon_pairs(ids int4[]) RETURNS TABLE (region_id int4, place_id int4, cause text, days int4multirange, listing text) */
export interface ViewCanonPairsArgs {
  ids: number[] | null;
}
export interface ViewCanonPairsRow {
  region_id: number | null;
  place_id: number | null;
  cause: string | null;
  days: string | null;
  listing: string | null;
}

/** view_counts(world_view int4, parent int4, on_days int4range) RETURNS TABLE (region_id int4, kind_id int4, places int4) */
export interface ViewCountsArgs {
  world_view: number | null;
  parent?: number | null;
  on_days?: string | null;
}
export interface ViewCountsRow {
  region_id: number | null;
  kind_id: number | null;
  places: number | null;
}

/** view_coverage_gaps(world_view int4) RETURNS TABLE (provider_id int2, provider_key varchar, name varchar, dismissed bool) */
export interface ViewCoverageGapsArgs {
  world_view: number | null;
}
export interface ViewCoverageGapsRow {
  provider_id: number | null;
  provider_key: string | null;
  name: string | null;
  dismissed: boolean | null;
}

/** view_cut_members(r int2, day int4) RETURNS TABLE (region_id int4, g geometry, og_id int4, cut_unit int4, canon_external_id text, provider_id int2, provider_key text, clip_external_id text, drawn bool, g_m2 float8) */
export interface ViewCutMembersArgs {
  r: number | null;
  day: number | null;
}
export interface ViewCutMembersRow {
  region_id: number | null;
  g: string | null;
  og_id: number | null;
  cut_unit: number | null;
  canon_external_id: string | null;
  provider_id: number | null;
  provider_key: string | null;
  clip_external_id: string | null;
  drawn: boolean | null;
  g_m2: number | null;
}

/** view_ground_pairs(ids int4[]) RETURNS TABLE (region_id int4, place_id int4, cause text, days int4multirange, listing text) */
export interface ViewGroundPairsArgs {
  ids: number[] | null;
}
export interface ViewGroundPairsRow {
  region_id: number | null;
  place_id: number | null;
  cause: string | null;
  days: string | null;
  listing: string | null;
}

/** view_paint(p_user int4, world_view int4, p_pov int2, region int4) RETURNS TABLE (region_id int4, paint text, access text, k int4, n int4) */
export interface ViewPaintArgs {
  p_user: number | null;
  world_view: number | null;
  p_pov?: number | null;
  region?: number | null;
}
export interface ViewPaintRow {
  region_id: number | null;
  paint: string | null;
  access: string | null;
  k: number | null;
  n: number | null;
}

/** view_regions_lacking_ground(world_view int4) RETURNS SETOF int4 */
export interface ViewRegionsLackingGroundArgs {
  world_view: number | null;
}
export type ViewRegionsLackingGroundRow = number | null;

/** view_said_pairs(ids int4[]) RETURNS TABLE (region_id int4, place_id int4, cause text, days int4multirange, listing text) */
export interface ViewSaidPairsArgs {
  ids: number[] | null;
}
export interface ViewSaidPairsRow {
  region_id: number | null;
  place_id: number | null;
  cause: string | null;
  days: string | null;
  listing: string | null;
}

/** view_statements(ids int4[]) RETURNS TABLE (place_id int4, region_id int4, cause text, days int4multirange) */
export interface ViewStatementsArgs {
  ids?: number[] | null;
}
export interface ViewStatementsRow {
  place_id: number | null;
  region_id: number | null;
  cause: string | null;
  days: string | null;
}

/** view_tile_for(p_user int4, z int4, x int4, y int4, query_params json) RETURNS bytea */
export interface ViewTileForArgs {
  p_user: number | null;
  z: number | null;
  x: number | null;
  y: number | null;
  query_params?: unknown | null;
}
export type ViewTileForResult = Buffer | null;

/** visit_country_fits(p_country int2, p_pov int2, p_release int2) RETURNS void */
export interface VisitCountryFitsArgs {
  p_country: number | null;
  p_pov: number | null;
  p_release: number | null;
}
export type VisitCountryFitsResult = void;

/** visit_country_ground(p_user int4, p_rel int2, p_day int4, p_ticks int4[]) RETURNS TABLE (visit_id int4, region_id int4, state text, trip_days int4range) */
export interface VisitCountryGroundArgs {
  p_user: number | null;
  p_rel: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface VisitCountryGroundRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  trip_days: string | null;
}

/** visit_ground(p_user int4, p_pov int2) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, own_point geometry, own_radius_m int4, view_region_id int4) */
export interface VisitGroundArgs {
  p_user: number | null;
  p_pov?: number | null;
}
export interface VisitGroundRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  own_point: string | null;
  own_radius_m: number | null;
  view_region_id: number | null;
}

/** visit_ground_of(p_user int4, p_rel int2, p_pov int2, p_day int4, p_ticks int4[]) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, own_point geometry, own_radius_m int4, view_region_id int4, trip_days int4range) */
export interface VisitGroundOfArgs {
  p_user: number | null;
  p_rel: number | null;
  p_pov: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface VisitGroundOfRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  own_point: string | null;
  own_radius_m: number | null;
  view_region_id: number | null;
  trip_days: string | null;
}

/** visit_ground_on(p_user int4, p_day int4, p_pov int2) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, own_point geometry, own_radius_m int4, view_region_id int4) */
export interface VisitGroundOnArgs {
  p_user: number | null;
  p_day: number | null;
  p_pov?: number | null;
}
export interface VisitGroundOnRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  own_point: string | null;
  own_radius_m: number | null;
  view_region_id: number | null;
}

/** visit_groups(p_user int4, p_visits int4[]) RETURNS TABLE (id int4, visit_ids int4[], place_id int4, work_id int4, seen_work_id int4) */
export interface VisitGroupsArgs {
  p_user: number | null;
  p_visits: number[] | null;
}
export interface VisitGroupsRow {
  id: number | null;
  visit_ids: number[] | null;
  place_id: number | null;
  work_id: number | null;
  seen_work_id: number | null;
}

/** visit_merge(ids int4[]) RETURNS TABLE (notes text, rating int2, marked_at timestamptz) */
export interface VisitMergeArgs {
  ids: number[] | null;
}
export interface VisitMergeRow {
  notes: string | null;
  rating: number | null;
  marked_at: Date | null;
}

/** visit_paint(p_user int4, p_pov int2) RETURNS TABLE (region_id int4, paint text) */
export interface VisitPaintArgs {
  p_user: number | null;
  p_pov?: number | null;
}
export interface VisitPaintRow {
  region_id: number | null;
  paint: string | null;
}

/** visit_paint_of(p_user int4, p_rel int2, p_pov int2, p_regions int4[], p_days int4range, p_day int4) RETURNS TABLE (region_id int4, paint text) */
export interface VisitPaintOfArgs {
  p_user: number | null;
  p_rel: number | null;
  p_pov: number | null;
  p_regions: number[] | null;
  p_days: string | null;
  p_day: number | null;
}
export interface VisitPaintOfRow {
  region_id: number | null;
  paint: string | null;
}

/** visit_paint_on(p_user int4, p_day int4, p_pov int2) RETURNS TABLE (region_id int4, paint text) */
export interface VisitPaintOnArgs {
  p_user: number | null;
  p_day: number | null;
  p_pov?: number | null;
}
export interface VisitPaintOnRow {
  region_id: number | null;
  paint: string | null;
}

/** visit_place_fits(p_place int4) RETURNS void */
export interface VisitPlaceFitsArgs {
  p_place: number | null;
}
export type VisitPlaceFitsResult = void;

/** visit_place_ground(p_user int4, p_rel int2, p_pov int2, p_day int4, p_ticks int4[]) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, trip_days int4range) */
export interface VisitPlaceGroundArgs {
  p_user: number | null;
  p_rel: number | null;
  p_pov: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface VisitPlaceGroundRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  trip_days: string | null;
}

/** visit_region_fits(p_key int4, p_user int4) RETURNS void */
export interface VisitRegionFitsArgs {
  p_key: number | null;
  p_user: number | null;
}
export type VisitRegionFitsResult = void;

/** visit_tick_ground(p_user int4, p_rel int2, p_pov int2, p_day int4, p_ticks int4[]) RETURNS TABLE (visit_id int4, region_id int4, state text, place_id int4, own_point geometry, own_radius_m int4, view_region_id int4, trip_days int4range) */
export interface VisitTickGroundArgs {
  p_user: number | null;
  p_rel: number | null;
  p_pov: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface VisitTickGroundRow {
  visit_id: number | null;
  region_id: number | null;
  state: string | null;
  place_id: number | null;
  own_point: string | null;
  own_radius_m: number | null;
  view_region_id: number | null;
  trip_days: string | null;
}

/** visit_trip_misfit(p_visit int4, p_days int4range, p_at_place int4) RETURNS text */
export interface VisitTripMisfitArgs {
  p_visit: number | null;
  p_days: string | null;
  p_at_place: number | null;
}
export type VisitTripMisfitResult = string | null;

/** visit_trip_places(p_user int4, p_day int4, p_ticks int4[]) RETURNS TABLE (id int4, days int4range, dated bool, place_id int4, asked bool, trip_days int4range) */
export interface VisitTripPlacesArgs {
  p_user: number | null;
  p_day: number | null;
  p_ticks: number[] | null;
}
export interface VisitTripPlacesRow {
  id: number | null;
  days: string | null;
  dated: boolean | null;
  place_id: number | null;
  asked: boolean | null;
  trip_days: string | null;
}

/** visit_trips_of(p_user int4, p_ticks int4[]) RETURNS TABLE (id int4, days int4range, at_place int4, place_id int4, work_id int4, country_id int2, country_pov_id int2, country_release_id int2) */
export interface VisitTripsOfArgs {
  p_user: number | null;
  p_ticks: number[] | null;
}
export interface VisitTripsOfRow {
  id: number | null;
  days: string | null;
  at_place: number | null;
  place_id: number | null;
  work_id: number | null;
  country_id: number | null;
  country_pov_id: number | null;
  country_release_id: number | null;
}

/** walk_progress(p_user int4, p_route int4) RETURNS TABLE (section_id int4, length_km numeric, walked_km numeric, walked_full bool) */
export interface WalkProgressArgs {
  p_user: number | null;
  p_route: number | null;
}
export interface WalkProgressRow {
  section_id: number | null;
  length_km: string | null;
  walked_km: string | null;
  walked_full: boolean | null;
}

/** walked_of(p_user int4) RETURNS TABLE (stretch_id int4) */
export interface WalkedOfArgs {
  p_user: number | null;
}
export interface WalkedOfRow {
  stretch_id: number | null;
}

/** walked_stretches(p_user int4) RETURNS TABLE (stretch_id int4) */
export interface WalkedStretchesArgs {
  p_user: number | null;
}
export interface WalkedStretchesRow {
  stretch_id: number | null;
}

/** where_ground(p_places int4[], p_keys int4[], p_points geometry[], p_radii int4[], p_rel int2) RETURNS SETOF where_brick */
export interface WhereGroundArgs {
  p_places: number[] | null;
  p_keys: number[] | null;
  p_points: string[] | null;
  p_radii: number[] | null;
  p_rel: number | null;
}
export type WhereGroundRow = string | null;

/** where_to_see(p_place int4) RETURNS TABLE (region_key_id int4, place_id int4, role text, months text) */
export interface WhereToSeeArgs {
  p_place: number | null;
}
export interface WhereToSeeRow {
  region_key_id: number | null;
  place_id: number | null;
  role: string | null;
  months: string | null;
}

/** wheres_within(p_ground where_brick[], p_in int4[], p_country text, p_pov int2, p_rel int2) RETURNS TABLE (w int4) */
export interface WheresWithinArgs {
  p_ground: string | null;
  p_in: number[] | null;
  p_country: string | null;
  p_pov: number | null;
  p_rel: number | null;
}
export interface WheresWithinRow {
  w: number | null;
}

/** whole_depth() RETURNS int4 */
export type WholeDepthArgs = Record<string, never>;
export type WholeDepthResult = number | null;

/** whole_leaves_out_of_step() RETURNS TABLE (whole_id int4, leaf_id int4, stored bool, derived bool) */
export type WholeLeavesOutOfStepArgs = Record<string, never>;
export interface WholeLeavesOutOfStepRow {
  whole_id: number | null;
  leaf_id: number | null;
  stored: boolean | null;
  derived: boolean | null;
}

/** whole_progress(p_user int4, whole int4, d int4) RETURNS TABLE (k int4, n int4, whole_ticked bool) */
export interface WholeProgressArgs {
  p_user: number | null;
  whole: number | null;
  d?: number | null;
}
export interface WholeProgressRow {
  k: number | null;
  n: number | null;
  whole_ticked: boolean | null;
}

/** whole_span_m() RETURNS float8 */
export type WholeSpanMArgs = Record<string, never>;
export type WholeSpanMResult = number | null;

/** whole_walk(wholes int4[], edges part_edge[]) RETURNS TABLE (whole_id int4, leaf_id int4, depth int2, leaf_days int4multirange) */
export interface WholeWalkArgs {
  wholes: number[] | null;
  edges: string | null;
}
export interface WholeWalkRow {
  whole_id: number | null;
  leaf_id: number | null;
  depth: number | null;
  leaf_days: string | null;
}

/** window_vertices() RETURNS int8 */
export type WindowVerticesArgs = Record<string, never>;
export type WindowVerticesResult = string | null;

/** within_candidates(s int4[], today int4) RETURNS TABLE (i int4, o int4, basis text) */
export interface WithinCandidatesArgs {
  s: number[] | null;
  today: number | null;
}
export interface WithinCandidatesRow {
  i: number | null;
  o: number | null;
  basis: string | null;
}

/** within_pairs(s int4[], today int4) RETURNS TABLE (inner_id int4, outer_id int4, basis text) */
export interface WithinPairsArgs {
  s: number[] | null;
  today: number | null;
}
export interface WithinPairsRow {
  inner_id: number | null;
  outer_id: number | null;
  basis: string | null;
}

/** work_feed_places(p_map int2, p_work int4) RETURNS TABLE (place_id int4) */
export interface WorkFeedPlacesArgs {
  p_map: number | null;
  p_work: number | null;
}
export interface WorkFeedPlacesRow {
  place_id: number | null;
}
