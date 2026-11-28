-- model.sql § 16, a traveller's state stored (ADR-0219 d9 as narrowed): a traveller's write, the catalogue's events
--   that derive a traveller again, and the check that what is stored is what a derivation gives.
--
-- What the readers of a traveller read is derived state the database keeps (traveller_ticks, traveller_reach,
-- traveller_ground, traveller_paint, traveller_seen and its ground, traveller_walked), filled by the rules that compose
-- it (visit_groups(), reach_of(), visit_ground_of(), visit_paint_of(), seen_of(), where_ground(), walked_of()) and read
-- as rows. Travellers tick, answer and edit trips far more often than a release goes live or
-- a catalogue run moves a place, so the cost sits on the rare writes:
--   - a traveller's write derives again, on the ground their rows stand on, only what the write touched: the tick
--     groups of the visits it wrote, closed over the groups they leave and join, the ticks answering them and answered
--     by them, and the regions those rows paint with the regions holding them (traveller_write());
--   - a catalogue event (a rare one: a run's batch, a curator's change, a release, a merge, a view or a key moved, a day
--     passing a bound) marks the travellers holding what it touched (reach_travellers(), travellers_reached(), by the
--     stored rows' indexes), and a background pass derives each marked traveller again whole, one traveller a
--     transaction (settle_traveller(), rederive_traveller()). A traveller's own write, a report on a place among them,
--     reaches no other traveller: a report marks nothing and settles nothing in its commit (mark_records(),
--     mark_versions()), so it waits on no run's batch and on no derivation; a curator's acceptance of it is the
--     catalogue event that marks the place's holders.
-- A traveller's rows and their state row (traveller_state, naming its basis: the release epoch, the release today
-- reads, the day, the time axis) are replaced together under the state row's lock, so a reader reads them whole, and
-- until a derivation commits the rows before it, stale and whole, never a mix of two grounds; a dated read pairs them
-- with the release their basis reads for the day (traveller_release_on()). A traveller writing while the background
-- derives them waits for none of it (a whole derivation: about 5.5 s for the target's heaviest, about 3,000 ticks, and
-- about 9.6 s at the budgets' margin): the write finds their state row held, stores its fact and marks them, and the
-- next pass takes them before every other marked traveller (traveller_write(), settle_traveller()).

-- Every stored row of a traveller, taken: a traveller derived again whole, and an erased one (traveller_state_erased()).
-- The one statement of which tables hold a traveller's stored state: a table that holds it is deleted from here.
CREATE OR REPLACE FUNCTION traveller_drop_rows(p_user int) RETURNS void LANGUAGE sql AS $$
  DELETE FROM traveller_ticks t WHERE t.user_id = p_user;
  DELETE FROM traveller_reach r WHERE r.user_id = p_user;
  DELETE FROM traveller_ground g WHERE g.user_id = p_user;
  DELETE FROM traveller_paint p WHERE p.user_id = p_user;
  DELETE FROM traveller_ground_pov x WHERE x.user_id = p_user;
  DELETE FROM traveller_paint_pov x WHERE x.user_id = p_user;
  DELETE FROM traveller_seen s WHERE s.user_id = p_user;
  DELETE FROM traveller_seen_ground s WHERE s.user_id = p_user;
  DELETE FROM traveller_walked w WHERE w.user_id = p_user;
$$;

-- An erased traveller's rows name places a person visited, so they go with the account as the visits do: the state row
-- and the marks by their keys on users, and every stored row with the state row, taken by traveller_drop_rows() alone.
CREATE OR REPLACE FUNCTION traveller_state_erased() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM traveller_drop_rows(OLD.user_id);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS traveller_state_erased ON traveller_state;
CREATE TRIGGER traveller_state_erased
  AFTER DELETE ON traveller_state
  FOR EACH ROW EXECUTE FUNCTION traveller_state_erased();

-- The visits whose tick groups a write of the visits p_visits derives again: those visits, every visit of a stored group
-- holding one of them (the group it leaves), and every visit of a stored group on the referent one of them now names
-- (the group it joins: a tick on a place folded into a ticked one, a tick on a place tied to a ticked work).
CREATE OR REPLACE FUNCTION tick_closure(p_user int, p_visits int[]) RETURNS int[]
LANGUAGE sql STABLE AS $$
  WITH n AS (SELECT x.place_id, x.work_id FROM visit_groups(p_user, p_visits) x)
  SELECT coalesce(array_agg(DISTINCT s.id), '{}') FROM (
    SELECT unnest(p_visits) AS id
    UNION ALL
    SELECT unnest(t.visit_ids) FROM traveller_ticks t WHERE t.user_id = p_user AND t.visit_ids && p_visits
    UNION ALL
    SELECT unnest(t.visit_ids) FROM n JOIN traveller_ticks t ON t.place_id = n.place_id AND t.user_id = p_user
    UNION ALL
    SELECT unnest(t.visit_ids) FROM n JOIN traveller_ticks t ON t.work_id = n.work_id AND t.user_id = p_user
    UNION ALL
    SELECT o.id FROM visits v JOIN visits o ON o.user_id = v.user_id AND o.own_point_location = v.own_point_location
     WHERE v.id = ANY (p_visits) AND v.own_point_location IS NOT NULL) s
$$;

-- The traveller's stored ticks one answer away from the ticks p_ticks: those that answered them (p_back: a tick with a
-- side or a where one of them is), or those they answered.
CREATE OR REPLACE FUNCTION answer_ticks(p_user int, p_ticks int[], p_back boolean) RETURNS int[]
LANGUAGE sql STABLE AS $$
  WITH v AS (SELECT unnest(t.visit_ids) AS id FROM traveller_ticks t WHERE t.user_id = p_user AND t.id = ANY (p_ticks)),
  o AS (SELECT a.visit_id AS id FROM v JOIN visit_answers a ON a.answer_visit_id = v.id WHERE p_back
        UNION
        SELECT a.answer_visit_id FROM v JOIN visit_answers a ON a.visit_id = v.id WHERE NOT p_back AND a.answer_visit_id IS NOT NULL)
  SELECT coalesce(array_agg(DISTINCT t.id), '{}') FROM o JOIN traveller_ticks t ON t.visit_ids @> ARRAY[o.id] AND t.user_id = p_user
$$;

-- The traveller's tick groups and reach derived again for the visits p_visits (every one when NULL): the
-- groups taken (gone) and those written (made).
CREATE OR REPLACE FUNCTION traveller_derive_ticks(p_user int, p_day int, p_visits int[], OUT gone int[], OUT made int[])
LANGUAGE plpgsql AS $$
DECLARE
  vs int[] := CASE WHEN p_visits IS NOT NULL THEN tick_closure(p_user, p_visits) END;
