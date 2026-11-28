-- =============================================================================================
-- 0. Extensions and types
-- =============================================================================================
-- pg_restore evaluates a CHECK, an index's expression or predicate, a default, a generated column and a trigger's
-- condition with an empty search_path, where an unqualified name of the model or of an extension is not found and the
-- restore stops. So a function they reach, itself or through what it calls, names the model's functions, tables and
-- types as public.x, or carries SET search_path = public, pg_temp where a callee looks something up by the path
-- (immutable_unaccent()); a SET is never the first choice, since it stops a SQL function being inlined. And such an
-- expression compares an extension's type (geometry) only through a named operator, OPERATOR(public.=): a restore
-- prints IS DISTINCT FROM and NULLIF without the operator's schema, and finds none.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE EXTENSION IF NOT EXISTS unaccent;

-- btree_gist: the temporal key of region_members (WITHOUT OVERLAPS) and the index of claim_versions' single-valued
-- periods (§ 8) compare an id, a key or a field with = beside the period's &&.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- plpgsql_check_pragma(): what the static checker (plpgsql_check) is told of a work table, a temporary table one
-- function makes and others read, which it cannot see: each function that reads one states its shape by the table's
-- row type (PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)')). Where the checker is installed the
-- call is its own; elsewhere it is this function of the same signature, which does nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'plpgsql_check') THEN
    CREATE EXTENSION IF NOT EXISTS plpgsql_check;
  ELSIF to_regprocedure('plpgsql_check_pragma(text[])') IS NULL THEN
    CREATE FUNCTION plpgsql_check_pragma(VARIADIC args text[]) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';
  END IF;
END $$;

-- A function this file creates is executable by the roles § 17 grants it to, never by PUBLIC: a definer
-- function runs with its owner's rights, so EXECUTE on it is the right to write what it writes. The extensions
-- above keep PUBLIC's EXECUTE on their own functions (ST_Intersects, similarity, unaccent), as every role needs them.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- The three ENUMs kept from origin/main (no new one). A DO block, because CREATE TYPE has no
-- IF NOT EXISTS: the file is re-applied to a database that already holds them.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE user_role AS ENUM ('user', 'curator', 'admin');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auth_provider') THEN
        CREATE TYPE auth_provider AS ENUM ('local', 'google', 'apple');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'maps_app') THEN
        CREATE TYPE maps_app AS ENUM ('device', 'osm', 'google');
    END IF;
END $$;



-- =============================================================================================
-- Advisory locks. Every transaction-level advisory lock is taken in a space lock_space() declares, and in no other key
-- (a catalogue case holds every function body to that): a lock with a key (a map, a view, a kind) is
-- pg_advisory_xact_lock(lock_space(name), key), the lock of a single thing (the admins, a release's derivation) is
-- pg_advisory_xact_lock(lock_space(name)), which PostgreSQL keeps apart from every pair. No space is a name's hash or
-- an issue's number, so no two locks share a key. Each lock is taken where it is needed, named for its space there;
-- map_lock() is a function of its own because every check of a map's structure also asks READ COMMITTED.
-- A place's derived rows (place_canon, place_bricks) are written under the place's row lock (FOR NO KEY UPDATE, in id
-- order): settle locks the places it settles (settle_scope()), and a release's derivation every place for its
-- placement step (derive_release()), so the two meet on a place's rows only, never wait on anything else of each
-- other, and a curator waits for a release's derivation only on a place it is placing. The views' pairs
-- (place_view_regions) read the views' holdings, which a views' derivation rewrites without locking the places, and a
-- settle writes them for the places it settles: the placement (a single thing, 'placement') orders those two, held
-- alone by the views' derivation (refresh_world_view_ground(), before any view's lock) and shared by settle before its
-- places' rows (settle_scope()), so a settle that started first commits first and one that starts waits for the
-- derivation's commit, and a settle never holds a row or a kind while it waits on the placement. A release's
-- derivation writes no pair and takes no placement, so neither an admin's save nor a settle elsewhere waits on it. One
-- order holds in every transaction: a release's derivation, then the placement and the views in id order, then the
-- places' rows in id order, then the crowded kinds in kind order. Neither a duplicate pair nor a deadlock can arise; a
-- transaction derives its views before it settles places (settle_at_commit()), so none asks the placement alone while
-- it holds it shared.
-- A map's tree (a single thing per tree, 'map_tree', keyed by its top node) orders the writers of what its nodes list
-- and compose (node_listings, node_compositions), which two commits settling different places under one node both
-- rewrite: settle_node_lists() takes the trees it writes, in id order, once a commit, after settle_at_commit()'s loop,
-- so after the placement settle shares at its start, the places' rows and the crowded kinds; the second commit composes
-- its paths of the tree from the first's committed rows, and neither fails on the other's. A transaction that settled early
-- (settle_now()) holds the trees it wrote from then on, as it holds their places' rows.
-- A traveller's stored rows take no advisory lock: their state row (traveller_state) is the traveller's lock, taken by
-- the background's derivation and by the traveller's own write, which finds it held and marks the traveller instead of
-- waiting (traveller_write()). The drawing takes none either: one drawing worker runs at a time (draw_region_sets()).
-- =============================================================================================

CREATE OR REPLACE FUNCTION lock_space(name text) RETURNS int LANGUAGE plpgsql IMMUTABLE STRICT AS $$
BEGIN
  CASE name
    WHEN 'admin' THEN RETURN 1;
    WHEN 'map' THEN RETURN 2;
    WHEN 'view' THEN RETURN 3;
    WHEN 'kind_crowding' THEN RETURN 4;
    WHEN 'release' THEN RETURN 5;
    WHEN 'placement' THEN RETURN 6;
    WHEN 'map_tree' THEN RETURN 7;
    ELSE RAISE EXCEPTION 'no lock space named %', name USING ERRCODE = 'invalid_parameter_value';
  END CASE;
END $$;


