-- model.sql § 13, deleting a view: what it clears of the catalogue's data and where the ticks on its regions move.

-- Deleting a view takes the catalogue's data on it and never a traveller's tick. ADR-0219 d6 is the
-- maintainer's ruling that moving or asking replaces the refusal of #764, with one refusal left; ADR-0225 d39, the
-- session's, would delete the ticks, and the later decision does not bind over the maintainer's.
-- So the world-view writer (db/worldViewWriter.ts) calls move_view_ticks() in the delete's transaction, and the
-- delete then takes the curator scopes on its regions here; the placements go with the regions by their cascading
-- key, and a statement that named one of its regions keeps its region key, emptied, which the queue asks about
-- again. A tick move_view_ticks() found nowhere to move stays, and region_keys_held refuses
-- the delete, which the writer names to the admin. A traveller's own view goes with its
-- owner's erasure whole: their ticks on it (no one else's can be there: visits_fit) and its keys, so no region
-- name of theirs is left behind.
CREATE OR REPLACE FUNCTION world_view_delete_clears_derived() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM curator_assignments a USING region_keys k JOIN regions r ON r.id = k.region_id
   WHERE k.id = a.region_key_id AND r.world_view_id = OLD.id;
  IF OLD.kind = 'traveller' THEN
    DELETE FROM visits v USING region_keys k
     WHERE k.id = v.region_key_id AND k.world_view_id = OLD.id
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = OLD.owner_user_id);
    DELETE FROM region_keys k
     WHERE k.world_view_id = OLD.id AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.region_key_id = k.id);
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS world_view_delete_clears_derived ON world_views;
CREATE TRIGGER world_view_delete_clears_derived
  BEFORE DELETE ON world_views
  FOR EACH ROW EXECUTE FUNCTION world_view_delete_clears_derived();


