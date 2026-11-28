-- model.sql § 13, a release going live: the gate of its states, what a staged release must hold, what it writes while
--   staged, and the withdrawal and re-keying at the commit that publishes it.

-- A release goes live only with no problem left (contract C1), and only from staged; a live one is only withdrawn, never
-- staged again; a release that is not staged keeps what it states (a correction is a new release). A release is
-- imported staged and not derived; only its derivation marks it derived (as tyr_settle: a session cannot declare stale
-- bricks current), and a change of the editions it states or of their universe clears the mark, as a change of a rule
-- does (guard_release_staged). It goes live drawn: every region of it has its shape (build_canon_shapes(), which the
-- dump worker runs after the derivation, and every derivation clears), so the canon map never shows a live release
-- with nothing on it. It is published on the day it goes live, where the import states none; it is withdrawn only by
-- what replaces it going live (release_replaces(), and release_goes_live() for the mirror, as tyr_settle), so no
-- session leaves a year with no live release.
CREATE OR REPLACE FUNCTION guard_release_live() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'staged' OR NEW.derived THEN
      RAISE EXCEPTION 'release % is imported staged and not derived, never %', NEW.label, NEW.state USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.state <> 'staged'
     AND (NEW.label, NEW.kind, NEW.situation_on, NEW.published_on, NEW.manifest_sha256, NEW.rules_version, NEW.registry_editions,
          NEW.own_pov_id, NEW.derived, NEW.draft)
         IS DISTINCT FROM (OLD.label, OLD.kind, OLD.situation_on, OLD.published_on, OLD.manifest_sha256, OLD.rules_version,
                           OLD.registry_editions, OLD.own_pov_id, OLD.derived, OLD.draft) THEN
    RAISE EXCEPTION 'release % is %; only a staged release is edited', NEW.label, OLD.state USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.derived AND NOT OLD.derived AND current_user <> 'tyr_settle' THEN
    RAISE EXCEPTION 'release % is marked derived by its derivation only (derive_release())', NEW.label USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state = 'live' AND OLD.state = 'staged' THEN
    PERFORM release_ready(NEW.id, NEW.label);
    NEW.published_on := coalesce(NEW.published_on, DATE '1970-01-01' + (SELECT today_day()));
  ELSIF NEW.state IS DISTINCT FROM OLD.state AND NOT (OLD.state = 'live' AND NEW.state = 'withdrawn') THEN
    RAISE EXCEPTION 'release % was % and is never % (staged goes live, live is withdrawn)', NEW.label, OLD.state, NEW.state
      USING ERRCODE = 'check_violation';
  ELSIF NEW.state = 'withdrawn' AND OLD.state = 'live' AND current_user <> 'tyr_settle' THEN
    RAISE EXCEPTION 'release % is withdrawn by the release that replaces it going live, never on its own', NEW.label
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- a release is imported staged and goes live only with no problem left (contract C1); one that is not staged keeps what it
-- states
DROP TRIGGER IF EXISTS guard_release_live ON canon_releases;
CREATE TRIGGER guard_release_live
  BEFORE INSERT OR UPDATE ON canon_releases
  FOR EACH ROW EXECUTE FUNCTION guard_release_live();

-- Nor is a live release deleted: it is withdrawn by the release that replaces it going live, so the travellers who stood
-- on its days keep their ground.
CREATE OR REPLACE FUNCTION release_never_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'release % is live; it is withdrawn by the release that replaces it going live, never deleted', OLD.label
    USING ERRCODE = 'check_violation';
END $$;

DROP TRIGGER IF EXISTS release_never_deleted ON canon_releases;
CREATE TRIGGER release_never_deleted
  BEFORE DELETE ON canon_releases
  FOR EACH ROW WHEN (OLD.state = 'live') EXECUTE FUNCTION release_never_deleted();


-- What a staged release must hold to go live: no problem release_problems() lists, and a shape for every region.
CREATE OR REPLACE FUNCTION release_ready(rel smallint, label text) RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE
  n bigint;
  first text;
