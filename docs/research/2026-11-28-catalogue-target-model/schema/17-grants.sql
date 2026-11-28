-- =============================================================================================
-- 17. The roles and their grants. What only settle writes (the derived tables, the caches on places and works, the dirty
--     set's drain) is held by the grants below: the application's role (tyr_app) reads every table, writes the inputs,
--     appends to the histories, and executes no settle function but the entry points its jobs call; the settle functions
--     run as tyr_settle, which no login role is granted. The schema's owner, who loads this file and can take any role,
--     is outside the grants. The triggers are in the files of the functions they fire (model.sql).
-- =============================================================================================

-- ---- the roles and their grants ---------------------------------------------------------------------
-- Three roles, none of which logs in. tyr_tiles is the tile server's: it reads what the tiles draw and executes no
-- settle function. tyr_app is the application's: the deployment's login role is made a member of it. It reads every
-- table and executes every function but the definers closed to it below: a function that runs with its caller's
-- rights adds none, and the CHECKs, defaults, generated columns, views and triggers its writes run call them. What it
-- writes goes by the table's class:
--   - an input, every table not named below: any row;
--   - a view's region: its row and every column but its outline and what the triggers derive from the outline
--     (geom_area_km2, anchor_point, focus_bbox), so an outline is written by compute_region_outlines() alone and
--     cleared by derive_view() alone;
--   - a derived table (the list below): nothing. Its writers are the definers, and a cascade by a key, which runs as
--     the table's owner, takes what hangs on a deleted row;
--   - the dirty set: nothing. Its triggers mark through mark_places(), mark_works(), mark_views() and mark_maps(), definers open to
--     it, so a mark it took is settle_at_commit's alone to drain;
--   - a place or a work: its row and its fold (merged_into_id); every other column is a cache settle writes, so no list
--     of them is kept;
--   - a history (curation_log, identifier_moves, data_assertion_acceptances): a new row, and an undo's own columns;
--   - a pair of outlines' measure (outline_agreements): nothing. Its one writer is record_outline_measure(), a definer
--     open to it, so a measure is the pair reader's number and never one a session computed.
-- tyr_settle owns the functions that write the derived tables, which run as it (SECURITY DEFINER, search_path
-- pinned), the role a guard reads as settle's (current_user = 'tyr_settle'): it writes the derived tables, the marks, the caches and the outline it
-- clears, and the ticks a merge or a view's deletion moves (move_key_ticks(), move_tick()), and reads only the inputs those functions read; nothing of the accounts. A definer function's EXECUTE is the
-- right to write what it writes, so tyr_app holds it only on the entry points its jobs call and the marks its triggers
-- take (open below): a session cannot derive a view, place a place, cut a brick or settle, nor name settle_at_commit
-- in a trigger of its own. The schema's owner, who loads this file, is outside every grant. Run after every function
-- and table above exists, and again on a reload, since CREATE OR REPLACE resets a function to SECURITY INVOKER; each
-- run states the grants whole.
-- the roles, made where the cluster lacks them
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_settle') THEN
    CREATE ROLE tyr_settle NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_app') THEN
    CREATE ROLE tyr_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_tiles') THEN
    CREATE ROLE tyr_tiles NOLOGIN;
  END IF;
  -- the role whose members' sessions may state today (today_day()): a test suite's, never the application's
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_clock') THEN
    CREATE ROLE tyr_clock NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO tyr_app, tyr_settle, tyr_tiles;
-- the functions the loader creates after these grants (the tile functions below, a later migration's) are the
-- roles' as these are; a definer among them is closed by its line in the list below
ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO tyr_app, tyr_settle, tyr_tiles;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM tyr_app, tyr_settle, tyr_tiles;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO tyr_app, tyr_settle;
-- tables: the model's own (an extension's, as PostGIS's spatial_ref_sys, is not), by class; a traveller's stored state is a
-- derived table (§ 10), which its derivation writes as tyr_settle
DO $$
DECLARE
  t regclass;
  -- the derived tables: a table made derived is one more name here, and its writer one more on the definer list
  derived regclass[] := ARRAY['memberships', 'world_heritage_inscriptions', 'whole_leaves', 'part_cycles', 'views_asks', 'place_bricks', 'place_canon',
                              'place_view_regions', 'placement_asks', 'lies_within', 'work_venues', 'region_bricks',
                              'region_canon', 'canon_region_bricks', 'shapes', 'shape_pieces', 'region_sets_due', 'tile_bumps', 'settle_later', 'views_due', 'canon_leaf_edges', 'bricks',
                              'brick_pieces', 'node_subjects', 'questions_due', 'canon_epoch', 'traveller_state',
                              'node_listings', 'node_compositions', 'traveller_bases', 'traveller_basis_stretches',
                              'traveller_ticks', 'traveller_reach', 'traveller_ground', 'traveller_paint',
                              'traveller_ground_pov', 'traveller_paint_pov', 'traveller_marks', 'traveller_seen', 'traveller_seen_ground',
                              'traveller_walked']::regclass[];
  -- the tables tyr_app writes in part or not at all, granted after the loop
  narrowed regclass[] := ARRAY['dirty_places', 'dirty_works', 'dirty_views', 'dirty_maps', 'dirty_representatives', 'settle_due', 'places', 'works',
                               'curation_log', 'identifier_moves', 'data_assertion_acceptances', 'regions', 'claim_versions',
                               'outline_agreements']::regclass[];
BEGIN
  FOR t IN SELECT c.oid::regclass FROM pg_class c
            WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
              AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('GRANT SELECT ON %s TO tyr_app', t);
    IF t = ANY (derived) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON %s TO tyr_settle', t);
    ELSIF (SELECT c.relkind FROM pg_class c WHERE c.oid = t) IN ('r', 'p') AND NOT t = ANY (narrowed) THEN
      EXECUTE format('GRANT INSERT, UPDATE, DELETE ON %s TO tyr_app', t);
    END IF;
  END LOOP;
END $$;
GRANT INSERT (merged_into_id), UPDATE (merged_into_id), DELETE ON places, works TO tyr_app;
GRANT INSERT, UPDATE (undone_seen_at) ON curation_log TO tyr_app;
GRANT INSERT, UPDATE (undone_at, undone_by) ON identifier_moves TO tyr_app;
GRANT INSERT ON data_assertion_acceptances TO tyr_app;
-- the columns of a version and of a region the application writes, read from the catalogue so a column added is
-- granted with its table
DO $$
DECLARE
  -- a version's columns the application writes: all but its retraction, whose one writer is claim_versions_supersede()
  version_cols text := (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) FROM pg_attribute a
                         WHERE a.attrelid = 'claim_versions'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
                           AND a.attname NOT IN ('retracted_at', 'retracted_run_id', 'retracted_by'));
  -- a region's columns the application writes: all but the outline and what its triggers derive from it
  region_cols text := (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) FROM pg_attribute a
                        WHERE a.attrelid = 'regions'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
                          AND a.attname NOT IN ('geom', 'geom_area_km2', 'anchor_point', 'focus_bbox', 'ground_epoch'));