BEGIN
  WITH x AS (DELETE FROM traveller_ticks t WHERE t.user_id = p_user AND (vs IS NULL OR t.visit_ids && vs) RETURNING t.id)
  SELECT coalesce(array_agg(x.id), '{}') INTO gone FROM x;
  WITH x AS (INSERT INTO traveller_ticks (user_id, id, visit_ids, place_id, work_id, seen_work_id)
             SELECT p_user, g.id, g.visit_ids, g.place_id, g.work_id, g.seen_work_id FROM visit_groups(p_user, vs) g
             RETURNING traveller_ticks.id)
  SELECT coalesce(array_agg(x.id), '{}') INTO made FROM x;
  DELETE FROM traveller_reach r WHERE r.user_id = p_user AND (vs IS NULL OR r.tick_id = ANY (gone));
  INSERT INTO traveller_reach (user_id, tick_id, place_id, ticked_id)
  SELECT p_user, r.tick_id, r.place_id, r.ticked_id FROM reach_of(p_user, p_day, CASE WHEN vs IS NOT NULL THEN made END) r;
END $$;

-- The traveller's ground derived again over their time axis for the tick groups made (every one when p_all) and
-- taken for those gone: the ticks whose rows are written again are those made, closed back over answers twice (a
-- side's tick, the tick it is a side of, a sighting at that tick, whose rows read whether its sides lie on different
-- leaves), and the derivation reads them with the ticks they answer, twice over. Returns the regions whose paint the
-- rows move, with the regions holding them in any release of the axis (a several row paints the region its leaves
-- share).
CREATE OR REPLACE FUNCTION traveller_derive_ground(p_user int, p_gone int[], p_made int[], p_all boolean)
RETURNS int[] LANGUAGE plpgsql AS $$
DECLARE
  b int := (SELECT x.basis_id FROM traveller_state x WHERE x.user_id = p_user);
  rs int[];
  fs int[];
  regs int[];
BEGIN
  IF NOT p_all THEN
    rs := p_made || answer_ticks(p_user, p_made, true);
    rs := rs || answer_ticks(p_user, rs, true);
    fs := rs || answer_ticks(p_user, rs, false);
    fs := fs || answer_ticks(p_user, fs, false);
  END IF;
  WITH x AS (DELETE FROM traveller_ground s WHERE s.user_id = p_user AND (p_all OR s.visit_id = ANY (p_gone || rs)) RETURNING s.region_id)
  SELECT array_agg(DISTINCT x.region_id) INTO regs FROM x;
  WITH x AS (INSERT INTO traveller_ground (user_id, visit_id, region_id, state, place_id, view_region_id, own_point, trip_days, valid_days)
             SELECT p_user, d.visit_id, d.region_id, d.state, d.place_id, d.view_region_id, d.own_point, d.trip_days, d.valid_days
               FROM ground_over_time(p_user, b, neutral_pov(), CASE WHEN NOT p_all THEN rs END, fs) d
             RETURNING traveller_ground.region_id)
  SELECT regs || array_agg(DISTINCT x.region_id) INTO regs FROM x;
  RETURN coalesce(regs, '{}') || basis_parents(b, regs);
END $$;