BEGIN
  SELECT count(*), min(p.problem || ': ' || p.subject) INTO n, first FROM release_problems(rel) p;
  IF n > 0 THEN
    RAISE EXCEPTION 'release % cannot go live: % problems', label, n USING ERRCODE = 'check_violation', DETAIL = first;
  END IF;
  SELECT count(*), min(cr.external_id) INTO n, first
    FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
   WHERE crr.release_id = rel
     AND NOT EXISTS (SELECT 1 FROM shapes s WHERE s.release_id = rel AND s.canon_region_id = crr.region_id);
  IF n > 0 THEN
    RAISE EXCEPTION 'release % cannot go live: % regions with no shape (build_canon_shapes() draws them)', label, n
      USING ERRCODE = 'check_violation', DETAIL = first;
  END IF;
END $$;
-- What a release states is written while it is staged only: the provider editions it is cut from, its regions,
-- rules, donors, listed pieces and strips, the land it adds, bricks, attributions, markers and the correspondence it states (keyed by its
-- to_release_id: TG_ARGV[0]). A live or withdrawn release is what readers read and have read. A release's own delete
-- takes its rows with it. A write to what its derivation reads (an edition or its universe, a rule, a donor, a listed
-- piece, a region added, dropped or moved in the tree) clears its mark of being derived, so it goes live only once
-- derived again (release_problems): Ireland's rule made an exclude after the derivation would otherwise publish bricks
-- that still follow the include.
CREATE OR REPLACE FUNCTION guard_release_staged() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rid smallint;
  st canon_releases.state%TYPE;
BEGIN
  rid := ((CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END) ->> coalesce(TG_ARGV[0], 'release_id'))::smallint;
  SELECT r.state INTO st FROM canon_releases r WHERE r.id = rid;
  IF st IS NOT NULL AND st <> 'staged' THEN
    RAISE EXCEPTION 'release % is %; what it states is written while it is staged only (%)', rid, st, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  IF st = 'staged'
     AND (TG_TABLE_NAME IN ('canon_release_editions', 'canon_rules', 'canon_rule_donors', 'canon_cut_pieces')
          OR (TG_TABLE_NAME = 'canon_region_releases'
              AND (TG_OP <> 'UPDATE' OR (to_jsonb(NEW) ->> 'stage', to_jsonb(NEW) ->> 'parent_region_id')
                                        IS DISTINCT FROM (to_jsonb(OLD) ->> 'stage', to_jsonb(OLD) ->> 'parent_region_id')))) THEN
    UPDATE canon_releases SET derived = false WHERE id = rid AND derived;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;

-- What a release states is written while it is staged only
DROP TRIGGER IF EXISTS guard_release_staged ON canon_release_editions;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_release_editions
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_region_releases;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_region_releases
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_rules;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_rules
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_rule_donors;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_rule_donors
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_cut_pieces;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_cut_pieces
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_overlaps;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_overlaps
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_added_pieces;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_added_pieces
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_region_bricks;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_region_bricks
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON attributions;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON attributions
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();

DROP TRIGGER IF EXISTS guard_release_staged ON canon_correspondence;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_correspondence
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged('to_release_id');

DROP TRIGGER IF EXISTS guard_release_staged ON canon_markers;
CREATE TRIGGER guard_release_staged BEFORE INSERT OR UPDATE OR DELETE ON canon_markers
  FOR EACH ROW EXECUTE FUNCTION guard_release_staged();


-- An own geometry is written once: the bricks it cut, the releases that cut them and the view members that name it
-- by key and checksum all read the shape it had, so a redrawn line or outline, or one whose terms changed, is a new row
-- under a new ref (the Cyprus buffer zone redrawn in place would leave bricks of its old line under its name).
CREATE OR REPLACE FUNCTION own_geometries_written_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'own geometry % is written once; a new shape or new terms are a new row and a new ref', OLD.ref
    USING ERRCODE = 'check_violation';
