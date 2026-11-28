-- model.sql § 14, what holds for a session or a scope: the work tables of a definer's functions are its own, and a
--   curator's scope on a traveller's own view is its owner's alone.

-- The work tables of a function that runs as tyr_settle (settle()'s steps, settle_works(), settle_nodes(),
-- place_places(), derive_view(), and, once a release, derive_release() and build_canon_shapes()) are its own: made once a session, by the first call
-- that finds them missing (own_work_tables() answers whether they all stand), and emptied by every commit (ON COMMIT
-- DELETE ROWS), so a settling commit after a session's first writes no row of the system catalogue for them, where a
-- table made per transaction writes its columns, types and dependencies there and deletes them at every commit; and
-- a thousand calls in one transaction hold the locks one call does. A call empties what an earlier call of its transaction left with DELETE, which writes no
-- catalogue row (the transaction's first call finds them empty); a loop within a call, and a function its callers call
-- set after set in one transaction (sibling_rungs()), empties with TRUNCATE, which gives the table a new file once a
-- transaction and truncates in place after that, where the rows a DELETE leaves are scanned by every later call. No function drops one, so none
-- raises the notice a DROP of a missing table does.
-- A table under one of their names that another role made, which could hold forged rows or carry its maker's trigger,
-- refuses the call: no session can make a table tyr_settle owns, nor add a trigger to one, so once this passes, a
-- table of the name that stands is the function's own.
CREATE OR REPLACE FUNCTION own_work_tables(VARIADIC names text[]) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname = ANY (names)
                AND c.relowner <> current_user::regrole) THEN
    RAISE EXCEPTION 'a work table of % was made by another role: %', current_user, array_to_string(names, ', ')
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (SELECT count(*) FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relname = ANY (names))
         = cardinality(names);
END $$;



-- A curator's scope on a traveller's own view's region is its owner's alone (anyone else's would hold the private
-- map and refuse its owner's erasure, as another person's tick would: visits_fit).
CREATE OR REPLACE FUNCTION curator_assignments_fit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM region_keys rk JOIN world_views w ON w.id = rk.world_view_id
              WHERE rk.id = NEW.region_key_id AND w.kind = 'traveller' AND w.owner_user_id <> NEW.user_id) THEN
    RAISE EXCEPTION 'region key % is on another traveller''s own map: no one else''s scope names it', NEW.region_key_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS curator_assignments_fit ON curator_assignments;
CREATE TRIGGER curator_assignments_fit
  BEFORE INSERT OR UPDATE OF user_id, region_key_id ON curator_assignments
  FOR EACH ROW WHEN (NEW.region_key_id IS NOT NULL)
  EXECUTE FUNCTION curator_assignments_fit();
