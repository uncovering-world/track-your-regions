-- model.sql § 15, works: the settled columns of a work and the venues it stands in.

-- Settles works: their cached columns, in one grouped pass, and where they are held. Every venue whose holdings
-- moved here is settled again, the one a work left and the one it reached, and every venue of a work whose iconic mark
-- or kind answer moved: a venue's crowding exemption (ADR-0173), its masterpiece and the kinds a work's
-- answer carries it into (#1753, ADR-0084) are read from them. Where they are held is settle_work_venues().
CREATE OR REPLACE FUNCTION settle_works(ids int[]) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  today  int := today_day();
  turned int[];           -- the works whose iconic mark or kind answer moved
BEGIN
  IF ids IS NULL OR cardinality(ids) = 0 THEN
    RETURN;
  END IF;
  PERFORM 1 FROM works WHERE id = ANY (ids) ORDER BY id FOR NO KEY UPDATE;
  -- its own work table (own_work_tables(), as settle()'s)
  IF NOT own_work_tables('settle_work_shown') THEN
    CREATE TEMP TABLE settle_work_shown ON COMMIT DELETE ROWS AS SELECT * FROM shown_claims WITH NO DATA;
    CREATE INDEX settle_work_shown_work_field ON settle_work_shown (work_id, field);
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_work_shown(LIKE shown_claims)');
  DELETE FROM settle_work_shown;
  INSERT INTO settle_work_shown SELECT * FROM shown_claims WHERE work_id = ANY (ids);
  -- a copy is a copy_of with no role; a version the artist made again makes no set of copies (#1733, #2138)
  WITH x AS (
      SELECT b.id, gr.name, gr.picture_url, gr.picture_credit, coalesce(gr.makers, '{}') AS makers,
             coalesce(gr.is_iconic, false) AS is_iconic, cp.work_id IS NOT NULL AS has_copies,
             coalesce(gr.kinds, '{}') AS kind_answers
        FROM unnest(ids) b(id)
        LEFT JOIN (
          SELECT sh.work_id,
                 (array_agg(sh.value_text ORDER BY (sh.shown_days @> today) DESC, upper(sh.shown_days) DESC NULLS FIRST, sh.version_id DESC)
                    FILTER (WHERE sh.field = 'name'))[1] AS name,
                 (array_agg(sh.value_text ORDER BY sh.version_id) FILTER (WHERE sh.field = 'picture'))[1] AS picture_url,
                 (array_agg(sh.credit ORDER BY sh.version_id) FILTER (WHERE sh.field = 'picture'))[1] AS picture_credit,
                 array_agg(sh.value_text ORDER BY sh.version_id) FILTER (WHERE sh.field = 'maker') AS makers,
                 bool_or(sh.field = 'iconic') AS is_iconic,
                 array_agg(DISTINCT sh.kind_id ORDER BY sh.kind_id) FILTER (WHERE sh.field = 'kind_answer' AND NOT sh.withdrawn) AS kinds
            FROM settle_work_shown sh WHERE sh.field IN ('name', 'picture', 'maker', 'iconic', 'kind_answer') GROUP BY sh.work_id) gr
          ON gr.work_id = b.id
        LEFT JOIN (SELECT DISTINCT ev.value_work_id AS work_id FROM eligible_versions ev
                    WHERE ev.value_work_id = ANY (ids) AND ev.field = 'copy_of' AND ev.role IS NULL AND NOT ev.withdrawn) cp
          ON cp.work_id = b.id),
  up AS (
    UPDATE works w SET name = x.name, picture_url = x.picture_url, picture_credit = x.picture_credit, makers = x.makers,
                       is_iconic = x.is_iconic, has_copies = x.has_copies, kind_answers = x.kind_answers
      FROM x JOIN works o ON o.id = x.id   -- o: the row as it stood
     WHERE w.id = x.id
       AND (w.name, w.picture_url, w.picture_credit, w.makers, w.is_iconic, w.has_copies, w.kind_answers)
           IS DISTINCT FROM (x.name, x.picture_url, x.picture_credit, x.makers, x.is_iconic, x.has_copies, x.kind_answers)
    RETURNING w.id, (o.is_iconic, o.kind_answers) IS DISTINCT FROM (x.is_iconic, x.kind_answers) AS turned)
  SELECT array_agg(up.id) FILTER (WHERE up.turned) INTO turned FROM up;
  PERFORM settle_work_venues(ids, turned);
END $$;

-- Where the works ids are held (work_venues), from their shown held_at statements (settle_work_shown), and the
-- venues to settle again: those a work left or reached here, and every venue of a work in turned.
CREATE OR REPLACE FUNCTION settle_work_venues(ids int[], turned int[]) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  held   work_venues[];   -- the works' venues as they stood before this call
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_work_shown(LIKE shown_claims)');
  held := ARRAY(SELECT wv FROM work_venues wv WHERE wv.work_id = ANY (ids));
  DELETE FROM work_venues WHERE work_id = ANY (ids);
  INSERT INTO work_venues (work_id, place_id, days, on_loan)
  SELECT sh.work_id, sh.value_place_id, range_agg(sh.shown_days), coalesce(bool_or(sh.role = 'loan'), false)
    FROM settle_work_shown sh WHERE sh.field = 'held_at' AND sh.value_place_id IS NOT NULL
   GROUP BY sh.work_id, sh.value_place_id;
  PERFORM mark_places(ARRAY(
    SELECT DISTINCT x.place_id FROM (
        (SELECT h.work_id, h.place_id, h.days, h.on_loan FROM unnest(held) h
         EXCEPT SELECT wv.work_id, wv.place_id, wv.days, wv.on_loan FROM work_venues wv WHERE wv.work_id = ANY (ids))
        UNION ALL
        (SELECT wv.work_id, wv.place_id, wv.days, wv.on_loan FROM work_venues wv WHERE wv.work_id = ANY (ids)
         EXCEPT SELECT h.work_id, h.place_id, h.days, h.on_loan FROM unnest(held) h)
        UNION ALL
        SELECT wv.work_id, wv.place_id, wv.days, wv.on_loan FROM work_venues wv WHERE wv.work_id = ANY (turned)) x));
END $$;
