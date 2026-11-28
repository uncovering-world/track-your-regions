-- model.sql § 14, a place's or a work's merge and the identifiers that follow it: the fold, its warrant and its
--   faults, the identifiers' own guards.

-- A place or a work is folded (merged_into_id) into a standing one of its kind, and only on a curator's "same" to the
-- two: for two places their pair question, or a series candidate and the place its answer names; for two works their
-- pair question. A merge is a curator's whatever the two are, so a whole and two parts of one whole need nothing more,
-- and no shape is asked (ADR-0218 d13: a duplicate Canal du Midi folds into the canal on the curator's word, locks or
-- none). The fold is held to its moves both ways (ADR-0086): a folded subject holds no identifier, its records and
-- statements having moved to the survivor with their identifiers (each by a merge move naming that "same",
-- identifiers_guard), or it held none, and none is written on it after (identifiers_guard); and it is unfolded only
-- once no merge move from it is live, so the curator's
-- undo of the moves and the unfold land in one transaction. Aachen Cathedral's second record, unfolded by a writer
-- alone, would leave its moves live and a traveller's tick on a place with no record; folded again with its
-- identifiers left on it, its record would sit on a folded place and Aachen would be a place of worship nowhere. A fold
-- re-pointed to where its own target was folded follows that fold (merge_repoint()). Checked at the commit, so the
-- moves, the identifiers and the fold are written in any order; a row changed again in the transaction is judged by
-- its last change.
CREATE OR REPLACE FUNCTION merge_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  is_place boolean := TG_TABLE_NAME = 'places';
  fault    text;
BEGIN
  IF NEW.merged_into_id IS NOT DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.merged_into_id END)
     OR subject_fold(is_place, NEW.id) IS DISTINCT FROM NEW.merged_into_id THEN
    RETURN NULL;
  END IF;
  fault := CASE WHEN NEW.merged_into_id IS NULL THEN unfold_fault(TG_TABLE_NAME, NEW.id)
                ELSE fold_fault(TG_TABLE_NAME, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.merged_into_id END, NEW.merged_into_id) END;
  IF fault IS NOT NULL THEN
    RAISE EXCEPTION '%', fault USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- a fold and an unfold are a curator's, held to the merge's moves, at the commit
DROP TRIGGER IF EXISTS places_merge_guard ON places;
CREATE CONSTRAINT TRIGGER places_merge_guard
  AFTER INSERT OR UPDATE OF merged_into_id ON places
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION merge_guard();

DROP TRIGGER IF EXISTS works_merge_guard ON works;
CREATE CONSTRAINT TRIGGER works_merge_guard
  AFTER INSERT OR UPDATE OF merged_into_id ON works
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION merge_guard();


-- Where a place or a work is folded as the commit finds it: merge_guard() judges a row by its last change.
CREATE OR REPLACE FUNCTION subject_fold(is_place boolean, id int) RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN is_place THEN (SELECT p.merged_into_id FROM places p WHERE p.id = subject_fold.id)
              ELSE (SELECT w.merged_into_id FROM works w WHERE w.id = subject_fold.id) END
$$;

-- merge_guard()'s unfold: a place or a work is unfolded only once no merge move from it is live (identifier_moves), so
-- the curator's undo of the moves and the unfold land in one transaction. tbl names its table (places, works). The
-- fault's words, or NULL.
CREATE OR REPLACE FUNCTION unfold_fault(tbl text, id int) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT format('%s %s is unfolded only with a curator''s undo of its merge moves (identifier_moves)', tbl, id)
   WHERE EXISTS (SELECT 1 FROM identifier_moves m
                  WHERE CASE WHEN tbl = 'places' THEN m.from_place_id ELSE m.from_work_id END = unfold_fault.id
                    AND m.cause = 'merge' AND m.undone_at IS NULL)
$$;