BEGIN
  EXECUTE format('GRANT INSERT (%s), UPDATE (%s), DELETE ON regions TO tyr_app', region_cols, region_cols);
  EXECUTE format('GRANT INSERT (%s), UPDATE (%s) ON claim_versions TO tyr_app', version_cols, version_cols);
END $$;
-- tyr_settle's inputs, read by the settle functions and the readers they call; the marks it takes and the caches,
-- the outline it clears and the view's release it writes; the tables it analyzes after writing them in bulk
GRANT SELECT ON administrative_divisions, attributions, canon_correspondence, canon_cut_pieces, canon_region_releases,
                canon_regions, canon_release_editions, canon_releases, canon_rule_donors, canon_rules, claim_versions, claims, countries,
                eligible_versions, fields, kinds, membership_fame, own_geometries, points_of_view, records, region_keys, region_members,
                regions, shown_claims, sources, world_views, maps, map_terms, map_nodes, map_node_terms, map_edges,
                map_feeds, map_feed_kinds, map_values, map_tree, own_items, map_representatives, cast_groups TO tyr_settle;
GRANT SELECT, INSERT, UPDATE, DELETE ON dirty_places, dirty_works, dirty_views, dirty_maps, dirty_representatives, settle_due TO tyr_settle;
GRANT SELECT, UPDATE ON places, works TO tyr_settle;
GRANT SELECT, UPDATE (role) ON identifiers TO tyr_settle;
-- the questions settle() reads a put-back from and marks due or moot (settle_memberships(), questions_due), and the
-- pairs of outlines measured, which it marks no more; a pair's measure, recorded once by record_outline_measure() and
-- never rewritten
GRANT SELECT ON questions TO tyr_settle;
-- a traveller's visits and what hangs on them, which the derivation of a traveller's stored state reads, the moves and
-- ties it reads a tick's survivor through, and of the accounts only whether a traveller still has one
GRANT SELECT ON visits, visit_trips, visit_answers, visit_walks, identifier_moves, place_work_ties, live_visits, visited_places
                TO tyr_settle;