END $$;

-- An own geometry is written once
DROP TRIGGER IF EXISTS own_geometries_written_once ON own_geometries;
CREATE TRIGGER own_geometries_written_once BEFORE UPDATE ON own_geometries
  FOR EACH ROW EXECUTE FUNCTION own_geometries_written_once();


-- A release or a backfill going live replaces the live one of its kind and year (D049: between yearly releases only
-- errors are corrected, and a correction is a new release, not a rewrite of the published one), so no day ever reads
-- two answers: Lviv's leaf corrected within 2024 reads the corrected country on the map, on the place and on a trip
-- alike, and the release it replaced is kept, withdrawn, for what was read under it. A backfill is its year's release as
-- a release is: the year's one statement of the ground that differs from the releases after it, read by a trip of that
-- year as one release (current_release() of its days). So a second backfill of a year replaces the first and states its
-- ground again with its own: a 1950 backfill for the Crimean Oblast, published beside one for Lviv's, would leave a 1950
-- trip to Lviv on whichever of the two ranked first, refused as a tick on Lviv's oblast or counted on today's Ukraine.
-- release_problems() names the ground of the year's live backfill a new one leaves out, and it does not go live until it
-- states it. The replaced release is withdrawn as the new one's state is written, before its row, so no moment holds two
-- (canon_releases_one_live_a_year): of two published in one transaction the last written stays live, as of two published
-- one after the other, and a publish that meets another session's uncommitted one of its kind and year waits for that
-- commit and is refused by the key. A provider's mirror is one for all years, the stand-in until the first release
-- lands (ADR-0225 d33): a mirror of the provider's next edition, made before that release, replaces the live mirror
-- alike, so readers read one mirror and never a tie of two (canon_releases_one_live_mirror). As tyr_settle, the one
-- role that withdraws (guard_release_live()).
CREATE OR REPLACE FUNCTION release_replaces() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE canon_releases o SET state = 'withdrawn'
   WHERE o.id <> NEW.id AND o.state = 'live' AND o.kind = NEW.kind
     AND (NEW.kind = 'provisional' OR extract(year FROM o.situation_on) = extract(year FROM NEW.situation_on));
  RETURN NEW;
END $$;

-- a release going live withdraws what it replaces and re-keys the views on a mirror, in the same commit
DROP TRIGGER IF EXISTS release_replaces ON canon_releases;
CREATE TRIGGER release_replaces
  BEFORE UPDATE OF state ON canon_releases
  FOR EACH ROW WHEN (OLD.state = 'staged' AND NEW.state = 'live') EXECUTE FUNCTION release_replaces();


