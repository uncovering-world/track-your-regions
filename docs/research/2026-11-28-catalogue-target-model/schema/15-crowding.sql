-- model.sql § 15, crowding: settle()'s count of the points around a place, the pins, the rivals and who is crowded.

-- settle_crowding()'s work tables, a row type each: the call makes each table of its type, and each step that reads
-- one states it to the checker by it (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no IF NOT
-- EXISTS.
DO $$ BEGIN
    IF to_regtype('settle_pins_row') IS NULL THEN
        CREATE TYPE settle_pins_row AS (kind_id smallint, type text, g geometry, r int, moved boolean);
        CREATE TYPE settle_rivals_row AS (place_id int, kind_id smallint, type text, fame real, pin text, g geometry);
    END IF;
END $$;

-- settle()'s step 5, the crowding (below), over its own work tables (own_work_tables()): the points to recount
-- around (settle_crowding_pins()), the rivals of their area (settle_crowding_rivals()), then the count
-- (settle_crowding_count()).
CREATE OR REPLACE FUNCTION settle_crowding(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  -- 5. Crowding (ADR-0172, ADR-0173, ADR-0179, ADR-0180): of the places of one type of a crowded kind offered today,
  --    one with crowd_limit places of strictly higher fame within crowd_radius_m is kept out of lists, maps and counts.
  --    A curator's 'list' pin keeps a place in and above every unpinned one, 'shadow' keeps it out and counts it
  --    nowhere; a place holding a shown work, an exempt type and a place with no fame yet are never crowded out and
  --    never counted. Only what moved is recounted: the memberships of s whose point, state, type, fame or pin moved,
  --    where they stand and where they stood, and their neighbours; the rivals of that area are read once into a
  --    session table indexed by kind, type and point.
  IF NOT own_work_tables('settle_pins', 'settle_rivals') THEN
    CREATE TEMP TABLE settle_pins (LIKE settle_pins_row) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE settle_rivals (LIKE settle_rivals_row) ON COMMIT DELETE ROWS;
    CREATE INDEX settle_rivals_kind_type_g ON settle_rivals USING gist (kind_id, type, g);
  END IF;
  PERFORM plpgsql_check_pragma('table: settle_pins(LIKE settle_pins_row)', 'table: settle_rivals(LIKE settle_rivals_row)');
  DELETE FROM settle_pins; DELETE FROM settle_rivals;
  PERFORM settle_crowding_pins(s);
  PERFORM settle_crowding_rivals();
  PERFORM settle_crowding_count(s);
END $$;

-- The crowding's pins: each point a membership of s in a crowded kind stands at, and, where its point, state, type,
-- fame or pin moved, where it stood (moved), against what settle_scope() read before (settle_before).
CREATE OR REPLACE FUNCTION settle_crowding_pins(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_pins(LIKE settle_pins_row)', 'table: settle_before(LIKE settle_before_row)');
  INSERT INTO settle_pins (kind_id, type, g, r, moved)
  SELECT DISTINCT mv.kind_id, x.type, x.g, kk.crowd_radius_m, true
    FROM (SELECT coalesce(n.kind_id, b.kind_id) AS kind_id, n.type AS ntype, n.location AS nloc, b.type AS btype, b.location AS bloc
            FROM (SELECT m.place_id, m.kind_id, coalesce(m.type, '') AS type, coalesce(p.location, p.proposed_location) AS location,
                         concat_ws('|', m.state, m.offered_days @> today, m.type, f.fame, m.crowding_pin, m.holds_works) AS crowd
                    FROM memberships m JOIN places p ON p.id = m.place_id
                    LEFT JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id
                   WHERE m.place_id = ANY (s)) n
            FULL JOIN (SELECT * FROM settle_before WHERE kind_id IS NOT NULL) b ON b.place_id = n.place_id AND b.kind_id = n.kind_id
           WHERE n.place_id IS NULL OR b.place_id IS NULL OR n.crowd IS DISTINCT FROM b.crowd
              OR n.location IS DISTINCT FROM b.location) mv
    JOIN kinds kk ON kk.id = mv.kind_id AND kk.crowd_limit IS NOT NULL
   CROSS JOIN LATERAL (VALUES (mv.ntype, mv.nloc), (mv.btype, mv.bloc)) x(type, g)
   WHERE x.g IS NOT NULL
  UNION ALL
  -- every membership of s in a crowded kind is recounted, so its rivals are read too, moved or not
  SELECT m.kind_id, coalesce(m.type, ''), coalesce(p.location, p.proposed_location), kk.crowd_radius_m, false
    FROM memberships m JOIN places p ON p.id = m.place_id JOIN kinds kk ON kk.id = m.kind_id AND kk.crowd_limit IS NOT NULL
   WHERE m.place_id = ANY (s) AND coalesce(p.location, p.proposed_location) IS NOT NULL;
END $$;

-- The crowding's rivals: the admitted places offered today, with a fame, around the pins (settle_pins), which the
-- count reads by kind, type and point.
CREATE OR REPLACE FUNCTION settle_crowding_rivals() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
  ncells int;      -- the occupied 0.2-degree cells of the crowding pins
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_pins(LIKE settle_pins_row)', 'table: settle_rivals(LIKE settle_rivals_row)');
  -- the area: each 0.2-degree cell holding a pin, widened by twice the radius (a pin's neighbour counts its own
  -- neighbours); past 400 occupied cells, the pins' whole extent, read once. Each box is a probe of the point index,
  -- each place found a probe of its membership's key (LIMIT 1).
  SELECT count(DISTINCT ST_SnapToGrid(g, 0.2))::int INTO ncells FROM settle_pins;
  INSERT INTO settle_rivals (place_id, kind_id, type, fame, pin, g)
  SELECT DISTINCT ON (m.place_id, m.kind_id) m.place_id, m.kind_id, coalesce(m.type, ''), m.fame, m.crowding_pin, p.location
    FROM (SELECT DISTINCT ST_Expand(c.cell, 0.1 + reach_deg(2 * c.r, abs(ST_Y(c.cell)) + 0.1),
                                    0.1 + reach_deg(2 * c.r, 0)) AS box, c.kind_id
            FROM (SELECT DISTINCT ST_SnapToGrid(g, 0.2) AS cell, kind_id, r FROM settle_pins) c
           WHERE ncells <= 400
          UNION ALL
          SELECT ST_Expand(ST_Extent(g)::geometry, reach_deg(2 * max(r), max(abs(ST_Y(g)))),
                           reach_deg(2 * max(r), 0)), kind_id
            FROM settle_pins WHERE ncells > 400 GROUP BY kind_id) c
   CROSS JOIN LATERAL (SELECT p.id, p.location FROM places p WHERE p.location && c.box) p
   CROSS JOIN LATERAL (
     SELECT m.place_id, m.kind_id, m.type, f.fame, m.crowding_pin FROM memberships m JOIN kinds kk ON kk.id = m.kind_id
       JOIN membership_fame f ON f.place_id = m.place_id AND f.kind_id = m.kind_id
      WHERE m.place_id = p.id AND m.kind_id = c.kind_id AND m.state = 'admitted' AND m.offered_days @> today
        AND f.fame IS NOT NULL AND NOT m.holds_works AND m.crowding_pin IS DISTINCT FROM 'shadow'
        AND NOT (coalesce(m.type, '') = ANY (kk.crowd_exempt_types)) LIMIT 1) m;
END $$;

-- The crowding's count: every membership near a moved pin and every one of s in a crowded kind is counted against the
-- rivals (settle_rivals), and its crowded mark and count written where they moved. A rival outside s whose crowded mark
-- moved is listed again on the maps after the commit's loop (settle_lists_due, settle_node_lists()): a place crowded out
-- is offered on no day.
CREATE OR REPLACE FUNCTION settle_crowding_count(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
  rivals int[];
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_pins(LIKE settle_pins_row)', 'table: settle_rivals(LIKE settle_rivals_row)');
  WITH affected AS (
    SELECT n.place_id, n.kind_id
      FROM settle_pins pin
     CROSS JOIN LATERAL (
       SELECT rv.place_id, rv.kind_id FROM settle_rivals rv
        WHERE pin.moved AND rv.kind_id = pin.kind_id AND rv.type = pin.type
          AND rv.g && ST_Expand(pin.g, reach_deg(pin.r, ST_Y(pin.g)), reach_deg(pin.r, 0))
          AND ST_DWithin(rv.g::geography, pin.g::geography, pin.r)
       OFFSET 0) n                                -- a probe of the index per pin, never a join of the two tables
    UNION
    SELECT m.place_id, m.kind_id FROM memberships m JOIN kinds kk ON kk.id = m.kind_id AND kk.crowd_limit IS NOT NULL
     WHERE m.place_id = ANY (s)),
  cand AS (
    -- a waiting arrival is a candidate too, at its proposed point, against admitted rivals only
    SELECT a.place_id, a.kind_id, coalesce(m.type, '') AS type, f.fame, m.crowding_pin AS pin, coalesce(p.location, p.proposed_location) AS g,
           kk.crowd_radius_m AS r, kk.crowd_limit AS lim,
           (m.state = 'admitted' AND m.offered_days @> today OR m.state = 'waiting')
           AND coalesce(p.location, p.proposed_location) IS NOT NULL AND NOT m.holds_works
           AND NOT (coalesce(m.type, '') = ANY (kk.crowd_exempt_types)) AS eligible, m.crowded AS was
      FROM affected a JOIN memberships m USING (place_id, kind_id)
      LEFT JOIN membership_fame f USING (place_id, kind_id)
      JOIN kinds kk ON kk.id = a.kind_id JOIN places p ON p.id = a.place_id),
  -- the rule's count, its own pin left out and the others' read (ADR-0180), kept for a pinned place too
  counted AS (
    SELECT c.place_id, c.kind_id, n.better, c.was,
           coalesce(c.eligible AND (c.pin IS NOT DISTINCT FROM 'shadow' OR (c.pin IS NULL AND n.better >= c.lim)), false) AS crowded
      FROM cand c
     CROSS JOIN LATERAL (
       SELECT CASE WHEN c.eligible AND c.fame IS NOT NULL THEN (
             SELECT count(*)::int FROM settle_rivals rv
              WHERE rv.kind_id = c.kind_id AND rv.type = c.type AND rv.place_id <> c.place_id
                AND rv.g && ST_Expand(c.g, reach_deg(c.r, ST_Y(c.g)), reach_deg(c.r, 0))
                AND ST_DWithin(rv.g::geography, c.g::geography, c.r)
                AND (rv.pin IS NOT DISTINCT FROM 'list' OR rv.fame > c.fame)) END AS better) n),
  moved AS (
    UPDATE memberships m SET crowded = c.crowded, better_near = c.better
      FROM counted c
     WHERE m.place_id = c.place_id AND m.kind_id = c.kind_id
       AND (m.crowded, m.better_near) IS DISTINCT FROM (c.crowded, c.better)
    RETURNING m.place_id, c.crowded <> c.was AS flipped)
  SELECT array_agg(DISTINCT moved.place_id) INTO rivals FROM moved WHERE moved.flipped AND NOT moved.place_id = ANY (s);
  PERFORM plpgsql_check_pragma('table: settle_lists_due(LIKE settle_lists_due_row)');
  INSERT INTO settle_lists_due (place_id) SELECT x FROM unnest(rivals) x;
END $$;