GRANT SELECT (id) ON users TO tyr_settle;
-- the ticks a region's merge or a view's deletion moves (move_key_ticks(), move_tick(): a rare event's statements, settle's own, so they
-- mark their travellers rather than derive them), with what a fold carries along (fold_visit())
GRANT UPDATE, DELETE ON visits, visit_trips, visit_answers, visit_walks TO tyr_settle;
GRANT SELECT, UPDATE (visit_id) ON suggestions TO tyr_settle;
GRANT SELECT, INSERT ON outline_agreements TO tyr_settle;
GRANT UPDATE (derived, state) ON canon_releases TO tyr_settle;
-- the views re-keyed off a withdrawn mirror (release_goes_live())
GRANT UPDATE (canon_external_id, clip_external_id) ON region_members TO tyr_settle;
GRANT UPDATE (geom, ground_epoch) ON regions TO tyr_settle;
GRANT UPDATE (retracted_at, retracted_run_id, retracted_by) ON claim_versions TO tyr_settle;
GRANT UPDATE (derived_release_id, tile_version) ON world_views TO tyr_settle;
GRANT MAINTAIN ON places, identifiers, records, claims, claim_versions, canon_region_releases, canon_rules,
                  canon_rule_donors, canon_cut_pieces, attributions, administrative_divisions TO tyr_settle;
-- Martin's (tyr_tiles, its login role a member): the tables the tile functions (§ 19) read, and nothing it can write
GRANT SELECT ON administrative_divisions, regions, world_views, canon_releases, canon_regions, canon_region_releases, shapes,
                shape_pieces, canon_leaf_edges TO tyr_tiles;
-- functions: every one of the model's to both roles, then the definers, each owned by tyr_settle and closed to
-- tyr_app unless it is an entry point a job calls (take_due_questions and record_outline_measure for the opener, seed_bricks after a base-layer load,
-- derive_release after a release's import, build_canon_shapes after its derivation, compute_region_outlines when an
-- admin computes a view's outlines, draw_region_sets after a region write, settle_later_batch after a register change, settle_traveller for the
-- background pass and release_shapes_unread once it is done) or a mark a trigger of its writes takes, or a function the application's own writes call does
-- (reach_travellers: the day's job, a view's deletion and a key's landing mark the travellers they move; traveller_write:
-- a traveller's own statement derives their rows; move_key_ticks, move_tick: a merge and a view's deletion move ticks)
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO tyr_app, tyr_settle, tyr_tiles;
DO $$
DECLARE
  f record;