-- A release going live, in the commit that publishes it (the admin's act after its derivation and checks: canonReleases.ts
-- writes staged to live, and nothing else of it): a release withdraws the provisional mirror, re-keying the views built
-- on it. The views built on a withdrawn mirror are re-keyed: each
-- mirror region a member names, itself or as its clip, to the release's region that holds exactly its bricks (the
-- mirror's Denmark is the release's Denmark), set-based; a member naming one no region holds exactly (the mirror's
-- Morocco, once the release cuts Vélez de la Gomera out of it; the mirror's Zealand, a part of Denmark) keeps its
-- ground (member_bricks()) and is marked due for the queue, once for each region it names (questions_due, ask 'member'),
-- which the opener asks until a curator re-points it; what it is offered is read when the curator answers (member_offers()), never stored. Every view
-- is named due (views_due), derived again whole by the worker after the act, one view a transaction (derive_view_due()):
-- the act itself derives none, so it commits within its budget however many views there are, and a view reads the
-- release it was derived on until its turn (world_views.derived_release_id). Its derivation clears the outlines of the
-- regions on a leaf the release redrew, Cyprus's strip among them, for an admin's computation to write again
-- (ADR-0122 d4: the publishing admin's request queues one for each public view view_regions_lacking_ground() then names
-- a region of, canonReleases.ts), each region keeping its last shape on the map meanwhile (draw_region_sets()), and no
-- other: the Administrative view's other regions keep theirs. With the last view every map with a bounded node is
-- marked for its lists (mark_maps(), on_pairs false): a bounded list holds what lies in its regions in the release
-- readers read. A
-- release switch moves no tick: a tick names a canon region and its release, read forward. Deferred to the commit, so
-- a transaction that publishes reads its own writes before; a release that a later write of the same transaction
-- replaced (release_replaces()) is no longer live there and does nothing, so the views are re-keyed to the release left
-- live. As tyr_settle, the one role that withdraws (guard_release_live()).
CREATE OR REPLACE FUNCTION release_goes_live() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rel smallint := NEW.id;
  mirrors smallint[];
  froms text[];
  tos text[];
  asked int[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM canon_releases r WHERE r.id = rel AND r.state = 'live') THEN
    RETURN NULL;
  END IF;
  WITH w AS (
    UPDATE canon_releases o SET state = 'withdrawn'
     WHERE o.state = 'live' AND o.kind = 'provisional' AND NEW.kind = 'release'
    RETURNING o.id)
  SELECT array_agg(w.id) INTO mirrors FROM w;
  IF mirrors IS NOT NULL THEN
    WITH named AS (
      SELECT DISTINCT cr.id, m.rel AS mrel
        FROM region_members rm JOIN canon_regions cr ON cr.external_id IN (rm.canon_external_id, rm.clip_external_id)
        CROSS JOIN LATERAL (SELECT c.release_id AS rel FROM canon_region_releases c
                             WHERE c.region_id = cr.id AND c.release_id = ANY (mirrors) ORDER BY c.release_id DESC LIMIT 1) m),
    fb AS (
      SELECT nm.id, array_agg(c.brick_id ORDER BY c.brick_id) AS bricks
        FROM named nm CROSS JOIN LATERAL canon_under(nm.mrel, nm.id) u
        JOIN canon_region_bricks c ON c.release_id = nm.mrel AND c.region_id = u.region_id
       GROUP BY nm.id),
    -- each release region's bricks once, and of regions holding the same bricks the shallowest: matched to the mirror's by
    -- equality, so the release's regions are read once, not once per mirror region
    tb AS MATERIALIZED (
      SELECT DISTINCT ON (t.bricks) t.bricks, t.region_id FROM (
        SELECT crr.region_id, crr.stage, array_agg(c.brick_id ORDER BY c.brick_id) AS bricks
          FROM canon_region_releases crr CROSS JOIN LATERAL canon_under(rel, crr.region_id) u
          JOIN canon_region_bricks c ON c.release_id = rel AND c.region_id = u.region_id
         WHERE crr.release_id = rel GROUP BY crr.region_id, crr.stage) t
       ORDER BY t.bricks, t.stage, t.region_id)
    SELECT array_agg(f.external_id::text) FILTER (WHERE s.region_id IS NOT NULL),
           array_agg(t.external_id::text) FILTER (WHERE s.region_id IS NOT NULL),
           array_agg(fb.id) FILTER (WHERE s.region_id IS NULL)
      INTO froms, tos, asked
      FROM fb JOIN canon_regions f ON f.id = fb.id LEFT JOIN tb s ON s.bricks = fb.bricks LEFT JOIN canon_regions t ON t.id = s.region_id;
    UPDATE region_members rm SET canon_external_id = x.t FROM unnest(froms, tos) x(f, t) WHERE rm.canon_external_id = x.f;
    UPDATE region_members rm SET clip_external_id = x.t FROM unnest(froms, tos) x(f, t) WHERE rm.clip_external_id = x.f;
    INSERT INTO questions_due (ask, region_member_id, canon_region_id)
    SELECT DISTINCT 'member', rm.id, f.id
      FROM canon_regions f JOIN region_members rm ON f.external_id IN (rm.canon_external_id, rm.clip_external_id)
     WHERE f.id = ANY (asked)
    ON CONFLICT ON CONSTRAINT questions_due_once DO NOTHING;
  END IF;
  -- the views go to the worker whole, so the re-keying's marks of their regions are not derived here
  DELETE FROM dirty_views d WHERE d.txid = pg_current_xact_id();
  INSERT INTO views_due (world_view_id) SELECT w.id FROM world_views w ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

-- The worker's call for a release's publish (ADR-0122): the first view due (views_due) marked whole for this
-- transaction's settle, derived at its commit against what readers now read (derive_view()), which clears the outlines
-- of the regions on a leaf the release redrew for an admin's computation to write again, each region keeping its last
-- shape meanwhile; with the last view, every map with a bounded node is marked for its lists (mark_maps(), on_pairs
-- false). It answers 1, or 0 once none is due; the worker calls it, each call a transaction, until it answers 0.
CREATE OR REPLACE FUNCTION derive_view_due() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v int;
BEGIN
  DELETE FROM views_due d WHERE d.world_view_id = (SELECT min(x.world_view_id) FROM views_due x) RETURNING d.world_view_id INTO v;
  IF v IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM mark_views(ARRAY[v]);
  IF NOT EXISTS (SELECT 1 FROM views_due) THEN
    PERFORM mark_maps(ARRAY(SELECT DISTINCT n.map_id FROM map_nodes n WHERE n.bounded AND n.merged_into_id IS NULL), false);
  END IF;
  RETURN 1;
END $$;

DROP TRIGGER IF EXISTS release_goes_live ON canon_releases;
CREATE CONSTRAINT TRIGGER release_goes_live
  AFTER UPDATE OF state ON canon_releases DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.state = 'staged' AND NEW.state = 'live') EXECUTE FUNCTION release_goes_live();

