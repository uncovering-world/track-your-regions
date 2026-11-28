-- model.sql — the catalogue model of track-your-regions in one schema (#2634).
--
-- What it holds:
--
--   * A place or a work is an identity; what is known of it is a statement (claims) with versions beneath it
--     (claim_versions), each proposed, accepted or refused. A gated source's version of a shown field is proposed
--     and waits for a curator; nothing a reader sees is read from a version that is not accepted, of an accepted
--     record, current and of a statement not deprecated or moot (eligible_versions, § 14). The gate fails closed. A
--     curator is one more source, who may state any field by hand, answering a source's proposal or none.
--   * One value per field and day where the registry says so: a statement holds one current accepted version and one
--     open proposal, and where two versions cover one day the shown rule takes the best-ranked and the queue asks a
--     curator (§ 8); every value typed by the registry (fields), which @tyr/shared/fields generates together with the
--     TypeScript types.
--   * Which version is shown is decided once (shown_claims). The caches on places and works and the derived tables
--     (§ 11) are written by settle() alone, at the commit of the transaction that marked them (§ 15).
--   * The world is one flat division that does not overlap, the canon, in releases (§ 5): bricks cut from the units
--     of the providers a release states and from its own geometries, its regions in two stages, and per point of view
--     the country of each leaf (attributions). No region, unit or place stores a country: a country is read per point
--     of view and release. Views combine canon regions above it, divide its leaves below it or lie beside it, by
--     external ids, and are derived to bricks. A place is placed once, on bricks (place_canon), and a visit counts on
--     the canon's leaves only.
--   * Time is EDTF everywhere ('1966-03-08', '1968..1971', '2021-02-31' refused), read as day ranges.
--
-- Loads twice with check_function_bodies = on and ON_ERROR_STOP on postgis/postgis:18-3.7 (Debian, glibc), the target,
-- into a database whose collation is the builtin provider's C.UTF-8 (refused otherwise, below). Every invariant is a
-- constraint or a trigger (ORIGIN), so it binds every session of the application; a derived table admits only the
-- role the settle functions run as (tyr_settle). The schema's owner, who loads this file and can take any role, is
-- outside them: they bind the application, not the operator. The grants (§ 17) are a second line: the application
-- connects as a member of tyr_app, which writes no derived table and runs no settle function but the jobs' entry
-- points.

SET check_function_bodies = on;

-- the database sorts text by the builtin provider (C.UTF-8): its order never changes with the C library, so an image
-- upgrade cannot reorder a text index, and every image sorts alike; a name a person reads is sorted by the client in
-- the reader's language
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_database
                  WHERE datname = current_database() AND datlocprovider = 'b' AND datlocale = 'C.UTF-8') THEN
    RAISE EXCEPTION 'the database must be created with --locale-provider=builtin --builtin-locale=C.UTF-8';
  END IF;
END $$;

-- The schema is split by domain under schema/, one file per domain of the model, each within the SQL gate's 800 lines; this
-- driver loads them in order. A path is relative to this file. A trigger is stated beside the function it fires, after it, in
-- that function's file (a trigger on a table of a later file goes at the end of that table's file), so the file that holds a
-- rule holds everything that enforces it. owners.json allowed_triggers lists every trigger with its table, function and kind,
-- and a check over the loaded schema fails on any other. Each is one of three things: an invariant the database holds
-- whatever writes and whoever is connected (the gate, the history, a whole's merge, a trip's fit, a run's status move, the
-- last admin); a local derivation of the row it fires on (a region's focus and area, its view's tile version: ADR-0075); or a
-- mark: an input written marks the subjects it touched, and settle_at_commit settles them once. No trigger relies on a
-- privilege a session holds: each is enabled ORIGIN, the default, so it binds every session of the application's role, which
-- cannot take replica mode. An operator's replica-mode session, a logical subscriber's apply among them, is outside the rules
-- as an operator's DISABLE TRIGGER is: a subscriber applies the rows its publisher settled and derives none of them again.
\ir schema/00-extensions.sql
\ir schema/01-time.sql
\ir schema/02-geometry-text.sql
\ir schema/03-migration-ledger.sql
\ir schema/04-accounts.sql
\ir schema/05-substrate-canon-views.sql
\ir schema/06-registers.sql
\ir schema/07-entities.sql
\ir schema/07a-maps.sql
\ir schema/08-claims.sql
\ir schema/09-queue.sql
\ir schema/10-traveller-data.sql
\ir schema/11-derived-state.sql
\ir schema/12-kept.sql
\ir schema/13-region-geometry.sql
\ir schema/13-bricks-and-cuts.sql
\ir schema/13-base-layer.sql
\ir schema/13-release-derive.sql
\ir schema/13-canon-keys.sql
\ir schema/13-countries.sql
\ir schema/13-view-derive.sql
\ir schema/13-view-keys-and-ground.sql
\ir schema/13-release-check.sql
\ir schema/13-going-live.sql
\ir schema/13-release-import.sql
\ir schema/13-shapes.sql
\ir schema/13-view-deletion.sql
\ir schema/14-shown-rule.sql
\ir schema/14-claims-gate.sql
\ir schema/14-input-statistics.sql
\ir schema/14-claim-history.sql
\ir schema/14-records-gate.sql
\ir schema/14-merges.sql
\ir schema/14-session-guards.sql
\ir schema/15-pins-and-wholes.sql
\ir schema/15-marks.sql
\ir schema/15-outline-measures.sql
\ir schema/15-settle.sql
\ir schema/15-memberships.sql
\ir schema/15-crowding.sql
\ir schema/15-lies-within.sql
\ir schema/15-works.sql
\ir schema/15-commit.sql
\ir schema/15-names.sql
\ir schema/15-placement.sql
\ir schema/15-settlement-readers.sql
\ir schema/15-nodes.sql
\ir schema/15-views.sql
\ir schema/16-visit-fits.sql
\ir schema/16-visit-readers.sql
\ir schema/16-sightings.sql
\ir schema/16-map-pages.sql
\ir schema/16-map-progress.sql
\ir schema/16-visit-ground.sql
\ir schema/16-traveller-store.sql
\ir schema/17-grants.sql
\ir schema/18-reference-rows.sql
\ir schema/19-tiles.sql