-- The regions holding the regions p_regions in any release of the basis p_basis's axis: a several row paints the region
-- its leaves share, so a region's paint moves with its leaves' rows.
CREATE OR REPLACE FUNCTION basis_parents(p_basis int, p_regions int[]) RETURNS int[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(SELECT DISTINCT crr.parent_region_id FROM traveller_basis_stretches s
                 JOIN canon_region_releases crr ON crr.release_id = s.release_id AND crr.region_id = ANY (p_regions)
                WHERE s.basis_id = p_basis AND crr.parent_region_id IS NOT NULL) $$;

-- Whether a point of view reads a region of a release otherwise than the canon's view does (attributions_on(): a
-- view's own row where it states one, else the release's own, p_own): Crimea under Ukraine's. Two probes of
-- attributions_pkey, so a traveller's dated trips ask it of the regions they stood on alone.
CREATE OR REPLACE FUNCTION pov_disputes_region(p_pov smallint, p_rel smallint, p_own smallint, p_region int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT (SELECT row(e.country_id, e.no_country_basis) FROM attributions e
           WHERE e.release_id = p_rel AND e.region_id = p_region AND e.pov_id IN (p_pov, p_own)
           ORDER BY e.pov_id = p_pov DESC LIMIT 1)
         IS DISTINCT FROM
         (SELECT row(e.country_id, e.no_country_basis) FROM attributions e
           WHERE e.release_id = p_rel AND e.region_id = p_region AND e.pov_id IN (neutral_pov(), p_own)
           ORDER BY e.pov_id = neutral_pov() DESC LIMIT 1)
$$;

-- The regions a point of view disputes in each live release (pov_disputes_region()). Most views a reader may pick
-- state rows only where they dispute a region, so it reads those rows alone, and the canon's rows only of a release
-- that speaks as another (a provider's reading): of one that speaks as the canon, a region the view states nothing
-- for reads alike under both.
CREATE OR REPLACE FUNCTION pov_disputes(p_pov smallint) RETURNS TABLE (release_id smallint, region_id int)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT r.id, a.region_id
    FROM canon_releases r JOIN attributions a ON a.release_id = r.id
     AND a.pov_id IN (p_pov, CASE WHEN r.own_pov_id IS DISTINCT FROM neutral_pov() THEN neutral_pov() END)
   WHERE r.state = 'live' AND pov_disputes_region(p_pov, r.id, r.own_pov_id, a.region_id)
$$;


-- The exceptions a point of view p_pov makes to the stored ground of the ticks p_ticks over the traveller's time
-- axis, derived from the ticks p_read: in each stretch, the rows its ground adds and those it drops; a row over the
-- days of every stretch that agrees on it, joined. A view reads a tick otherwise only through a dated trip's place
-- standing, in some live release, on a region the view disputes (pov_disputes_region(), asked of the regions those
-- places stood on alone; country_changed() reads the countries of the trip's leaves then and of the place's leaves in
-- the stretch's release): a traveller none of whose dated trips does is not derived.
CREATE OR REPLACE FUNCTION pov_exceptions(p_user int, p_pov smallint, p_ticks int[], p_read int[])
RETURNS TABLE (added boolean, visit_id int, region_id int, state text, place_id int, view_region_id int, own_point boolean, valid_days int4range)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT EXISTS (SELECT 1 FROM visit_trip_places(p_user, 0, p_read) tq JOIN place_canon pc ON pc.place_id = tq.place_id
                             JOIN canon_releases r ON r.id = pc.release_id AND r.state = 'live'
                            WHERE tq.dated AND pov_disputes_region(p_pov, r.id, r.own_pov_id, pc.region_id)) AS touches),
  s AS (SELECT u.days, u.release_id AS rel, u.read_day AS rd FROM traveller_state x JOIN traveller_basis_stretches u ON u.basis_id = x.basis_id
         CROSS JOIN t WHERE x.user_id = p_user AND t.touches),
  n AS (SELECT DISTINCT s.days, g.visit_id, g.region_id, g.state::text AS state, g.place_id, g.view_region_id, g.own_point
          FROM s JOIN traveller_ground g ON g.user_id = p_user AND g.valid_days @> s.rd AND g.visit_id = ANY (p_ticks)),
  p AS (SELECT DISTINCT s.days, d.visit_id, d.region_id, d.state, d.place_id, d.view_region_id, d.own_point IS NOT NULL AS own_point
          FROM s CROSS JOIN LATERAL visit_ground_of(p_user, s.rel, p_pov, s.rd, p_read) d WHERE d.visit_id = ANY (p_ticks)),
  x AS (SELECT true AS added, a.* FROM (SELECT * FROM p EXCEPT SELECT * FROM n) a
        UNION ALL
        SELECT false, b.* FROM (SELECT * FROM n EXCEPT SELECT * FROM p) b)
  SELECT y.added, y.visit_id, y.region_id, y.state, y.place_id, y.view_region_id, y.own_point, m.days
    FROM (SELECT x.added, x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point, range_agg(x.days) AS days
            FROM x GROUP BY x.added, x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point) y
   CROSS JOIN LATERAL unnest(y.days) m(days)
$$;

-- The traveller's exceptions for the points of view p_povs derived again, for the tick groups made (every one
-- when p_all) and taken for those gone. A view reads a tick otherwise only through a dated trip's country then
-- (trip_leaves_then()), so the ticks written are those holding a dated trip, closed back over answers twice as the
-- ground's are, and the derivation reads them with the ticks they answer, twice over. Returns the regions of the
-- exceptions it took and wrote, whose paint under the view may move with them.
CREATE OR REPLACE FUNCTION traveller_derive_povs(p_user int, p_povs smallint[], p_gone int[], p_made int[], p_all boolean) RETURNS int[]
LANGUAGE plpgsql AS $$
DECLARE
  rs int[] := ARRAY(SELECT t.id FROM traveller_ticks t WHERE t.user_id = p_user AND (p_all OR t.id = ANY (p_made))
                       AND EXISTS (SELECT 1 FROM visit_trips d WHERE d.visit_id = ANY (t.visit_ids) AND d.days IS NOT NULL));
  fs int[];
  taken int[] := '{}'::int[];
  more int[];
BEGIN
  IF NOT p_all THEN
    WITH x AS (DELETE FROM traveller_ground_pov x WHERE x.user_id = p_user AND x.visit_id = ANY (p_gone || p_made) RETURNING x.region_id)
    SELECT coalesce(array_agg(DISTINCT x.region_id) FILTER (WHERE x.region_id IS NOT NULL), '{}') INTO taken FROM x;
  END IF;
  IF cardinality(rs) = 0 OR cardinality(p_povs) = 0 THEN
    RETURN taken;
  END IF;
  rs := rs || answer_ticks(p_user, rs, true);
  rs := rs || answer_ticks(p_user, rs, true);
  fs := rs || answer_ticks(p_user, rs, false);
  fs := fs || answer_ticks(p_user, fs, false);
  WITH x AS (DELETE FROM traveller_ground_pov x WHERE x.user_id = p_user AND x.visit_id = ANY (rs) RETURNING x.region_id)
  SELECT coalesce(array_agg(DISTINCT x.region_id) FILTER (WHERE x.region_id IS NOT NULL), '{}') INTO more FROM x;
  taken := taken || more;
  WITH x AS (INSERT INTO traveller_ground_pov (user_id, pov_id, added, visit_id, region_id, state, place_id, view_region_id, own_point, valid_days)
             SELECT p_user, pv, x.added, x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point, x.valid_days
               FROM unnest(p_povs) pv CROSS JOIN LATERAL pov_exceptions(p_user, pv, rs, fs) x
             RETURNING traveller_ground_pov.region_id)
  SELECT coalesce(array_agg(DISTINCT x.region_id) FILTER (WHERE x.region_id IS NOT NULL), '{}') INTO more FROM x;
  RETURN taken || more;
END $$;

-- The traveller's paint derived again over their time axis for the regions p_regions (every one when NULL), from
-- its stored ground.
CREATE OR REPLACE FUNCTION traveller_derive_paint(p_user int, p_regions int[]) RETURNS void
LANGUAGE sql AS $$
  DELETE FROM traveller_paint s WHERE s.user_id = p_user AND (p_regions IS NULL OR s.region_id = ANY (p_regions));
  INSERT INTO traveller_paint (user_id, region_id, paint, valid_days)
  SELECT p_user, p.region_id, p.paint, p.valid_days
    FROM traveller_state x CROSS JOIN LATERAL paint_over_time(p_user, x.basis_id, p_regions) p
   WHERE x.user_id = p_user;
$$;

-- The paint exceptions of the points of view p_povs derived again, from the stored ground with each view's exceptions
-- and the stored paint, for the regions p_regions (every one when NULL) and those p_taken, whose exceptions a write
-- took: on each stretch of the axis, the view's paint of those regions against the canon's, a row the view adds or
-- drops, joined over the stretches that agree on it. A view paints otherwise only on the regions of a tick it holds an
-- exception for and the regions holding them (a several row's shared region), so only those are derived, and a view
-- with no exception of the traveller's derives nothing.
CREATE OR REPLACE FUNCTION traveller_derive_paint_povs(p_user int, p_povs smallint[], p_regions int[], p_taken int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  b int := (SELECT x.basis_id FROM traveller_state x WHERE x.user_id = p_user);
  pv smallint;
  rs int[];
BEGIN
  FOREACH pv IN ARRAY p_povs LOOP
    -- where the view may paint otherwise now: the rows, canon's and the view's own, of every tick it holds an exception for
    rs := ARRAY(SELECT g.region_id FROM traveller_ground g
                 WHERE g.user_id = p_user AND g.region_id IS NOT NULL
                   AND g.visit_id IN (SELECT x.visit_id FROM traveller_ground_pov x WHERE x.user_id = p_user AND x.pov_id = pv)
                UNION
                SELECT x.region_id FROM traveller_ground_pov x WHERE x.user_id = p_user AND x.pov_id = pv AND x.region_id IS NOT NULL);
    rs := rs || basis_parents(b, rs);
    -- and where it painted otherwise before, or the write moved the ground under it
    IF p_regions IS NOT NULL THEN
      rs := ARRAY(SELECT r FROM unnest(rs) r WHERE r = ANY (p_regions || p_taken || basis_parents(b, p_taken))
                  UNION
                  SELECT x.region_id FROM traveller_paint_pov x WHERE x.user_id = p_user AND x.pov_id = pv);
      DELETE FROM traveller_paint_pov x WHERE x.user_id = p_user AND x.pov_id = pv AND x.region_id = ANY (rs);
    END IF;
    CONTINUE WHEN cardinality(rs) = 0;
    WITH p AS (SELECT * FROM paint_under_pov(p_user, b, pv, rs)),
    n AS (SELECT * FROM paint_stored_on(p_user, b, rs))
    INSERT INTO traveller_paint_pov (user_id, pov_id, added, region_id, paint, valid_days)
    SELECT p_user, pv, y.added, y.region_id, y.paint, m.days
      FROM (SELECT z.added, z.region_id, z.paint, range_agg(z.days) AS days
              FROM (SELECT true AS added, a.* FROM (SELECT * FROM p EXCEPT SELECT * FROM n) a
                    UNION ALL
                    SELECT false, c.* FROM (SELECT * FROM n EXCEPT SELECT * FROM p) c) z
             GROUP BY z.added, z.region_id, z.paint) y
     CROSS JOIN LATERAL unnest(y.days) m(days);
  END LOOP;
END $$;

-- A traveller's paint of the regions p_regions under the point of view p_pov on each stretch of the basis p_basis, from
-- the stored ground with the view's exceptions (visit_paint_of() over visit_ground_on()).
CREATE OR REPLACE FUNCTION paint_under_pov(p_user int, p_basis int, p_pov smallint, p_regions int[])
RETURNS TABLE (days int4range, region_id int, paint text)
LANGUAGE sql STABLE AS $$
  SELECT s.days, p.region_id, p.paint FROM traveller_basis_stretches s
   CROSS JOIN LATERAL visit_paint_of(p_user, s.release_id, p_pov, p_regions, NULL, s.read_day) p
   WHERE s.basis_id = p_basis $$;

-- A traveller's stored paint of the regions p_regions on each stretch of the basis p_basis.
CREATE OR REPLACE FUNCTION paint_stored_on(p_user int, p_basis int, p_regions int[])
RETURNS TABLE (days int4range, region_id int, paint text)
LANGUAGE sql STABLE AS $$
  SELECT s.days, t.region_id, t.paint::text FROM traveller_basis_stretches s
    JOIN traveller_paint t ON t.user_id = p_user AND t.valid_days @> s.read_day AND t.region_id = ANY (p_regions)
   WHERE s.basis_id = p_basis $$;

-- A traveller's stored rows derived again, on the ground they stand on, for the visits p_visits (every one when NULL).
-- Every traveller's write runs its statements, which differ only in their parameters (the traveller and the
-- visits): each is planned once a session and kept (force_generic_plan), never planned again on every write, where
-- the plan of the ground's and the points of view's statements cost more than running them.
CREATE OR REPLACE FUNCTION traveller_derive(p_user int, p_visits int[]) RETURNS void
LANGUAGE plpgsql SET plan_cache_mode = force_generic_plan AS $$
DECLARE
  g record;
  t record;
  regs int[];
  taken int[];
BEGIN
  SELECT * INTO g FROM traveller_basis(p_user);
  SELECT * INTO t FROM traveller_derive_ticks(p_user, g.day, p_visits);
  regs := traveller_derive_ground(p_user, t.gone, t.made, p_visits IS NULL);
  taken := traveller_derive_povs(p_user, g.povs, t.gone, t.made, p_visits IS NULL);
  PERFORM traveller_derive_paint(p_user, CASE WHEN p_visits IS NOT NULL THEN regs END);
  PERFORM traveller_derive_paint_povs(p_user, g.povs, CASE WHEN p_visits IS NOT NULL THEN regs END, taken);
  PERFORM traveller_derive_seen(p_user, g.release_id, t.gone, t.made, p_visits IS NULL);
  PERFORM traveller_derive_walked(p_user, t.gone, t.made, p_visits IS NULL);
END $$;

-- A traveller derived again whole on today's basis (traveller_basis_today()), in the caller's transaction: the state
-- row is written first, which takes the traveller's lock (a write of the traveller finding it held marks them and goes
-- on, and it waits for a write's commit),
-- then the marks committed by then are read, the rows replaced and those marks deleted by their ids, so a mark
-- committed while it runs stays for the next pass. Readers read the rows before it until it commits (MVCC). A
-- traveller erased meanwhile has no account to derive for (false), and their marks went with it. The one path of an
-- event's pass, and of a traveller's first write. p_povs and p_same: pov_split() as the caller read it once for many
-- travellers.
CREATE OR REPLACE FUNCTION rederive_traveller(p_user int, p_povs smallint[] DEFAULT NULL, p_same smallint[] DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  pv smallint[] := p_povs;
  ps smallint[] := p_same;
  ms bigint[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_user) THEN
    RETURN false;
  END IF;
  IF pv IS NULL THEN
    SELECT x.povs, x.same INTO pv, ps FROM pov_split() x;
  END IF;
  INSERT INTO traveller_state AS s (user_id, basis_id, derived_at)
  VALUES (p_user, traveller_basis_today(pv, ps), now())
  ON CONFLICT (user_id) DO UPDATE SET basis_id = EXCLUDED.basis_id, derived_at = EXCLUDED.derived_at;
  ms := ARRAY(SELECT m.id FROM traveller_marks m WHERE m.user_id = p_user);
  PERFORM traveller_drop_rows(p_user);
  PERFORM traveller_derive(p_user, NULL);
  DELETE FROM traveller_marks m WHERE m.id = ANY (ms);
  RETURN true;
END $$;

-- The points of view a reader may pick today other than the canon's: those a traveller's rows hold, exceptions or none.
CREATE OR REPLACE FUNCTION pickable_party_povs() RETURNS smallint[]
LANGUAGE sql STABLE AS $$ SELECT coalesce(array_agg(p.pov_id ORDER BY p.pov_id), '{}') FROM pickable_povs() p WHERE p.kind <> 'canon' $$;

-- Whether a point of view disputes no region of a live release (pov_disputes()), so the ground it reads is the canon's
-- on every day and a traveller's rows hold no exceptions for it.
CREATE OR REPLACE FUNCTION pov_agrees(p_pov smallint) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT NOT EXISTS (SELECT 1 FROM pov_disputes(p_pov)) $$;

-- pickable_party_povs() split as a traveller's rows hold them: those it holds exceptions for, and those that read as the
-- canon's view does (pov_agrees()).
CREATE OR REPLACE FUNCTION pov_split(OUT povs smallint[], OUT same smallint[])
LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(p ORDER BY p) FILTER (WHERE NOT pov_agrees(p)), '{}'), coalesce(array_agg(p ORDER BY p) FILTER (WHERE pov_agrees(p)), '{}')
    FROM unnest(pickable_party_povs()) p $$;

-- Today's basis for the points of view p_povs and p_same (pov_split()): the release epoch, the release today reads,
-- today, and the time axis as rows (release_stretches()), written by the first derivation that needs it and read by
-- every other, so one row stands for every traveller derived on it. A live release is frozen and every change of a
-- release's state moves the epoch, so the epoch and the day fix the axis. A derivation making it while another makes
-- the same waits for the other's commit and reads its row.
CREATE OR REPLACE FUNCTION traveller_basis_today(p_povs smallint[], p_same smallint[]) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  b int;
  e bigint := (SELECT x.epoch FROM canon_epoch x);
  d int := (SELECT today_day());
BEGIN
  INSERT INTO traveller_bases (epoch, release_id, day, povs, povs_same)
  VALUES (e, current_release(), d, p_povs, p_same)
  ON CONFLICT ON CONSTRAINT traveller_bases_key DO NOTHING
  RETURNING id INTO b;
  IF b IS NULL THEN
    SELECT x.id INTO b FROM traveller_bases x WHERE x.epoch = e AND x.day = d AND x.povs = p_povs AND x.povs_same = p_same;
  ELSE
    INSERT INTO traveller_basis_stretches (basis_id, days, release_id, read_day)
    SELECT b, s.days, s.release_id, s.read_day FROM release_stretches() s;
  END IF;
  RETURN b;
END $$;

-- The travellers p_users reached by a rare event (p_cause, traveller_marks' vocabulary): each marked, and derived again
-- whole by the background pass (settle_traveller()), never in the event's own statement, so a run, a release or a
-- curator's change never waits on a traveller's derivation, nor a traveller on theirs.
CREATE OR REPLACE FUNCTION reach_travellers(p_users int[], p_cause text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO traveller_marks (user_id, cause) SELECT DISTINCT x, p_cause FROM unnest(p_users) x WHERE x IS NOT NULL;
$$;

-- Whether a traveller holds a mark: a rare event, or a write of theirs that found them held, reached them since their
-- rows were derived.
CREATE OR REPLACE FUNCTION traveller_marked(p_user int) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM traveller_marks m WHERE m.user_id = p_user) $$;

-- The background pass's one step (each call its own transaction; the job calls it until it answers NULL, its loop,
-- its pace and its stopping the application's, as for settle_later_batch() and draw_region_sets()): one traveller
-- derived again whole (rederive_traveller()), the one named, or else, among those whose state row no other transaction
-- holds (SKIP LOCKED: two jobs never take the same traveller), first one whose own write found them held ('write'), then
-- the one whose oldest mark is oldest; one never derived has no state row and is taken as it comes,
-- and an erased one's marks went with the account. A traveller another call derived meanwhile holds no mark any more and
-- is passed over. Answers the traveller derived, NULL when no marked traveller is free.
CREATE OR REPLACE FUNCTION settle_traveller(p_user int) RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  c record;
  u int := p_user;
BEGIN
  IF u IS NULL THEN
    FOR c IN SELECT x.user_id FROM traveller_marks x GROUP BY x.user_id ORDER BY bool_or(x.cause = 'write') DESC, min(x.id) LOOP
      IF NOT EXISTS (SELECT 1 FROM traveller_state s WHERE s.user_id = c.user_id) THEN
        u := c.user_id;
      ELSE
        PERFORM 1 FROM traveller_state s WHERE s.user_id = c.user_id FOR NO KEY UPDATE SKIP LOCKED;
        IF FOUND AND traveller_marked(c.user_id) THEN
          u := c.user_id;
        END IF;
      END IF;
      EXIT WHEN u IS NOT NULL;
    END LOOP;
    IF u IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;
  PERFORM rederive_traveller(u, NULL, NULL);
  RETURN u;
END $$;
-- A traveller's write of the visits p_touched (a tick, its trips, answers or walks): the traveller's lock taken (their
-- state row) and their stored rows derived again for what it touched, on the ground they stand on, so its cost is the
-- write's and the traveller's, never another traveller's or the catalogue's; on a stale ground it derives its own
-- change only, never the marks pending. A first write derives the traveller whole. A write that finds the lock held (a
-- background derivation of the traveller, seconds for the heaviest, or another write of theirs) waits for none of it:
-- the fact is stored and the traveller marked ('write'), and the pass takes them next (settle_traveller()), deriving
-- them whole with the fact. Until it lands, one re-derive later, their screens read the rows before it, whole and
-- without the new tick, and traveller_marked() says their map is being brought up to date.
CREATE OR REPLACE FUNCTION traveller_write(p_user int, p_touched int[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM traveller_state s WHERE s.user_id = p_user FOR NO KEY UPDATE SKIP LOCKED;
  IF FOUND THEN
    PERFORM traveller_derive(p_user, p_touched);
  ELSIF EXISTS (SELECT 1 FROM traveller_state s WHERE s.user_id = p_user) THEN
    PERFORM reach_travellers(ARRAY[p_user], 'write');
  ELSE
    PERFORM rederive_traveller(p_user);
  END IF;
END $$;

-- A statement on a traveller's visits or what hangs on them (TG_ARGV[0]: the column naming the traveller, '' where the
-- rows name none and their visit names them; TG_ARGV[1]: the columns naming a visit): a traveller's own statement is
-- derived in place (traveller_write()). A statement of settle's own (a tick a region's merge or a view's deletion moves,
-- move_key_ticks(), move_tick(), definers: current_user is tyr_settle, as places_mark_merge reads it), or one writing several
-- travellers, is a rare event of its own and marks them (reach_travellers()), each derived once by the background
-- however many of its statements moved their ticks. Neither counts as the travellers' write, so no traveller waits on
-- it. A traveller erased in the statement has no account left to derive or mark. It runs as its caller (the one
-- function of the store that does), so it reads whose statement it is; like every statement trigger's set statement,
-- it is planned when it runs (EXECUTE), on the size of the rows it holds.
CREATE OR REPLACE FUNCTION visits_follow() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src text := CASE TG_OP WHEN 'INSERT' THEN 'new_rows' WHEN 'DELETE' THEN 'old_rows'
                         ELSE '(SELECT * FROM new_rows UNION ALL SELECT * FROM old_rows)' END;
  pick text := (SELECT string_agg(format('(r.%I)', c), ',') FROM unnest(string_to_array(TG_ARGV[1], ',')) c);
  q text;
  us int[];
  ids int[];
BEGIN
  q := CASE WHEN TG_ARGV[0] <> ''
            THEN format('SELECT r.%I AS user_id, x.id FROM %s r CROSS JOIN LATERAL (VALUES %s) x(id)', TG_ARGV[0], src, pick)
            ELSE format('SELECT v.user_id, x.id FROM %s r CROSS JOIN LATERAL (VALUES %s) x(id) JOIN visits v ON v.id = x.id', src, pick) END;
  EXECUTE format('SELECT array_agg(DISTINCT s.user_id), array_agg(DISTINCT s.id) FILTER (WHERE s.id IS NOT NULL) FROM (%s) s', q)
    INTO us, ids;
  us := ARRAY(SELECT g FROM unnest(us) g WHERE EXISTS (SELECT 1 FROM users x WHERE x.id = g));
  IF cardinality(us) = 1 AND current_user <> 'tyr_settle' THEN
    PERFORM traveller_write(us[1], coalesce(ids, '{}'));
  ELSE
    PERFORM reach_travellers(us, 'ticks');
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS visits_follow_insert ON visits;
CREATE TRIGGER visits_follow_insert AFTER INSERT ON visits REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'id');
DROP TRIGGER IF EXISTS visits_follow_update ON visits;
CREATE TRIGGER visits_follow_update AFTER UPDATE ON visits REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'id');
DROP TRIGGER IF EXISTS visits_follow_delete ON visits;
CREATE TRIGGER visits_follow_delete AFTER DELETE ON visits REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'id');
DROP TRIGGER IF EXISTS visit_trips_follow_insert ON visit_trips;
CREATE TRIGGER visit_trips_follow_insert AFTER INSERT ON visit_trips REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('', 'visit_id');
DROP TRIGGER IF EXISTS visit_trips_follow_update ON visit_trips;
CREATE TRIGGER visit_trips_follow_update AFTER UPDATE ON visit_trips REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('', 'visit_id');
DROP TRIGGER IF EXISTS visit_trips_follow_delete ON visit_trips;
CREATE TRIGGER visit_trips_follow_delete AFTER DELETE ON visit_trips REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('', 'visit_id');
DROP TRIGGER IF EXISTS visit_answers_follow_insert ON visit_answers;
CREATE TRIGGER visit_answers_follow_insert AFTER INSERT ON visit_answers REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id,answer_visit_id');
DROP TRIGGER IF EXISTS visit_answers_follow_update ON visit_answers;
CREATE TRIGGER visit_answers_follow_update AFTER UPDATE ON visit_answers REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id,answer_visit_id');
DROP TRIGGER IF EXISTS visit_answers_follow_delete ON visit_answers;
CREATE TRIGGER visit_answers_follow_delete AFTER DELETE ON visit_answers REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id,answer_visit_id');
DROP TRIGGER IF EXISTS visit_walks_follow_insert ON visit_walks;
CREATE TRIGGER visit_walks_follow_insert AFTER INSERT ON visit_walks REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id');
DROP TRIGGER IF EXISTS visit_walks_follow_update ON visit_walks;
CREATE TRIGGER visit_walks_follow_update AFTER UPDATE ON visit_walks REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id');
DROP TRIGGER IF EXISTS visit_walks_follow_delete ON visit_walks;
CREATE TRIGGER visit_walks_follow_delete AFTER DELETE ON visit_walks REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION visits_follow('user_id', 'visit_id');