BEGIN
  -- the definers: one (name, open to tyr_app) row per function that runs as tyr_settle; a writer of a derived
  -- table, the marks or a cache is one more row here
  FOR f IN SELECT p.oid::regprocedure AS fn, d.open
             FROM (VALUES ('settle', false), ('settle_works', false), ('place_places', false), ('add_brick', false), ('add_cut_bricks', false),
                          ('settle_scope', false), ('settle_parts', false), ('settle_cached_columns', false),
                          ('settle_wholes', false), ('settle_memberships', false), ('settle_crowding', false),
                          ('settle_lies_within', false),
                          ('place_places_read', false), ('place_places_bricks', false), ('place_places_leaves', false),
                          ('place_places_reach', false), ('place_places_nearest', false), ('place_places_placements', false),
                          ('place_places_view_named', false), ('place_places_countries', false),
                          ('place_places_country_regions', false), ('place_places_border', false),
                          ('place_places_unread', false), ('place_places_wholes', false), ('derive_view_scope', false),
                          ('derive_view_members', false), ('derive_view_cuts', false), ('derive_view_holdings', false),
                          ('derive_view_hold', false), ('derive_view_leaves', false), ('derive_view_store', false),
                          ('derive_view_changes', false), ('derive_view_outlines', false), ('derive_release_holds', false),
                          ('derive_release_overlaps', false), ('derive_release_shared', false), ('derive_release_areas', false),
                          ('derive_area_cut', false), ('derive_area_land', false), ('derive_release_lines', false),
                          ('derive_release_cut_pieces', false), ('release_replaces', false), ('release_goes_live', false),
                          ('derive_view', false), ('derive_view_pairs', false), ('build_canon_shapes', true), ('shape_pieces_follow', false),
                          ('release_shapes_unread', true),
                          ('compute_region_outlines', true),
                          ('settle_at_commit', false), ('queue_region_set', false), ('draw_regions', false), ('region_rungs', false), ('draw_region_sets', true), ('derive_view_due', true),
                          ('bump_region_tile_version', false), ('bump_shape_tile_version', false), ('bump_tile_version', false), ('mark_register', false), ('settle_later_batch', true), ('settle_nodes', false),
                          ('settle_work_tables', false), ('settle_place_columns', false), ('settle_place_shape', false),
                          ('settle_place_drawings', false), ('settle_pick', false), ('settle_views_asks', false),
                          ('membership_rows', false), ('membership_statements', false), ('settle_world_heritage', false),
                          ('settle_crowding_pins', false), ('settle_crowding_rivals', false), ('settle_crowding_count', false),
                          ('settle_work_venues', false), ('settle_dirty_views', false), ('settle_node_dates', false),
                          ('settle_node_lists', false),
                          ('seed_bricks', true), ('derive_release', true), ('draw_divisions', true), ('mark_places', true),
                          ('mark_works', true), ('mark_views', true), ('mark_maps', true), ('follow_statistics', true), ('map_representatives_check', true),
                          ('claim_versions_supersede', false), ('map_questions', false),
                          ('map_value_questions', false), ('map_node_term_questions', false),
                          ('take_due_questions', true), ('record_outline_measure', true),
                          ('traveller_drop_rows', false), ('traveller_state_erased', false), ('traveller_basis_today', false),
                          ('traveller_derive_ticks', false), ('traveller_derive_ground', false), ('traveller_derive_paint', false),
                          ('traveller_derive_paint_povs', false),
                          ('traveller_derive', false), ('rederive_traveller', false), ('reach_travellers', true),
                          ('settle_traveller', true), ('move_tick', true), ('move_key_ticks', true),
                          ('traveller_write', true), ('follow_travellers', false),
                          ('follow_identifiers', false),
                          ('follow_region_keys', false), ('releases_move_epoch', false),
                          ('traveller_derive_povs', false), ('povs_move', false), ('traveller_derive_seen', false),
                          ('traveller_derive_walked', false)) d(name, open)
             JOIN pg_proc p ON p.proname = d.name AND p.pronamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tyr_settle', f.fn);
    EXECUTE format('ALTER FUNCTION %s SECURITY DEFINER SET search_path = public, pg_temp', f.fn);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM tyr_tiles', f.fn);
    IF NOT f.open THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM tyr_app', f.fn);
    END IF;
  END LOOP;
END $$;