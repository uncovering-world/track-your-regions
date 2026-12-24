-- What a change of a world view's regions leaves to do (#494, ADR-0323). Every place of the view may lie
-- elsewhere once a region's outline is written, redrawn or cleared, or a region is made, moved under
-- another or deleted. The commit of such a change places nothing, unlike a place's own (ADR-0283
-- decision 2.3, 19-derived-at-commit.sql): a member edit clears its region's outline and those above it,
-- and a computation that may take an hour writes them back, so at that commit every place of Tuscany would
-- leave Tuscany until somebody computed it. The change marks its world view here, and the backend places
-- every place of a marked view again once its outlines stand
-- (backend/src/services/sync/regionChangePlacement.ts).

-- The changes of regions no placement has read yet, one row a statement. Only ever added to by a writer of
-- regions, so two of them never wait for one another. A placement of every place of the view takes out
-- those it saw as it began, in its own transaction: one that fails keeps them, and a change made while it
-- runs is left for the next.
CREATE TABLE IF NOT EXISTS region_change_marks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    world_view_id integer NOT NULL
        CONSTRAINT region_change_marks_world_view_id_fkey REFERENCES world_views(id) ON DELETE CASCADE,
    -- when the statement ran, on the clock and not at its transaction's start: whether an editor is still
    -- at work is read from it
    marked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_region_change_marks_world_view ON region_change_marks (world_view_id, marked_at DESC);
COMMENT ON TABLE region_change_marks IS 'The changes of a world view''s regions, an outline or a place in the tree, that no placement has read yet (#494, ADR-0323). Written by regions_made_mark, regions_changed_mark and regions_gone_mark; read by services/sync/regionChangePlacement.ts and emptied by a placement of every place of the view (services/sync/regionAssignmentService.ts).';

-- Class (b): a region that came to be marks its world view, outline or none: its parent is a leaf no
-- longer, and only a leaf is looked in first.
CREATE OR REPLACE FUNCTION regions_made_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO region_change_marks (world_view_id) SELECT DISTINCT n.world_view_id FROM made n;
  RETURN NULL;
END;
$$;

-- Class (b): a region that went marks its world view. One that goes with its world view marks nothing:
-- the view is gone already, and its marks with it.
CREATE OR REPLACE FUNCTION regions_gone_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO region_change_marks (world_view_id)
  SELECT v.id FROM world_views v WHERE v.id IN (SELECT o.world_view_id FROM gone o);
  RETURN NULL;
END;
$$;

-- Class (b): a region whose outline, parent or world view is another than before marks its world view, and
-- one moved to another marks both. A write that leaves them as they were, a name, a colour or a rung the
-- map draws, marks nothing, and neither does an outline computed again to the same points. The outlines are
-- compared exactly, by a function named with its schema (trg_regions_geom_invalidates_parent,
-- 01-schema.sql). An outline the statement did not write is the same stored value, and is not read: a colour
-- over every region of a world view reads none of them. Closing a region marks nothing here: the places
-- around it are placed at that commit (mark_region_ground()).
CREATE OR REPLACE FUNCTION regions_changed_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO region_change_marks (world_view_id)
  SELECT DISTINCT v.id FROM before o JOIN after n ON n.id = o.id
   CROSS JOIN LATERAL (VALUES (o.world_view_id), (n.world_view_id)) v (id)
   WHERE o.world_view_id <> n.world_view_id
      OR o.parent_region_id IS DISTINCT FROM n.parent_region_id
      OR (o.geom IS NULL) <> (n.geom IS NULL)
      OR CASE WHEN pg_column_toast_chunk_id(o.geom) = pg_column_toast_chunk_id(n.geom) THEN false
              ELSE NOT public.ST_OrderingEquals(o.geom, n.geom) END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_regions_made_mark ON regions;
CREATE TRIGGER trg_regions_made_mark
    AFTER INSERT ON regions REFERENCING NEW TABLE AS made
    FOR EACH STATEMENT EXECUTE FUNCTION regions_made_mark();
DROP TRIGGER IF EXISTS trg_regions_gone_mark ON regions;
CREATE TRIGGER trg_regions_gone_mark
    AFTER DELETE ON regions REFERENCING OLD TABLE AS gone
    FOR EACH STATEMENT EXECUTE FUNCTION regions_gone_mark();
DROP TRIGGER IF EXISTS trg_regions_changed_mark ON regions;
CREATE TRIGGER trg_regions_changed_mark
    AFTER UPDATE ON regions REFERENCING OLD TABLE AS before NEW TABLE AS after
    FOR EACH STATEMENT EXECUTE FUNCTION regions_changed_mark();