-- The travellers an event on the places p_places and the works p_works reaches as it stands (a fold, a hand-over, a
-- record, a tie, a pair's answer, a statement read as it stands, a kind's tick rule, a day passing a bound): those
-- holding a tick on one (by the visit's own place or work, or the survivor its group names), a tick whose work counts it
-- as seen, a place reached on one or in its ground, a trip at one, a tick on a place within one or holding one, or a
-- reach of a leaf of one (a whole).
CREATE OR REPLACE FUNCTION travellers_reached(p_places int[], p_works int[]) RETURNS int[]
LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(DISTINCT s.u), '{}') FROM (
    SELECT v.user_id AS u FROM visits v WHERE v.place_id = ANY (p_places)
    UNION ALL SELECT v.user_id FROM visits v WHERE v.work_id = ANY (p_works)
    UNION ALL SELECT t.user_id FROM traveller_ticks t WHERE t.place_id = ANY (p_places)
    UNION ALL SELECT t.user_id FROM traveller_ticks t WHERE t.work_id = ANY (p_works)
    UNION ALL SELECT t.user_id FROM traveller_ticks t WHERE t.seen_work_id = ANY (p_works)
    UNION ALL SELECT r.user_id FROM traveller_reach r WHERE r.place_id = ANY (p_places)
    UNION ALL SELECT g.user_id FROM traveller_ground g WHERE g.place_id = ANY (p_places)
    UNION ALL SELECT v.user_id FROM visit_trips t JOIN visits v ON v.id = t.visit_id WHERE t.at_place_id = ANY (p_places)
    UNION ALL SELECT t.user_id FROM lies_within lw JOIN traveller_ticks t ON t.place_id = lw.inner_id WHERE lw.outer_id = ANY (p_places)
    UNION ALL SELECT t.user_id FROM lies_within lw JOIN traveller_ticks t ON t.place_id = lw.outer_id WHERE lw.inner_id = ANY (p_places)
    UNION ALL SELECT r.user_id FROM whole_leaves wl JOIN traveller_reach r ON r.place_id = wl.leaf_id WHERE wl.whole_id = ANY (p_places)) s
