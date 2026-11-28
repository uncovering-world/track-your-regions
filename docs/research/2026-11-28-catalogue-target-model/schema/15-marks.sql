-- model.sql § 15, the dirty set: what an input written marks, so that settle() settles it once at the commit.

-- The dirty set's writers: mark_places(), mark_works() and mark_views() run as tyr_settle (§ 17), so the
-- application's role marks through them, and no statement of its transaction deletes or rewrites a mark it took: a
-- mark is settle_at_commit's to drain. Every trigger that marks calls one of them. on_reach: whether the commit reaches
-- the travellers holding the subject (false for a proposed version's mark alone, which moves nothing a reader is shown;
-- any other mark of the subject in the transaction reaches them).
CREATE OR REPLACE FUNCTION mark_places(ids int[], on_ground boolean DEFAULT false, on_reach boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$
  INSERT INTO dirty_places (place_id, ground, reach) SELECT DISTINCT x, on_ground, on_reach FROM unnest(ids) x WHERE x IS NOT NULL
  ON CONFLICT (txid, place_id) DO UPDATE SET ground = dirty_places.ground OR EXCLUDED.ground, reach = dirty_places.reach OR EXCLUDED.reach;
  INSERT INTO settle_due (txid) SELECT pg_current_xact_id() WHERE cardinality(ids) > 0 ON CONFLICT DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION mark_works(ids int[], on_reach boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$
  INSERT INTO dirty_works (work_id, reach) SELECT DISTINCT x, on_reach FROM unnest(ids) x WHERE x IS NOT NULL
  ON CONFLICT (txid, work_id) DO UPDATE SET reach = dirty_works.reach OR EXCLUDED.reach;
  INSERT INTO settle_due (txid) SELECT pg_current_xact_id() WHERE cardinality(ids) > 0 ON CONFLICT DO NOTHING;
$$;

-- Marks maps for their derivation whole at the commit (settle_nodes(), then settle_node_lists()): an edit of what places
-- a subject on a map (the tree, a node's item, years or season, scale, bound or merge, a region label or its key, which
-- kind is the tree, a feed), and a view derived again under a map's place feed. With on_pairs false, the map's lists
-- and compositions alone (settle_node_lists()): an edit that places no subject and moves what a node lists (an edge of
-- a counting kind, a kind made to count), a view derived again under a bounded node's label, a release going live
-- under any bounded node; with on_lists false too, its compositions alone: an edit that moves only what a node passes
-- up or names (a node's key or leads, a representative). An answer of the mapping marks only the subjects that carry
-- its item (mark_map_values()). Names, glosses, other terms and drawing hints place nothing, list nothing and mark
-- nothing: the readers read them as they stand.
CREATE OR REPLACE FUNCTION mark_maps(ids smallint[], on_pairs boolean DEFAULT true, on_lists boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$
  INSERT INTO dirty_maps (map_id, pairs, lists) SELECT DISTINCT x, on_pairs, on_pairs OR on_lists FROM unnest(ids) x WHERE x IS NOT NULL
  ON CONFLICT (txid, map_id) DO UPDATE SET pairs = dirty_maps.pairs OR EXCLUDED.pairs, lists = dirty_maps.lists OR EXCLUDED.lists;
  INSERT INTO settle_due (txid) SELECT pg_current_xact_id() WHERE cardinality(ids) > 0 ON CONFLICT DO NOTHING;
$$;

-- Which edit of which table places subjects is each mark trigger's WHEN (after each function), stated on the table's own columns: a
-- node's item, years or season, scale, bound, merge or map; an edge of the tree; a region label; a label's region or
-- the tree kind of a term; any feed. This marks the map of the row before the edit and after it: whole, or from the
-- step the trigger names (TG_ARGV[0]: 'lists', or 'compositions').
CREATE OR REPLACE FUNCTION mark_map_edits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM mark_maps(ARRAY[OLD.map_id, NEW.map_id], TG_NARGS = 0, TG_NARGS = 0 OR TG_ARGV[0] = 'lists');
  RETURN NULL;
END $$;

-- marks: an edit of what places a subject on a map marks the map whole; an answer marks the subjects carrying its item
-- a node's item, years or season, scale, bound, merge and map place subjects; its key and its note place nothing
DROP TRIGGER IF EXISTS map_nodes_mark ON map_nodes;
CREATE TRIGGER map_nodes_mark
  AFTER INSERT OR DELETE ON map_nodes
  FOR EACH ROW EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_nodes_mark_update ON map_nodes;
CREATE TRIGGER map_nodes_mark_update
  AFTER UPDATE ON map_nodes
  FOR EACH ROW WHEN ((OLD.years, OLD.season, OLD.is_scale, OLD.bounded, OLD.merged_into_id, OLD.item, OLD.map_id)
                    IS DISTINCT FROM (NEW.years, NEW.season, NEW.is_scale, NEW.bounded, NEW.merged_into_id, NEW.item, NEW.map_id)) EXECUTE FUNCTION mark_map_edits();

-- the tree is the date rule's input (an edge's tree, as its term says); every other kind is read as it stands (a count,
-- a drawing)
DROP TRIGGER IF EXISTS map_edges_mark ON map_edges;
CREATE TRIGGER map_edges_mark
  AFTER INSERT ON map_edges
  FOR EACH ROW WHEN (NEW.tree) EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_edges_mark_update ON map_edges;
CREATE TRIGGER map_edges_mark_update
  AFTER UPDATE ON map_edges
  FOR EACH ROW WHEN (OLD.tree OR NEW.tree) EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_edges_mark_delete ON map_edges;
CREATE TRIGGER map_edges_mark_delete
  AFTER DELETE ON map_edges
  FOR EACH ROW WHEN (OLD.tree) EXECUTE FUNCTION mark_map_edits();

-- a region label bounds a node and places a find through the date rule; every other term places nothing
DROP TRIGGER IF EXISTS map_node_terms_mark ON map_node_terms;
CREATE TRIGGER map_node_terms_mark
  AFTER INSERT ON map_node_terms
  FOR EACH ROW WHEN (NEW.vocab = 'region') EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_node_terms_mark_update ON map_node_terms;
CREATE TRIGGER map_node_terms_mark_update
  AFTER UPDATE ON map_node_terms
  FOR EACH ROW WHEN (OLD.vocab = 'region' OR NEW.vocab = 'region') EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_node_terms_mark_delete ON map_node_terms;
CREATE TRIGGER map_node_terms_mark_delete
  AFTER DELETE ON map_node_terms
  FOR EACH ROW WHEN (OLD.vocab = 'region') EXECUTE FUNCTION mark_map_edits();

-- a label's region, and which kind is the tree
DROP TRIGGER IF EXISTS map_terms_mark ON map_terms;
CREATE TRIGGER map_terms_mark
  AFTER INSERT ON map_terms
  FOR EACH ROW WHEN (NEW.region_key_id IS NOT NULL OR NEW.tree) EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_terms_mark_update ON map_terms;
CREATE TRIGGER map_terms_mark_update
  AFTER UPDATE ON map_terms
  FOR EACH ROW WHEN ((OLD.region_key_id, OLD.tree) IS DISTINCT FROM (NEW.region_key_id, NEW.tree)) EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_terms_mark_delete ON map_terms;
CREATE TRIGGER map_terms_mark_delete
  AFTER DELETE ON map_terms
  FOR EACH ROW WHEN (OLD.region_key_id IS NOT NULL OR OLD.tree) EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_feeds_mark ON map_feeds;
CREATE TRIGGER map_feeds_mark
  AFTER INSERT OR UPDATE OR DELETE ON map_feeds
  FOR EACH ROW EXECUTE FUNCTION mark_map_edits();

DROP TRIGGER IF EXISTS map_feed_kinds_mark ON map_feed_kinds;
CREATE TRIGGER map_feed_kinds_mark
  AFTER INSERT OR UPDATE OR DELETE ON map_feed_kinds
  FOR EACH ROW EXECUTE FUNCTION mark_map_edits();

-- lists and compositions alone: an edge of any kind (one of a counting kind brings its node's subjects under its
-- target), a kind made to count or not; compositions alone: a node's key or leads (the order and the number a
-- composition passes up), a representative
DROP TRIGGER IF EXISTS map_edges_mark_lists ON map_edges;
CREATE TRIGGER map_edges_mark_lists
  AFTER INSERT OR UPDATE OR DELETE ON map_edges
  FOR EACH ROW EXECUTE FUNCTION mark_map_edits('lists');

DROP TRIGGER IF EXISTS map_terms_mark_lists ON map_terms;
CREATE TRIGGER map_terms_mark_lists
  AFTER UPDATE OF counts ON map_terms
  FOR EACH ROW WHEN (OLD.counts IS DISTINCT FROM NEW.counts) EXECUTE FUNCTION mark_map_edits('lists');

DROP TRIGGER IF EXISTS map_nodes_mark_lists ON map_nodes;
CREATE TRIGGER map_nodes_mark_lists
  AFTER UPDATE OF key, leads ON map_nodes
  FOR EACH ROW WHEN ((OLD.key, OLD.leads) IS DISTINCT FROM (NEW.key, NEW.leads)) EXECUTE FUNCTION mark_map_edits('compositions');

DROP TRIGGER IF EXISTS map_representatives_mark ON map_representatives;
CREATE TRIGGER map_representatives_mark
  AFTER INSERT OR UPDATE OR DELETE ON map_representatives
  FOR EACH ROW EXECUTE FUNCTION mark_map_edits('compositions');

-- An answer of the mapping moves the subjects that carry its item under its feed, and nothing else: the
-- classification statements through their index, a subject's own item through own_items.
CREATE OR REPLACE FUNCTION mark_map_values() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  keys text[];
BEGIN
  keys := CASE TG_OP WHEN 'INSERT' THEN ARRAY[NEW.feed || ' ' || NEW.item]
                     WHEN 'DELETE' THEN ARRAY[OLD.feed || ' ' || OLD.item]
                     ELSE ARRAY[OLD.feed || ' ' || OLD.item, NEW.feed || ' ' || NEW.item] END;
  PERFORM mark_places(ARRAY(
    SELECT DISTINCT c.place_id FROM unnest(keys) k JOIN claim_versions v ON v.field = 'classified_as' AND v.value_item = split_part(k, ' ', 2)
       AND v.role = split_part(k, ' ', 1) JOIN claims c ON c.id = v.claim_id WHERE c.place_id IS NOT NULL
    UNION
    SELECT o.place_id FROM unnest(keys) k JOIN own_items o ON split_part(k, ' ', 1) = 'own_item' AND o.item = split_part(k, ' ', 2)
     WHERE o.place_id IS NOT NULL));
  PERFORM mark_works(ARRAY(
    SELECT DISTINCT c.work_id FROM unnest(keys) k JOIN claim_versions v ON v.field = 'classified_as' AND v.value_item = split_part(k, ' ', 2)
       AND v.role = split_part(k, ' ', 1) JOIN claims c ON c.id = v.claim_id WHERE c.work_id IS NOT NULL
    UNION
    SELECT o.work_id FROM unnest(keys) k JOIN own_items o ON split_part(k, ' ', 1) = 'own_item' AND o.item = split_part(k, ' ', 2)
     WHERE o.work_id IS NOT NULL));
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS map_values_mark ON map_values;
CREATE TRIGGER map_values_mark
  AFTER INSERT OR UPDATE OR DELETE ON map_values
  FOR EACH ROW EXECUTE FUNCTION mark_map_values();

-- Marks views for their derivation at the commit (contract point 8): each view whole (region_ids NULL: a release
-- published, mark_all()), or the regions of it given (the daily marking of a member's bound). The writers of regions
-- and members never call it: their rows mark themselves (mark_region_views(), mark_member_views()).
CREATE OR REPLACE FUNCTION mark_views(views int[], region_ids int[] DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO dirty_views (world_view_id, region_id)
  SELECT DISTINCT v, NULL::int FROM unnest(views) v WHERE region_ids IS NULL AND v IS NOT NULL
  UNION
  SELECT g.world_view_id, g.id FROM regions g WHERE region_ids IS NOT NULL AND g.id = ANY (region_ids) AND g.world_view_id = ANY (views)
  ON CONFLICT DO NOTHING;
  INSERT INTO settle_due (txid) SELECT pg_current_xact_id() WHERE cardinality(views) > 0 ON CONFLICT DO NOTHING;
$$;

-- A region written marks its view: the region itself (its ancestors are derived with it) and, when it moves,
-- closes or goes, the region it was under. An update that moves nothing a derivation reads (a rename, a colour, an
-- outline computed) marks nothing.
CREATE OR REPLACE FUNCTION mark_region_views() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.parent_region_id, OLD.valid_until, OLD.world_view_id)
                          IS NOT DISTINCT FROM (NEW.parent_region_id, NEW.valid_until, NEW.world_view_id) THEN
    RETURN NULL;
  END IF;
  -- NEW is NULL on a delete and OLD on an insert, so each names only what stands
  PERFORM mark_views(ARRAY[NEW.world_view_id, OLD.world_view_id], ARRAY[NEW.id, OLD.parent_region_id]);
  RETURN NULL;
END $$;

-- a region or member write marks its view, derived at the commit
DROP TRIGGER IF EXISTS regions_mark_views ON regions;
CREATE TRIGGER regions_mark_views
  AFTER INSERT OR UPDATE OF parent_region_id, valid_until, world_view_id OR DELETE ON regions
  FOR EACH ROW EXECUTE FUNCTION mark_region_views();


-- A member written marks its region's view: what it names, its clip, its cut or its period changed; a renamed
-- part (custom_name) marks nothing. A member that goes with its region marks nothing: the region's own delete did.
CREATE OR REPLACE FUNCTION mark_member_views() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (OLD.region_id, OLD.canon_external_id, OLD.provider_id, OLD.provider_key, OLD.clip_external_id, OLD.cut_key, OLD.cut_sha256, OLD.valid)
         IS NOT DISTINCT FROM (NEW.region_id, NEW.canon_external_id, NEW.provider_id, NEW.provider_key, NEW.clip_external_id, NEW.cut_key, NEW.cut_sha256, NEW.valid) THEN
    RETURN NULL;
  END IF;
  -- the regions it names before and after, as they stand (NEW is NULL on a delete and OLD on an insert)
  PERFORM mark_views(ARRAY(SELECT g.world_view_id FROM regions g WHERE g.id IN (NEW.region_id, OLD.region_id)),
                     ARRAY[NEW.region_id, OLD.region_id]);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS region_members_mark_views ON region_members;
CREATE TRIGGER region_members_mark_views
  AFTER INSERT OR UPDATE OR DELETE ON region_members
  FOR EACH ROW EXECUTE FUNCTION mark_member_views();


-- The statement a statement trigger reads the ids a write touched with (mark_touched(), follow_travellers()): the values
-- of the columns cols in the rows the write left (new_rows) and those it took (old_rows); on an update whose input
-- columns are named, of the rows where one of them changed. Planned when it runs (EXECUTE), on the size of the rows the
-- writing statement holds.
CREATE OR REPLACE FUNCTION touched_ids_query(op text, cols text[], inputs text[]) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT format('SELECT array_agg(DISTINCT x) FROM (%s) t WHERE x IS NOT NULL',
                CASE WHEN op = 'INSERT' THEN format('SELECT x FROM new_rows n CROSS JOIN LATERAL (VALUES %s) v(x)', c.pick_n)
                     WHEN op = 'DELETE' THEN format('SELECT x FROM old_rows o CROSS JOIN LATERAL (VALUES %s) v(x)', c.pick_o)
                     WHEN inputs IS NULL THEN format('SELECT x FROM new_rows n CROSS JOIN LATERAL (VALUES %s) v(x) UNION SELECT x FROM old_rows o CROSS JOIN LATERAL (VALUES %s) v(x)', c.pick_n, c.pick_o)
                     ELSE format('SELECT x FROM new_rows n JOIN old_rows o ON o.id = n.id CROSS JOIN LATERAL (VALUES %s, %s) v(x) WHERE (%s) IS DISTINCT FROM (%s)',
                                 c.pick_n, c.pick_o,
                                 (SELECT string_agg(format('n.%I', i), ',') FROM unnest(inputs) i),
                                 (SELECT string_agg(format('o.%I', i), ',') FROM unnest(inputs) i)) END)
    FROM (SELECT string_agg(format('(n.%I)', x), ',') AS pick_n, string_agg(format('(o.%I)', x), ',') AS pick_o FROM unnest(cols) x) c
$$;

-- One statement trigger per input table and event, for the tables whose rows name their subject. TG_ARGV[0]: the
-- columns that hold a place id; [1]: a work id; [2]: on an update, the input columns whose change counts ('' = any).
-- A record written, or its status, subject or listing changed, marks its place or work, the old one too when it moved;
-- an admission question answered or its answer undone marks its place, whose put-back settle reads; a fold or an unfold
-- (merged_into_id) marks both places or both works, so the survivor takes the folded one's statements at the commit.
CREATE OR REPLACE FUNCTION mark_touched() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inputs text[] := string_to_array(nullif(TG_ARGV[2], ''), ',');
  cols   text[];
  ids    int[];
BEGIN
  FOR i IN 0..1 LOOP
    cols := string_to_array(nullif(TG_ARGV[i], ''), ',');
    CONTINUE WHEN cols IS NULL;
    EXECUTE touched_ids_query(TG_OP, cols, inputs) INTO ids;
    IF i = 0 THEN PERFORM mark_places(ids); ELSE PERFORM mark_works(ids); END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- A record written marks its place or work, but a traveller's report's (a source of the role 'traveller'): a report is a
-- held change, and nothing settle derives reads it until a curator accepts one of its versions, whose acceptance marks
-- the place (mark_versions()); so a traveller's report commits with no settle, and waits on no run's batch holding the
-- place and on no placement (ADR-0219 d9). Planned when it runs (EXECUTE), as every statement trigger's set statement.
CREATE OR REPLACE FUNCTION mark_records() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
BEGIN
  EXECUTE 'SELECT array_agg(DISTINCT n.place_id) FILTER (WHERE n.place_id IS NOT NULL),
                  array_agg(DISTINCT n.work_id) FILTER (WHERE n.work_id IS NOT NULL)
             FROM new_rows n JOIN sources so ON so.id = n.source_id
            WHERE so.role IS DISTINCT FROM ''traveller'''
    INTO p, w;
  PERFORM mark_places(p);
  PERFORM mark_works(w);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS records_mark_insert ON records;
CREATE TRIGGER records_mark_insert
  AFTER INSERT ON records REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_records();

-- a fame the fame step wrote marks its place, so the crowding recounts around it at the commit
DROP TRIGGER IF EXISTS membership_fame_mark_insert ON membership_fame;
CREATE TRIGGER membership_fame_mark_insert
  AFTER INSERT ON membership_fame REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_touched('place_id', '', '');

DROP TRIGGER IF EXISTS membership_fame_mark_update ON membership_fame;
CREATE TRIGGER membership_fame_mark_update
  AFTER UPDATE ON membership_fame REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_touched('place_id', '', '');

DROP TRIGGER IF EXISTS records_mark_update ON records;
CREATE TRIGGER records_mark_update
  AFTER UPDATE ON records REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_touched('place_id', 'work_id', 'status,place_id,work_id,missing_since');

-- an admission question answered or its answer undone settles its place: a put-back is read from it (settle_memberships())
DROP TRIGGER IF EXISTS questions_mark_answer ON questions;
CREATE TRIGGER questions_mark_answer
  AFTER UPDATE ON questions REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_touched('place_id', '', 'answer');

DROP TRIGGER IF EXISTS places_mark_merge ON places;
CREATE TRIGGER places_mark_merge
  AFTER UPDATE ON places REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT WHEN (current_user <> 'tyr_settle') EXECUTE FUNCTION mark_touched('id,merged_into_id', '', 'merged_into_id');

DROP TRIGGER IF EXISTS works_mark_merge ON works;
CREATE TRIGGER works_mark_merge
  AFTER UPDATE ON works REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT WHEN (current_user <> 'tyr_settle') EXECUTE FUNCTION mark_touched('', 'id,merged_into_id', 'merged_into_id');


-- A version marks its statement's subject and the subject it names (a whole, a venue): a retraction is an update of
-- the same row, so the whole a part leaves is marked too. An accepted version reaches the travellers holding them at
-- the commit; a proposed one, or its refusal, moves nothing a reader is shown, so it is settled (its question) and
-- reaches no one. A traveller's version that is not accepted (a report, a source of the role 'traveller') marks
-- nothing: the registry lets a traveller report only what settle reads of no proposal (traveller_reports: whether
-- anything is there), the queue reads the proposal as it stands, and a curator's acceptance marks the place, so a
-- traveller's report runs no settle in its commit (mark_records()). Like every statement trigger's set statement, it is
-- planned when it runs (EXECUTE), on the size of the rows the writing statement holds.
CREATE OR REPLACE FUNCTION mark_versions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
  pr int[];
  wr int[];
BEGIN
  EXECUTE 'SELECT array_agg(DISTINCT x.p) FILTER (WHERE x.p IS NOT NULL AND v.status <> ''accepted''),
                  array_agg(DISTINCT x.w) FILTER (WHERE x.w IS NOT NULL AND v.status <> ''accepted''),
                  array_agg(DISTINCT x.p) FILTER (WHERE x.p IS NOT NULL AND v.status = ''accepted''),
                  array_agg(DISTINCT x.w) FILTER (WHERE x.w IS NOT NULL AND v.status = ''accepted'')
             FROM new_rows v JOIN claims c ON c.id = v.claim_id JOIN sources so ON so.id = c.source_id
            CROSS JOIN LATERAL (VALUES (c.place_id, c.work_id), (v.value_place_id, v.value_work_id)) x(p, w)
            WHERE v.status = ''accepted'' OR so.role IS DISTINCT FROM ''traveller'''
    INTO p, w, pr, wr;
  PERFORM mark_places(p, false, false);
  PERFORM mark_works(w, false);
  PERFORM mark_places(pr);
  PERFORM mark_works(wr);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS claim_versions_mark_insert ON claim_versions;
CREATE TRIGGER claim_versions_mark_insert
  AFTER INSERT ON claim_versions REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_versions();

DROP TRIGGER IF EXISTS claim_versions_mark_update ON claim_versions;
CREATE TRIGGER claim_versions_mark_update
  AFTER UPDATE ON claim_versions REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_versions();


-- A statement's rank, or its subject moved by a merge, marks the subject and every subject its current versions name.
CREATE OR REPLACE FUNCTION mark_claims() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
BEGIN
  EXECUTE 'WITH ch AS (
             SELECT n.id, n.place_id AS np, n.work_id AS nw, o.place_id AS op, o.work_id AS ow
               FROM new_rows n JOIN old_rows o ON o.id = n.id
              WHERE (n.rank, n.place_id, n.work_id) IS DISTINCT FROM (o.rank, o.place_id, o.work_id))
           SELECT array_agg(DISTINCT x.p) FILTER (WHERE x.p IS NOT NULL), array_agg(DISTINCT x.w) FILTER (WHERE x.w IS NOT NULL)
             FROM ch
             LEFT JOIN claim_versions v ON v.claim_id = ch.id AND v.retracted_at IS NULL
            CROSS JOIN LATERAL (VALUES (ch.np, ch.nw), (ch.op, ch.ow), (v.value_place_id, v.value_work_id)) x(p, w)'
    INTO p, w;
  PERFORM mark_places(p);
  PERFORM mark_works(w);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS claims_mark ON claims;
CREATE TRIGGER claims_mark
  AFTER UPDATE ON claims REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_claims();


-- A register change is an input: a source's priority and role order the shown rule and its kind names its records'
-- memberships, so every subject it states about is settled again; a kind's crowding or going live settles the places
-- in it (ADR-0172), and so does its rule of what its ticks paint, hold captive or are walked, whose settle reaches the
-- travellers holding those places at each batch's commit. The change names them for the worker (settle_later) and commits at once; the worker settles them
-- in batches (settle_later_batch()), so re-applying a rule to Places of worship's 7,600 memberships is a background
-- job, never one transaction (ADR-0122).
CREATE OR REPLACE FUNCTION mark_register() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'sources' THEN
    INSERT INTO settle_later (place_id)
    SELECT DISTINCT r.place_id FROM records r WHERE r.source_id = NEW.id AND r.place_id IS NOT NULL ORDER BY 1;
    INSERT INTO settle_later (work_id)
    SELECT DISTINCT r.work_id FROM records r WHERE r.source_id = NEW.id AND r.work_id IS NOT NULL ORDER BY 1;
  ELSE
    INSERT INTO settle_later (place_id) SELECT m.place_id FROM memberships m WHERE m.kind_id = NEW.id ORDER BY 1;
  END IF;
  RETURN NULL;
END $$;

-- The worker's call for a register change's re-application (ADR-0122): takes the oldest n subjects named (settle_later),
-- the one worker's (draw_region_sets()), marks them for this transaction's settle at its commit, and answers how many it
-- took. The worker calls it, each call a transaction, until it answers 0; what is left is the count of settle_later.
CREATE OR REPLACE FUNCTION settle_later_batch(n int) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
  k int;
BEGIN
  WITH t AS (SELECT s.id FROM settle_later s ORDER BY s.id LIMIT n),
       d AS (DELETE FROM settle_later s USING t WHERE s.id = t.id RETURNING s.place_id, s.work_id)
  SELECT array_agg(DISTINCT d.place_id) FILTER (WHERE d.place_id IS NOT NULL),
         array_agg(DISTINCT d.work_id) FILTER (WHERE d.work_id IS NOT NULL), count(*)::int
    INTO p, w, k FROM d;
  PERFORM mark_places(p);
  PERFORM mark_works(w);
  RETURN k;
END $$;

DROP TRIGGER IF EXISTS sources_mark ON sources;
CREATE TRIGGER sources_mark
  AFTER UPDATE OF priority, kind_id, role ON sources
  FOR EACH ROW WHEN ((OLD.priority, OLD.kind_id, OLD.role) IS DISTINCT FROM (NEW.priority, NEW.kind_id, NEW.role))
  EXECUTE FUNCTION mark_register();

DROP TRIGGER IF EXISTS kinds_mark ON kinds;
CREATE TRIGGER kinds_mark
  AFTER UPDATE OF crowd_limit, crowd_radius_m, crowd_exempt_types, live, tick_paints, captive, verb ON kinds
  FOR EACH ROW WHEN ((OLD.crowd_limit, OLD.crowd_radius_m, OLD.crowd_exempt_types, OLD.live, OLD.tick_paints, OLD.captive, OLD.verb) IS DISTINCT FROM
                    (NEW.crowd_limit, NEW.crowd_radius_m, NEW.crowd_exempt_types, NEW.live, NEW.tick_paints, NEW.captive, NEW.verb))
  EXECUTE FUNCTION mark_register();


-- A hand-over (ADR-0102): a place a kind refused is handed to a work, its identifier with it, and the record
-- that names the identifier follows it with its statements (the Perseus's name and picture become the work's). A
-- statement that cannot be a work's (its membership in Public art, its outline) is kept moot, read by nothing; undoing
-- the move moves all of it back. The move writer inserts the move; this does the rest, in its order: the statements,
-- the record, then the identifier, which passes through a state one of the paired keys refuses, so it defers the four
-- to the commit and leaves them so: a move writer that deferred them for a batch of its own (two hand-overs and a merge
-- in one curator's step) keeps its deferral. A record a question is open on is not handed over (the question is
-- answered first).
CREATE OR REPLACE FUNCTION hand_over_follow() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  back boolean := TG_OP = 'UPDATE';
  p int := NEW.from_place_id;
  w int := NEW.to_work_id;
  recs int[];
BEGIN
  IF NEW.cause <> 'hand_over' OR (back AND (OLD.undone_at IS NOT NULL OR NEW.undone_at IS NULL)) THEN
    RETURN NULL;
  END IF;
  SELECT array_agg(r.id) INTO recs FROM records r
   WHERE r.identifier_id = NEW.identifier_id AND CASE WHEN back THEN r.work_id = w ELSE r.place_id = p END;
  IF NOT back AND EXISTS (SELECT 1 FROM questions q WHERE q.record_id = ANY (recs) AND q.closed_at IS NULL) THEN
    RAISE EXCEPTION 'a record with an open question is not handed over: answer it first' USING ERRCODE = 'check_violation';
  END IF;
  SET CONSTRAINTS claims_record_place_fkey, claims_record_work_fkey, records_identifier_place_fkey, records_identifier_work_fkey DEFERRED;
  IF NOT back THEN
    UPDATE claims c SET place_id = NULL, work_id = w WHERE c.record_id = ANY (recs);
    UPDATE records r SET place_id = NULL, work_id = w WHERE r.id = ANY (recs);
    UPDATE identifiers i SET place_id = NULL, work_id = w WHERE i.id = NEW.identifier_id;
  ELSE
    UPDATE claims c SET work_id = NULL, place_id = p WHERE c.record_id = ANY (recs);
    UPDATE records r SET work_id = NULL, place_id = p WHERE r.id = ANY (recs);
    UPDATE identifiers i SET work_id = NULL, place_id = p WHERE i.id = NEW.identifier_id;
  END IF;
  PERFORM mark_places(ARRAY[p], true);
  PERFORM mark_works(ARRAY[w]);
  RETURN NULL;
END $$;

-- a hand-over moves the record and its statements with the identifier, and its undo moves them back
DROP TRIGGER IF EXISTS identifier_moves_follow ON identifier_moves;
CREATE TRIGGER identifier_moves_follow
  AFTER INSERT OR UPDATE OF undone_at ON identifier_moves
  FOR EACH ROW WHEN (NEW.cause = 'hand_over')
  EXECUTE FUNCTION hand_over_follow();


-- A region key re-pointed (a merge onto the same ground, a re-import, ADR-0219) or emptied (its region deleted)
-- marks what names it, with its ground: a placed_in is placement's input.
CREATE OR REPLACE FUNCTION mark_region_keys() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
BEGIN
  EXECUTE 'SELECT array_agg(DISTINCT c.place_id) FILTER (WHERE c.place_id IS NOT NULL), array_agg(DISTINCT c.work_id) FILTER (WHERE c.work_id IS NOT NULL)
             FROM new_rows k JOIN old_rows o ON o.id = k.id
              AND (o.region_id, o.canon_region_id) IS DISTINCT FROM (k.region_id, k.canon_region_id)
             JOIN claim_versions v ON v.value_region_key = k.id JOIN claims c ON c.id = v.claim_id'
    INTO p, w;
  PERFORM mark_places(p, true);
  PERFORM mark_works(w);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS region_keys_mark ON region_keys;
CREATE TRIGGER region_keys_mark
  AFTER UPDATE ON region_keys REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION mark_region_keys();