-- What warrants a fold (merge_guard()): the fold of the subject it was folded into (a repoint, merge_repoint()), or a
-- curator's "same" to the two: for two places their pair question or a series candidate and the place its answer
-- names, for two works their pair question.
CREATE OR REPLACE FUNCTION fold_warranted(is_place boolean, id int, old_into int, new_into int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(subject_fold(is_place, old_into) = new_into, false)
      OR EXISTS (SELECT 1 FROM questions q
                  WHERE q.answer = 'same' AND q.ask IN ('pair', CASE WHEN is_place THEN 'series' END)
                    AND least(fold_warranted.id, new_into)
                        = CASE WHEN is_place THEN least(q.place_id, q.other_place_id) ELSE least(q.work_id, q.other_work_id) END
                    AND greatest(fold_warranted.id, new_into)
                        = CASE WHEN is_place THEN greatest(q.place_id, q.other_place_id) ELSE greatest(q.work_id, q.other_work_id) END)
$$;
-- merge_guard()'s fold: into a standing subject; on a curator's "same" to the two, or along the fold of its own target
-- (merge_repoint()); the serial object survives its fold with a kind's place of its item (ADR-0218 d14: the Churches
-- of Chiloé take in Places of worship's place of the group, never the other way, so the site keeps its parts and its
-- list's record; a repoint is held to it as a fold is, since the fold it carries may be of the same commit); and with
-- its identifiers moved to the survivor by merge moves. tbl names its table (places, works). The fault's words, or
-- NULL.
CREATE OR REPLACE FUNCTION fold_fault(tbl text, id int, old_into int, new_into int) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN subject_fold(tbl = 'places', new_into) IS NOT NULL THEN format('%s %s is folded into one folded itself', tbl, id)
    WHEN NOT fold_warranted(tbl = 'places', id, old_into, new_into)
      THEN format('%s %s is folded into %s only on a curator''s "same" to the two', tbl, id, new_into)
    WHEN tbl = 'places' AND EXISTS (SELECT 1 FROM places f JOIN places s ON s.id = new_into
                                     WHERE f.id = fold_fault.id AND f.is_serial AND NOT s.is_serial)
      THEN format('place %s is a serial object: the kind''s place %s folds into it, never it into the kind''s place', id, new_into)
    WHEN EXISTS (SELECT 1 FROM identifiers i WHERE CASE WHEN tbl = 'places' THEN i.place_id ELSE i.work_id END = fold_fault.id)
      THEN format('%s %s is folded into %s only with its identifiers moved there by merge moves (identifier_moves)', tbl, id, new_into)
    END
$$;


-- A fold into a subject that is itself folded moves the folds into it along (A into B, then B into C makes A into C),
-- so merged_into_id is always one step from a standing place or work, as every reader resolves it.
CREATE OR REPLACE FUNCTION merge_repoint() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'places' THEN
    UPDATE places p SET merged_into_id = NEW.merged_into_id WHERE p.merged_into_id = NEW.id;
  ELSE
    UPDATE works w SET merged_into_id = NEW.merged_into_id WHERE w.merged_into_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS places_merge_repoint ON places;
CREATE TRIGGER places_merge_repoint
  AFTER UPDATE OF merged_into_id ON places
  FOR EACH ROW WHEN (NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
  EXECUTE FUNCTION merge_repoint();

DROP TRIGGER IF EXISTS works_merge_repoint ON works;
CREATE TRIGGER works_merge_repoint
  AFTER UPDATE OF merged_into_id ON works
  FOR EACH ROW WHEN (NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
  EXECUTE FUNCTION merge_repoint();


-- An identifier changes subject only with a curator's move of it (identifier_moves: a merge, a separation, a
-- hand-over) or that move's undo, written in the same transaction, so every move is in the history and can be undone
-- (ADR-0086): a writer folding two churches into one or handing a third place's item to the survivor leaves
-- the trace a curator's undo reads, or writes nothing. A merge moves an identifier between the two subjects whose
-- "same" its move names (a place pair's answer carries no merge of two works). No identifier stands on a folded place
-- or work, written there or moved there, since its records follow it (their key names its subject) onto a place no
-- reader shows: a run's writer holding the id of Aachen Cathedral's folded duplicate, read before the fold, writes the
-- new item of the cathedral on Aachen itself, and a curator's undo of a merge's moves unfolds the place in the same
-- transaction (merge_guard). A curator's word on an id (decided_at) holds its role until a new
-- word replaces it, so neither settle nor a run turns Baalbek's item, which a curator said only refers to the whole,
-- back into one that identifies (ADR-0143 d5). Checked at the commit, so the move and its row are written in either
-- order, and a row is judged where the commit finds it.
CREATE OR REPLACE FUNCTION identifiers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fault text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- nested, so settle's turn of a role (it reads no moves) plans no read of them
    IF (OLD.place_id, OLD.work_id) IS DISTINCT FROM (NEW.place_id, NEW.work_id) THEN
      fault := identifier_move_fault(OLD, NEW);
      IF fault IS NOT NULL THEN
        RAISE EXCEPTION '%', fault USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF OLD.decided_at IS NOT NULL AND OLD.role <> NEW.role AND NEW.decided_at IS NOT DISTINCT FROM OLD.decided_at THEN
      RAISE EXCEPTION 'identifier % holds a curator''s word: only a new word changes its role', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
    IF (OLD.place_id, OLD.work_id) IS NOT DISTINCT FROM (NEW.place_id, NEW.work_id) THEN
      RETURN NULL;
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM identifiers i JOIN places p ON p.id = i.place_id WHERE i.id = NEW.id AND p.merged_into_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM identifiers i JOIN works w ON w.id = i.work_id WHERE i.id = NEW.id AND w.merged_into_id IS NOT NULL) THEN
    RAISE EXCEPTION 'identifier % stands on a folded place or work: it is written on the one it was folded into, and a merge''s undo unfolds its subject in the same transaction', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- an identifier changes subject only with its move, stands on no folded place or work, written or moved there, and a
-- curator's word holds its role until a new word
DROP TRIGGER IF EXISTS identifiers_guard ON identifiers;
CREATE CONSTRAINT TRIGGER identifiers_guard
  AFTER INSERT OR UPDATE OF place_id, work_id, role ON identifiers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION identifiers_guard();


-- identifiers_guard()'s move: an identifier changes subject only with a curator's move of it, or that move's undo,
-- written in the same transaction (identifier_moves), and a merge moves it only between the two subjects whose "same"
-- its move names (a place pair's answer carries no merge of two works). The fault's words, or NULL.
CREATE OR REPLACE FUNCTION identifier_move_fault(o identifiers, n identifiers) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM identifier_moves m
                      WHERE m.identifier_id = n.id
                        AND ((m.moved_at = now() AND m.undone_at IS NULL
                              AND (m.from_place_id, m.from_work_id, m.to_place_id, m.to_work_id)
                                  IS NOT DISTINCT FROM (o.place_id, o.work_id, n.place_id, n.work_id))
                          OR (m.undone_at = now()
                              AND (m.from_place_id, m.from_work_id, m.to_place_id, m.to_work_id)
                                  IS NOT DISTINCT FROM (n.place_id, n.work_id, o.place_id, o.work_id))))
      THEN format('identifier %s moves only with a curator''s move of it (identifier_moves)', n.id)
    WHEN EXISTS (SELECT 1 FROM identifier_moves m LEFT JOIN questions q ON q.id = m.question_id
                  WHERE m.identifier_id = n.id AND m.moved_at = now() AND m.undone_at IS NULL AND m.cause = 'merge'
                    AND NOT coalesce(q.answer = 'same'
                                     AND ((q.ask IN ('pair', 'series')
                                           AND least(q.place_id, q.other_place_id) = least(m.from_place_id, m.to_place_id)
                                           AND greatest(q.place_id, q.other_place_id) = greatest(m.from_place_id, m.to_place_id))
                                       OR (q.ask = 'pair'
                                           AND least(q.work_id, q.other_work_id) = least(m.from_work_id, m.to_work_id)
                                           AND greatest(q.work_id, q.other_work_id) = greatest(m.from_work_id, m.to_work_id))), false))
      THEN format('identifier %s is merged only between the two subjects whose "same" its move names', n.id)
    END
$$;

-- An identifier is never deleted but where a merge brings the same id to its subject in the same transaction, which
-- keeps one row (identifiers_once_per_place: the Khajuraho temples' item, on the site that referred to it), and a
-- curator's word on the row deleted stands on the row kept; any other removal is a curator's word, the role removed,
-- so no run takes a curator's item off (ADR-0200 d4). Checked at the commit, since the merge deletes the row before it
-- moves the id in.
CREATE OR REPLACE FUNCTION identifiers_delete_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM identifiers i JOIN identifier_moves m ON m.identifier_id = i.id
                  WHERE i.scheme = OLD.scheme AND i.value = OLD.value
                    AND m.cause = 'merge' AND m.moved_at = now() AND m.undone_at IS NULL
                    AND ((OLD.place_id IS NOT NULL AND i.place_id = OLD.place_id AND m.to_place_id = OLD.place_id)
                      OR (OLD.work_id IS NOT NULL AND i.work_id = OLD.work_id AND m.to_work_id = OLD.work_id))
                    AND (OLD.decided_at IS NULL OR i.decided_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'identifier % (% %) is deleted only where a merge brings the same id to its subject, a curator''s word on it kept: a removal is a curator''s word', OLD.id, OLD.scheme, OLD.value
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- an identifier is deleted only where a merge brings the same id to its subject, a curator's word on it kept
DROP TRIGGER IF EXISTS identifiers_delete_guard ON identifiers;
CREATE CONSTRAINT TRIGGER identifiers_delete_guard
  AFTER DELETE ON identifiers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION identifiers_delete_guard();