$$;

-- Every traveller holding a stored state: what a release's state moves.
CREATE OR REPLACE FUNCTION travellers_all() RETURNS int[]
LANGUAGE sql STABLE AS $$ SELECT coalesce(array_agg(s.user_id ORDER BY s.user_id), '{}') FROM traveller_state s $$;

-- A statement on a catalogue input a traveller's state reads as it stands (a hand-over and its undo, a pair's answer): the travellers holding the places and works it touched are marked. TG_ARGV: the columns
-- naming a place, and a work. What settle sees (a fold, a version, a record, a kind's rule, a cache it writes) reaches
-- the travellers once, at the commit (settle_at_commit()).
CREATE OR REPLACE FUNCTION follow_travellers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
BEGIN
  IF TG_ARGV[0] <> '' THEN
    EXECUTE touched_ids_query(TG_OP, string_to_array(TG_ARGV[0], ','), NULL) INTO p;
  END IF;
  IF TG_ARGV[1] <> '' THEN
    EXECUTE touched_ids_query(TG_OP, string_to_array(TG_ARGV[1], ','), NULL) INTO w;
  END IF;
  PERFORM reach_travellers(travellers_reached(p, w), 'catalogue');
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS identifier_moves_follow_travellers_insert ON identifier_moves;
CREATE TRIGGER identifier_moves_follow_travellers_insert AFTER INSERT ON identifier_moves REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_travellers('from_place_id,to_place_id', 'from_work_id,to_work_id');
DROP TRIGGER IF EXISTS identifier_moves_follow_travellers_update ON identifier_moves;
CREATE TRIGGER identifier_moves_follow_travellers_update AFTER UPDATE ON identifier_moves REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_travellers('from_place_id,to_place_id', 'from_work_id,to_work_id');

-- A record written, moved to another place or its status changed, and a version written or retracted: a traveller's
-- state reads a place's records where the place was handed over to a work (while a source's record of it is left, a
-- tick on it stays a tick on the place: visit_groups(), which reads no traveller's report), and the shown values settle
-- derives from the versions. No trigger of their own: records_mark_insert, records_mark_update and the versions' marks
-- (§ 15) mark the place, the old one too, and the commit's settle reaches the travellers holding it
-- (settle_at_commit()), a proposed version none; a traveller's report, its record and its versions until a curator
-- accepts one, marks nothing (mark_records(), mark_versions()).


-- An identifier written, moved or its role changed: a traveller's state reads identifiers only as ties, one value a
-- place's identifier and a work's share (place_work_ties: the Pergamon Altar ticked as a place and seen as a work). The
-- travellers holding both sides of a tie the statement made or took, or rewrote, are marked; an identifier no
-- other names the other side of (a traveller's first report on a place, a run's new item) reaches no one.
CREATE OR REPLACE FUNCTION follow_identifiers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p int[];
  w int[];
BEGIN
  -- each identifier's tie looked up by its value in the other side's own index (identifiers_identifies_work for a
  -- place's identifier, identifiers_identifies_place for a work's), one probe an identifier the statement wrote, a
  -- subquery of the row so no plan turns it into a scan of the other side for every row
  EXECUTE format('WITH i AS (%s)
                  SELECT array_agg(DISTINCT x.p) FILTER (WHERE x.p IS NOT NULL AND x.w IS NOT NULL),
                         array_agg(DISTINCT x.w) FILTER (WHERE x.p IS NOT NULL AND x.w IS NOT NULL)
                    FROM (SELECT coalesce(i.place_id, (SELECT t.place_id FROM identifiers t
                                                        WHERE t.scheme = i.scheme AND t.value = i.value AND t.role = ''identifies'' AND t.place_id IS NOT NULL)) AS p,
                                 coalesce(i.work_id, (SELECT t.work_id FROM identifiers t
                                                       WHERE t.scheme = i.scheme AND t.value = i.value AND t.role = ''identifies'' AND t.work_id IS NOT NULL)) AS w
                            FROM i WHERE i.role = ''identifies'') x',
                 CASE TG_OP WHEN 'INSERT' THEN 'SELECT * FROM new_rows' WHEN 'DELETE' THEN 'SELECT * FROM old_rows'
                            ELSE 'SELECT * FROM new_rows UNION ALL SELECT * FROM old_rows' END)
    INTO p, w;
  PERFORM reach_travellers(travellers_reached(p, w), 'catalogue');
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS identifiers_follow_travellers_insert ON identifiers;
CREATE TRIGGER identifiers_follow_travellers_insert AFTER INSERT ON identifiers REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_identifiers();
DROP TRIGGER IF EXISTS identifiers_follow_travellers_update ON identifiers;
CREATE TRIGGER identifiers_follow_travellers_update AFTER UPDATE ON identifiers REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_identifiers();
DROP TRIGGER IF EXISTS identifiers_follow_travellers_delete ON identifiers;
CREATE TRIGGER identifiers_follow_travellers_delete AFTER DELETE ON identifiers REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_identifiers();
DROP TRIGGER IF EXISTS questions_follow_travellers ON questions;
CREATE TRIGGER questions_follow_travellers AFTER UPDATE ON questions REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_travellers('place_id,other_place_id', '');

-- A kind's rule of what its ticks paint, hold captive or are walked changed: its places are named for the worker
-- (kinds_mark, § 15), whose settle reaches their travellers at each batch's commit, on the memberships it settled.

-- A region key re-pointed (land_region_key(), a release's or a view's keys moved): the travellers holding a tick on it
-- are marked, since their ground reads the region it names now.
CREATE OR REPLACE FUNCTION follow_region_keys() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  us int[];
BEGIN
  EXECUTE 'SELECT array_agg(DISTINCT v.user_id) FROM new_rows n JOIN visits v ON v.region_key_id = n.id' INTO us;
  PERFORM reach_travellers(us, 'keys');
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS region_keys_follow_travellers ON region_keys;
CREATE TRIGGER region_keys_follow_travellers AFTER UPDATE ON region_keys REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION follow_region_keys();

-- A release's state changed (one going live, one withdrawn; a live one is frozen and never deleted, guard_release_live(),
-- release_never_deleted()): the days each release speaks for move, so the release epoch moves, and every traveller is
-- marked (reach_travellers()): every traveller's rows hold the time axis the release moves (the stretches of days, the
-- release each reads and the day it is read on), cut into each row's days, so no traveller's rows are known to stand
-- on the new axis but by deriving them; the background pass derives them all. The views the release goes live in are
-- named due (views_due, release_goes_live()) and derived again by the worker, one a transaction (derive_view_due()),
-- whose settle marks their ticks' travellers again.
CREATE OR REPLACE FUNCTION releases_move_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE canon_epoch SET epoch = epoch + 1;
  PERFORM reach_travellers(travellers_all(), 'release');
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS releases_move_epoch ON canon_releases;
CREATE TRIGGER releases_move_epoch
  AFTER UPDATE OF state ON canon_releases
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION releases_move_epoch();

