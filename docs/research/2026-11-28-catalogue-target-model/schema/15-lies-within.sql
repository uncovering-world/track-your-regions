-- model.sql § 15, what lies within what: the pairs that stand, written where they differ.

-- settle_lies_within()'s work table's row type (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no
-- IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('settle_within_row') IS NULL THEN
        CREATE TYPE settle_within_row AS (inner_id int, outer_id int, basis text);
    END IF;
END $$;

-- settle()'s step 7, what lies within what (below), over its own work table (own_work_tables()): the pairs that stand
-- (within_pairs()), written where they differ.
CREATE OR REPLACE FUNCTION settle_lies_within(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
BEGIN
  -- 7. What lies within what: a point or an outline inside another place's outline,
  --    only inside a place offered today or a part of a whole (a component is shown on its whole's card, in no kind of
  --    its own: a village on Mandø lies within the Danish Wadden Sea, and a tick there counts it in the site's k of N);
  --    never a pair a shown part_of links; never a whole or a component inside by
  --    its point alone, but a shown within statement puts any place inside (basis 'stated', the Praetorium of
  --    Cologne, a component of the Lower German Limes, inside the Archäologische Zone), of basis 'only_inside' where
  --    the statement's role says the place is seen only inside the other; a curator's "no value" within
  --    is the refusal, remembered as that statement; two equal outlines are one row of basis
  --    'mutual', which the queue asks as an identity question.
  --    Read for every place settled, not only where the ground moved: a part_of statement and an outer place's offer
  --    are inputs too; only the rows that differ are written. One row per pair, its basis the first by name: mutual,
  --    only_inside, outline, point, stated (mutual, which the queue asks; only_inside before geometry, since a visit to
  --    the outer place reads it as a visit to the inner one).
  IF NOT own_work_tables('settle_within') THEN
    CREATE TEMP TABLE settle_within (LIKE settle_within_row) ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_within(LIKE settle_within_row)');
  DELETE FROM settle_within;
  INSERT INTO settle_within (inner_id, outer_id, basis)
  SELECT w.inner_id, w.outer_id, w.basis FROM within_pairs(s, today) w;
  DELETE FROM lies_within lw WHERE (lw.inner_id = ANY (s) OR lw.outer_id = ANY (s))
     AND NOT EXISTS (SELECT 1 FROM settle_within w WHERE (w.inner_id, w.outer_id, w.basis) = (lw.inner_id, lw.outer_id, lw.basis));
  INSERT INTO lies_within (inner_id, outer_id, basis) SELECT w.inner_id, w.outer_id, w.basis FROM settle_within w
  ON CONFLICT DO NOTHING;
END $$;

-- The candidates of what lies within what for the places s, on either side: a point inside an outline (no whole and
-- no component by its point alone), an outline within an outline (mutual where they are equal), and a shown within
-- statement of either place (only_inside where its role says so, else stated).
CREATE OR REPLACE FUNCTION within_candidates(s int[], today int) RETURNS TABLE (i int, o int, basis text)
LANGUAGE sql STABLE AS $$
  SELECT i.id AS i, o.id AS o, 'point' AS basis
    FROM places i JOIN places o ON o.outline && i.location AND o.id <> i.id AND o.merged_into_id IS NULL AND ST_Intersects(o.outline, i.location)
   WHERE (i.id = ANY (s) OR o.id = ANY (s)) AND i.merged_into_id IS NULL AND i.outline IS NULL AND i.location IS NOT NULL
     AND NOT i.has_parts
     AND NOT EXISTS (SELECT 1 FROM eligible_versions ev WHERE ev.place_id = i.id AND ev.field = 'part_of' AND ev.role = 'component'
                        AND NOT ev.withdrawn)
  UNION
  SELECT i.id, o.id, CASE WHEN ST_Equals(i.outline, o.outline) THEN 'mutual' ELSE 'outline' END
    FROM places i JOIN places o ON o.outline && i.outline AND o.id <> i.id AND o.merged_into_id IS NULL AND ST_Within(i.outline, o.outline)
   WHERE (i.id = ANY (s) OR o.id = ANY (s)) AND i.merged_into_id IS NULL AND i.outline IS NOT NULL
  UNION
  SELECT sw.place_id, sw.value_place_id, CASE WHEN sw.role = 'only_inside' THEN 'only_inside' ELSE 'stated' END
    FROM shown_claims sw JOIN places i ON i.id = sw.place_id AND i.merged_into_id IS NULL
   WHERE sw.place_id = ANY (s) AND sw.field = 'within' AND sw.shown_days @> today AND sw.value_place_id <> sw.place_id
  UNION
  SELECT sw.place_id, sw.value_place_id, CASE WHEN sw.role = 'only_inside' THEN 'only_inside' ELSE 'stated' END
    FROM shown_claims sw JOIN places i ON i.id = sw.place_id AND i.merged_into_id IS NULL
   WHERE sw.value_place_id = ANY (s) AND sw.field = 'within' AND sw.shown_days @> today AND sw.value_place_id <> sw.place_id
$$;

-- What lies within what for the places s, read on the day today: of the candidates (within_candidates()), the pairs
-- whose outer place is offered or a part of a whole, one row for two equal outlines, none a shown part_of links or a
-- curator refused, and none of basis mutual a curator answered; one row per pair, its basis the first by name.
CREATE OR REPLACE FUNCTION within_pairs(s int[], today int) RETURNS TABLE (inner_id int, outer_id int, basis text)
LANGUAGE sql STABLE AS $$
  SELECT c.i, c.o, min(c.basis) FROM within_candidates(s, today) c
   WHERE (EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = c.o AND m.offered_days @> today)
          OR EXISTS (SELECT 1 FROM whole_leaves wl WHERE wl.leaf_id = c.o))
     -- one row for two equal outlines: toward the one a reader is shown, the lower id where both are
     AND NOT (c.basis = 'mutual' AND c.i > c.o
              AND (EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = c.i AND m.offered_days @> today)
                   OR EXISTS (SELECT 1 FROM whole_leaves wl WHERE wl.leaf_id = c.i)))
     AND (c.basis IN ('stated', 'only_inside') OR NOT EXISTS (
            SELECT 1 FROM eligible_versions ev WHERE ev.field = 'part_of' AND NOT ev.withdrawn
               AND ((ev.place_id = c.i AND ev.value_place_id = c.o) OR (ev.place_id = c.o AND ev.value_place_id = c.i))))
     -- a curator's "no value" within, the refusal of the pair (#2125)
     AND NOT EXISTS (SELECT 1 FROM eligible_versions ev WHERE ev.field = 'within' AND ev.withdrawn AND ev.curator
                        AND ev.place_id = c.i AND ev.value_place_id = c.o)
     -- two equal outlines are one place or two until a curator says which lies in which: a curator's shown within
     -- between them answers it, and the pair's row is that statement's (the national museum seen only inside Castel
     -- Sant'Angelo), so a row of basis mutual is a pair no curator has answered
     AND NOT (c.basis = 'mutual'
              AND EXISTS (SELECT 1 FROM shown_claims sw
                           WHERE sw.place_id IN (c.i, c.o) AND sw.value_place_id IN (c.i, c.o) AND sw.field = 'within'
                             AND sw.curator AND sw.shown_days @> today))
   GROUP BY c.i, c.o
$$;