-- What a member asked about a mirror region is offered: the regions of the release readers read that hold the
-- ground the region had in the last release that held it (brick_successors()): the mirror's Zealand is offered DK.
CREATE OR REPLACE FUNCTION member_offers(question int) RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  SELECT s.region_id FROM questions q
   CROSS JOIN LATERAL (SELECT c.release_id FROM canon_region_releases c JOIN canon_releases cl ON cl.id = c.release_id
                        WHERE c.region_id = q.canon_region_id AND cl.kind <> 'backfill'
                        ORDER BY cl.situation_on DESC, cl.id DESC LIMIT 1) h
   CROSS JOIN LATERAL brick_successors(q.canon_region_id, h.release_id, current_release()) s
   WHERE q.id = question AND q.ask = 'member'
$$;

-- The shapes and edges of each withdrawn release no traveller's rows read any more, deleted: the tile draws a withdrawn
-- release named by its id for a traveller whose rows were derived under it (traveller_release_on()) until the pass
-- reaches them, and nothing else reads them (a mirror's or a corrected release's 0.75 GB of outline would stay for good).
-- The release keeps its row and what was read under it (release_never_deleted()); a traveller derived under it once more
-- by a pass that began before it was withdrawn is marked by the release that withdrew it, and reads the new one next.
-- Answers the releases cleared. A definer that runs as tyr_settle, open to tyr_app.
CREATE OR REPLACE FUNCTION release_shapes_unread() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  gone smallint[];
BEGIN
  gone := ARRAY(SELECT r.id FROM canon_releases r
                 WHERE r.state = 'withdrawn' AND EXISTS (SELECT 1 FROM shapes s WHERE s.release_id = r.id)
                   AND NOT EXISTS (SELECT 1 FROM traveller_state ts JOIN traveller_basis_stretches x ON x.basis_id = ts.basis_id
                                    WHERE x.release_id = r.id)
                 ORDER BY r.id);
  DELETE FROM canon_leaf_edges WHERE release_id = ANY (gone);
  DELETE FROM shapes WHERE release_id = ANY (gone);
  RETURN cardinality(gone);
END $$;