-- A point of view added, deleted, or its kind, party or days changed: the views a reader may pick move, and every
-- traveller's basis names those their rows hold, so every traveller is marked (reach_travellers()). A view added or
-- deleted that a reader may not pick (a provider's) moves nothing.
CREATE OR REPLACE FUNCTION povs_move() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  pk smallint[] := pickable_party_povs();
BEGIN
  IF TG_OP <> 'UPDATE' AND NOT EXISTS (SELECT 1 FROM traveller_bases g
                                       WHERE EXISTS (SELECT 1 FROM traveller_state s WHERE s.basis_id = g.id)
                                         AND ARRAY(SELECT p FROM unnest(g.povs || g.povs_same) p ORDER BY p) IS DISTINCT FROM pk) THEN
    RETURN NULL;
  END IF;
  PERFORM reach_travellers(travellers_all(), 'views');
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS povs_move ON points_of_view;
CREATE TRIGGER povs_move
  AFTER INSERT OR UPDATE OF kind, party_country_id, valid_from, valid_until OR DELETE ON points_of_view
  FOR EACH STATEMENT EXECUTE FUNCTION povs_move();

-- The check that what is stored is what a derivation gives (every traveller's, or p_user's): each family of a
-- traveller's stored rows against the rule that derives it from what it is derived from (the groups from the visits,
-- the reach and the ground over the traveller's time axis from the stored groups, the paint from the stored ground, the
-- sightings and the stretches walked from the stored groups and reach, the sightings' ground in the release the rows
-- read), a row for each row one side holds and the other lacks; a state row derived on a basis that is not today's
-- (a release epoch moved, an axis whose stretches or releases differ from today's, another release read today, other
-- views a reader may pick: a day passing a release's or a view's bound marks the travellers through
-- mark_bounds_passed()), or one a rare event's mark is pending on (traveller_marked()); each point of view the rows hold
-- read through its exceptions on each stretch against that view's derivation, its ground from the ticks and its paint
-- from that ground; and a traveller with visits and no state row. Empty when the store is in step. A long read, never on
-- a hot path.
CREATE OR REPLACE FUNCTION traveller_drift(p_user int DEFAULT NULL)
RETURNS TABLE (user_id int, family text, side text, row_text text)
LANGUAGE sql STABLE AS $$
  WITH s AS (SELECT st.user_id, b.id AS basis_id, b.epoch, b.release_id, b.povs, b.povs_same
               FROM traveller_state st JOIN traveller_bases b ON b.id = st.basis_id
              WHERE p_user IS NULL OR st.user_id = p_user),
  sp AS (SELECT s.user_id, u.release_id AS rel, u.read_day AS rd, pv FROM s JOIN traveller_basis_stretches u ON u.basis_id = s.basis_id
          CROSS JOIN unnest(s.povs || s.povs_same) pv),
  stored AS (
    SELECT s.user_id, 'ticks' AS family, row(t.id, t.visit_ids, t.place_id, t.work_id, t.seen_work_id)::text AS r
      FROM s JOIN traveller_ticks t ON t.user_id = s.user_id
    UNION ALL SELECT s.user_id, 'reach', row(r.tick_id, r.place_id, r.ticked_id)::text FROM s JOIN traveller_reach r ON r.user_id = s.user_id
    UNION ALL SELECT s.user_id, 'ground', row(g.visit_id, g.region_id, g.state, g.place_id, g.view_region_id, g.own_point, g.trip_days, g.valid_days)::text
      FROM s JOIN traveller_ground g ON g.user_id = s.user_id
    UNION ALL SELECT s.user_id, 'paint', row(p.region_id, p.paint, p.valid_days)::text FROM s JOIN traveller_paint p ON p.user_id = s.user_id
    UNION ALL SELECT sp.user_id, 'pov', row(sp.pv, sp.rd, g.visit_id, g.region_id, g.state, g.place_id, g.view_region_id)::text
      FROM sp CROSS JOIN LATERAL visit_ground_on(sp.user_id, sp.rd, sp.pv) g
    UNION ALL SELECT sp.user_id, 'pov_paint', row(sp.pv, sp.rd, p.region_id, p.paint)::text
      FROM sp CROSS JOIN LATERAL visit_paint_on(sp.user_id, sp.rd, sp.pv) p
    UNION ALL SELECT s.user_id, 'seen', row(x.tick_id, x.place_id, x.work_id, x.at_place_id, x.answer_id, x.where_visit_id, x.captive, x.own_tick, x.sided)::text
      FROM s JOIN traveller_seen x ON x.user_id = s.user_id
    UNION ALL SELECT s.user_id, 'seen_ground', row(x.w, x.how, x.region_id, x.brick_id, x.root, x.share)::text FROM s JOIN traveller_seen_ground x ON x.user_id = s.user_id
    UNION ALL SELECT s.user_id, 'walked', row(x.stretch_id)::text FROM s JOIN traveller_walked x ON x.user_id = s.user_id),
  derived AS (
    SELECT s.user_id, 'ticks' AS family, row(x.id, x.visit_ids, x.place_id, x.work_id, x.seen_work_id)::text AS r
      FROM s CROSS JOIN LATERAL visit_groups(s.user_id, NULL) x
    UNION ALL SELECT s.user_id, 'reach', row(x.tick_id, x.place_id, x.ticked_id)::text FROM s CROSS JOIN LATERAL reach_of(s.user_id, (SELECT today_day()), NULL) x
    UNION ALL SELECT s.user_id, 'ground', row(x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id, x.own_point, x.trip_days, x.valid_days)::text
      FROM s CROSS JOIN LATERAL ground_over_time(s.user_id, s.basis_id, neutral_pov(), NULL, NULL) x
    UNION ALL SELECT s.user_id, 'paint', row(x.region_id, x.paint, x.valid_days)::text
      FROM s CROSS JOIN LATERAL paint_over_time(s.user_id, s.basis_id, NULL) x
    UNION ALL SELECT sp.user_id, 'pov', row(sp.pv, sp.rd, x.visit_id, x.region_id, x.state, x.place_id, x.view_region_id)::text
      FROM sp CROSS JOIN LATERAL (SELECT DISTINCT d.visit_id, d.region_id, d.state, d.place_id, d.own_point, d.own_radius_m, d.view_region_id
                                    FROM visit_ground_of(sp.user_id, sp.rel, sp.pv, sp.rd, NULL) d) x
    UNION ALL SELECT sp.user_id, 'pov_paint', row(sp.pv, sp.rd, p.region_id, p.paint)::text
      FROM sp CROSS JOIN LATERAL visit_paint_of(sp.user_id, sp.rel, sp.pv, NULL, NULL, sp.rd) p
    UNION ALL SELECT s.user_id, 'seen', row(x.tick_id, x.place_id, x.work_id, x.at_place_id, x.answer_id, x.where_visit_id, x.captive, x.own_tick, x.sided)::text
      FROM s CROSS JOIN LATERAL seen_of(s.user_id, NULL) x
    UNION ALL SELECT s.user_id, 'seen_ground', row(x.w, x.how, x.region_id, x.brick_id, x.root, x.share)::text
      FROM s CROSS JOIN LATERAL seen_ground_of(s.user_id, s.release_id, NULL) x
    UNION ALL SELECT s.user_id, 'walked', row(x.stretch_id)::text FROM s CROSS JOIN LATERAL walked_of(s.user_id) x),
  -- each basis the travellers asked stand on, its axis against today's
  bs AS (SELECT DISTINCT s.basis_id, s.epoch, s.release_id, s.povs, s.povs_same,
                (SELECT string_agg(x.days || ':' || coalesce(x.release_id::text, '-'), ' ' ORDER BY x.days) FROM traveller_basis_stretches x
                  WHERE x.basis_id = s.basis_id) AS axis
           FROM s),
  today AS (SELECT (SELECT e.epoch FROM canon_epoch e) AS epoch,
                   (SELECT string_agg(x.days || ':' || coalesce(x.release_id::text, '-'), ' ' ORDER BY x.days) FROM release_stretches() x) AS axis)
  SELECT a.user_id, a.family, 'stored', a.r FROM (SELECT * FROM stored EXCEPT ALL SELECT * FROM derived) a
  UNION ALL
  SELECT b.user_id, b.family, 'derived', b.r FROM (SELECT * FROM derived EXCEPT ALL SELECT * FROM stored) b
  UNION ALL
  SELECT s.user_id, 'state', 'stored', format('epoch %s, axis %s; today''s: epoch %s, axis %s', bs.epoch, bs.axis, today.epoch, today.axis)
    FROM s JOIN bs ON bs.basis_id = s.basis_id CROSS JOIN today
   WHERE bs.epoch <> today.epoch OR bs.axis IS DISTINCT FROM today.axis OR bs.release_id IS DISTINCT FROM current_release()
      OR ARRAY(SELECT p FROM unnest(bs.povs || bs.povs_same) p ORDER BY p) IS DISTINCT FROM pickable_party_povs()
  UNION ALL
  SELECT s.user_id, 'state', 'stored', 'a rare event''s mark pending' FROM s WHERE traveller_marked(s.user_id)
  UNION ALL
  SELECT v.user_id, 'state', 'derived', 'visits and no state row' FROM visits v
   WHERE (p_user IS NULL OR v.user_id = p_user) AND NOT EXISTS (SELECT 1 FROM traveller_state st WHERE st.user_id = v.user_id)
   GROUP BY v.user_id
$$;