-- Where a tick on a region of a view that goes moves to (ADR-0219 d6): the canon region holding all of its ground
-- (its one leaf, or the Stage 1 region its leaves share), else the smallest open region of another view whose ground
-- reaches all of those leaves. A tick on a closed region stays on a closed region (the Estonian SSR is never
-- carried to today's Estonia): only a closed region of another view holding its leaves takes it. NULL: nowhere, the
-- one refusal.
CREATE OR REPLACE FUNCTION tick_successor(region integer, OUT canon_region_id int, OUT release_id smallint, OUT view_region_id int, OUT counted boolean)
LANGUAGE sql STABLE AS $$
  WITH me AS (SELECT g.world_view_id, g.ended FROM regions g WHERE g.id = region),
  rc AS (SELECT rc.canon_region_id, w.derived_release_id AS release_id, rc.whole
           FROM region_canon rc JOIN regions g ON g.id = rc.region_id JOIN world_views w ON w.id = g.world_view_id
          WHERE rc.region_id = region),
  stage1 AS (
    SELECT DISTINCT coalesce(crr.parent_region_id, rc.canon_region_id) AS id, rc.release_id
      FROM rc JOIN canon_region_releases crr ON crr.release_id = rc.release_id AND crr.region_id = rc.canon_region_id),
  canon AS (
    SELECT CASE WHEN (SELECT count(*) FROM rc) = 1 THEN (SELECT rc.canon_region_id FROM rc)
                WHEN (SELECT count(*) FROM stage1) = 1 THEN (SELECT id FROM stage1) END AS id,
           (SELECT max(rc.release_id) FROM rc) AS rel,
           (SELECT count(*) FROM rc) = 1 AS one),
  other AS (
    SELECT o.region_id FROM region_canon o JOIN regions g ON g.id = o.region_id CROSS JOIN me
     WHERE g.ended = me.ended AND g.world_view_id <> me.world_view_id AND o.canon_region_id IN (SELECT rc.canon_region_id FROM rc)
     GROUP BY o.region_id HAVING count(DISTINCT o.canon_region_id) = (SELECT count(*) FROM rc)
     ORDER BY (SELECT count(*) FROM region_canon z WHERE z.region_id = o.region_id), o.region_id LIMIT 1),
  -- a closed region's tick never lands on the canon of today
  landing AS (SELECT CASE WHEN NOT me.ended THEN canon.id END AS id, canon.rel, canon.one FROM canon CROSS JOIN me)
  SELECT l.id, CASE WHEN l.id IS NOT NULL THEN l.rel END,
         CASE WHEN l.id IS NULL THEN (SELECT other.region_id FROM other) END,
         l.id IS NOT NULL AND l.one
    FROM landing l
   WHERE EXISTS (SELECT 1 FROM rc)
$$;

-- Moves the tick p_visit onto the key p_key, naming the change p_change (its own where it keeps one, NULL for none):
-- where the traveller holds a tick on p_key already, the two become one (fold_visit()), the kept tick naming p_change
-- where it names none; returns the tick left. It runs as tyr_settle, so its statements are no traveller's own: they
-- mark the traveller (visits_follow() reads current_user, as places_mark_merge does), never derive them in the
-- deletion's transaction.
CREATE OR REPLACE FUNCTION move_tick(p_visit int, p_key int, p_change int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  kept int;
BEGIN
  SELECT o.id INTO kept FROM visits v JOIN visits o ON o.user_id = v.user_id AND o.region_key_id = p_key AND o.id <> v.id
   WHERE v.id = p_visit;
  IF kept IS NULL THEN
    UPDATE visits v SET region_key_id = p_key, region_change_id = p_change, updated_at = now() WHERE v.id = p_visit;
    RETURN p_visit;
  END IF;
  UPDATE visits v SET region_change_id = coalesce(v.region_change_id, p_change) WHERE v.id = kept AND p_change IS NOT NULL;
  PERFORM fold_visit(kept, p_visit);
  RETURN kept;
END $$;

-- Moves every tick on the regions of a view that is about to be deleted (ADR-0219 d6), in the delete's
-- transaction: to a canon tick on the leaf its ground lies on, counted; to the Stage 1 region its leaves share, or a
-- region of another view, lighter, naming the old region through its change row and offering the leaves it lay on
-- ("Wine regions is gone: which of these were you in?"). Every move writes its change row, the region's history; a
-- counted tick asks nothing and names none. The tick moves to the key of where it lands, made when there is
-- none. Two ticks of one traveller landing on one region become one visit (fold_visit(): ADR-0046 d5, ADR-0219
-- d6), still asked where either was. Returns each tick and where it went; nothing is a tick nothing covers, which
-- the writer names and the delete refuses. A rare event for the travellers whose ticks it moves: its tick statements
-- are settle's own (move_tick()), so they mark them (visits_follow()), once each however many moved their ticks.
CREATE OR REPLACE FUNCTION move_view_ticks(world_view integer)
RETURNS TABLE (visit_id integer, from_region integer, to_canon_region integer, to_region integer, counted boolean)
LANGUAGE plpgsql AS $$
DECLARE
  t record;
  s record;
  ch int;
  k int;
BEGIN
  FOR t IN SELECT v.id, v.user_id, v.region_change_id, rk.region_id, r.name FROM visits v JOIN region_keys rk ON rk.id = v.region_key_id
             JOIN regions r ON r.id = rk.region_id
            WHERE r.world_view_id = move_view_ticks.world_view ORDER BY rk.region_id, v.id LOOP
    SELECT * INTO s FROM tick_successor(t.region_id);
    visit_id := t.id; from_region := t.region_id; to_canon_region := s.canon_region_id; to_region := s.view_region_id;
    counted := s.counted;
    IF s.canon_region_id IS NULL AND s.view_region_id IS NULL THEN
      RETURN NEXT;
      CONTINUE;
    END IF;
    INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id,
                                successor_canon_region_id, successor_release_id)
    VALUES ((SELECT g.world_view_id FROM regions g WHERE g.id = s.view_region_id), NULL, t.name, 'redrawn', 'view_deleted',
            s.view_region_id, s.canon_region_id, s.release_id)
    RETURNING id INTO ch;
    INSERT INTO region_change_results (change_id, canon_region_id, release_id)
    SELECT ch, rc.canon_region_id, w.derived_release_id
      FROM region_canon rc JOIN regions g ON g.id = rc.region_id JOIN world_views w ON w.id = g.world_view_id
     WHERE rc.region_id = t.region_id
    ON CONFLICT DO NOTHING;
    IF s.canon_region_id IS NOT NULL THEN
      INSERT INTO region_keys (canon_region_id, label)
      SELECT s.canon_region_id, coalesce(canon_region_name(s.canon_region_id), t.name)
      ON CONFLICT (canon_region_id) WHERE canon_region_id IS NOT NULL DO NOTHING;
      SELECT rk.id INTO k FROM region_keys rk WHERE rk.canon_region_id = s.canon_region_id;
    ELSE
      k := region_view_key(s.view_region_id);
    END IF;
    visit_id := move_tick(t.id, k, CASE WHEN s.counted THEN t.region_change_id ELSE coalesce(t.region_change_id, ch) END);
    RETURN NEXT;
  END LOOP;
END $$;
