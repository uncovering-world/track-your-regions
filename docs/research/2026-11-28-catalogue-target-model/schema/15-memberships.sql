-- model.sql § 15, the memberships of a place: the rows settle writes of what kinds a place is offered in, from its
--   records and statements, and a World Heritage site's.

-- settle()'s step 4, the memberships and the one offered predicate (below): each membership's row is
-- membership_rows()'s, and a World Heritage site's inscription settle_world_heritage()'s.
CREATE OR REPLACE FUNCTION settle_memberships(s int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
  sites  int[];   -- the places of s offered as World Heritage today before this step (settle_world_heritage())
BEGIN
  -- 4. Memberships and the one offered predicate. A place is in a kind when a record of a source filling it exists,
  --    a shown admission names the kind, or a work it holds today is answered of the kind (#1753). A curator's
  --    admission decides; otherwise an accepted record admits unless a shown admission refuses, no curator put the
  --    place back over that refusal (its admission question kept, ADR-0067 d2) and no component carries it
  --    (membership_carry()), a record still waiting leaves the place waiting, and records all refused refuse it; a
  --    work's kind answer admits a venue nothing else admits (ADR-0084). Offered on the days the place stood and,
  --    where the membership
  --    has standing periods of its own, it stood in the kind (Frick Madison closed in Art Museums in 2024: ADR-0217
  --    d5), was listed and a source still listed it, in a kind that is live. A closure is carried for its
  --    mark and offers on (ADR-0217 d2). A World Heritage site's inscription is derived beside its membership.
  sites := ARRAY(SELECT m.place_id FROM memberships m WHERE m.place_id = ANY (s) AND m.kind_id = 1 AND m.offered_days @> today);
  --    A question of these records a reading made moot is marked to close with the run that read it (questions_due):
  --    a missing record listed again (its return, ADR-0020 d1, ADR-0021; the run sets missing_since again on its next
  --    miss, and asks anew), an admission question whose version the source superseded (its new verdict is marked
  --    below, where it refuses)
  INSERT INTO questions_due (ask, closes, place_id, record_id, version_id, run_id)
  SELECT q2.ask, true, q2.place_id, q2.record_id, q2.version_id,
         CASE WHEN q2.ask = 'missing' THEN r.last_seen_run_id ELSE v.retracted_run_id END
    FROM questions q2 JOIN records r ON r.id = q2.record_id
    LEFT JOIN claim_versions v ON v.id = q2.version_id
   WHERE q2.place_id = ANY (s) AND q2.closed_at IS NULL
     AND (q2.ask = 'missing' AND r.missing_since IS NULL OR q2.ask = 'admission' AND v.retracted_at IS NOT NULL)
  ON CONFLICT ON CONSTRAINT questions_due_once DO UPDATE SET closes = true, run_id = EXCLUDED.run_id, marked_at = now();
  WITH m AS (SELECT * FROM membership_rows(s)),
  t AS (
    SELECT place_id, kind_id, state, admitted_through, admitted_through_work, coalesce(listed, '{(,)}') AS listed_days,
           CASE WHEN state = 'admitted' AND merged_into_id IS NULL AND live AND named
                THEN stood_days * coalesce(stood, '{(,)}') * coalesce(listed, '{(,)}') * present
                ELSE '{}' END AS offered_days,
           closed_days + coalesce(closed, '{}') AS closed_days,
           CASE WHEN state = 'waiting' THEN coalesce(type, wtype) ELSE type END AS type, tier, pin, holds_works, holds_masterpiece
      FROM m),
  -- a source's refusal that takes out a membership admitted on its own is the machine's proposal of the withdrawal,
  -- which a curator confirms or puts back (ADR-0045 d6, ADR-0067 d1): marked due once per refusing version, of its
  -- record and its run, for the opener to ask (the Guggenheim refused by a rule change on Art Museums' next run)
  asked AS (
    INSERT INTO questions_due (ask, place_id, record_id, version_id, run_id)
    SELECT 'admission', m.place_id, m.verdict_record, m.verdict_version, v.asserted_run_id
      FROM m JOIN claim_versions v ON v.id = m.verdict_version
     WHERE m.was_admitted AND m.state = 'refused' AND m.accepted AND m.verdict = 'refused'
       AND m.verdict_curator IS NOT TRUE AND m.merged_into_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.version_id = m.verdict_version AND q.ask = 'admission')
    ON CONFLICT ON CONSTRAINT questions_due_once DO NOTHING),
  gone AS (
    DELETE FROM memberships ms WHERE ms.place_id = ANY (s)
       AND NOT EXISTS (SELECT 1 FROM t WHERE t.place_id = ms.place_id AND t.kind_id = ms.kind_id))
  INSERT INTO memberships (place_id, kind_id, state, admitted_through, admitted_through_work, listed_days, offered_days,
                           closed_days, type, tier, crowding_pin, holds_works, holds_masterpiece)
  SELECT place_id, kind_id, state, admitted_through, admitted_through_work, listed_days, offered_days, closed_days,
         type, tier, pin, holds_works, holds_masterpiece FROM t
  ON CONFLICT (place_id, kind_id) DO UPDATE
     SET state = EXCLUDED.state, admitted_through = EXCLUDED.admitted_through,
         admitted_through_work = EXCLUDED.admitted_through_work, listed_days = EXCLUDED.listed_days,
         offered_days = EXCLUDED.offered_days, closed_days = EXCLUDED.closed_days,
         type = EXCLUDED.type, tier = EXCLUDED.tier, crowding_pin = EXCLUDED.crowding_pin, holds_works = EXCLUDED.holds_works,
         holds_masterpiece = EXCLUDED.holds_masterpiece
   WHERE (memberships.state, memberships.admitted_through, memberships.admitted_through_work, memberships.listed_days,
          memberships.offered_days, memberships.closed_days, memberships.type, memberships.tier,
          memberships.crowding_pin, memberships.holds_works, memberships.holds_masterpiece)
         IS DISTINCT FROM (EXCLUDED.state, EXCLUDED.admitted_through, EXCLUDED.admitted_through_work, EXCLUDED.listed_days,
                           EXCLUDED.offered_days, EXCLUDED.closed_days, EXCLUDED.type, EXCLUDED.tier,
                           EXCLUDED.crowding_pin, EXCLUDED.holds_works, EXCLUDED.holds_masterpiece);
  PERFORM settle_world_heritage(s, sites);
END $$;

-- settle_memberships()'s rows: each place's membership in each kind it is in (a record of a source filling it, a shown
-- admission naming it, a work held today answered of it), its state (membership_state()), the place a component
-- carries it through (membership_carry()) and the work it is admitted through, with what the step's offer and its
-- question read beside it.
CREATE OR REPLACE FUNCTION membership_rows(s int[])
RETURNS TABLE (place_id int, kind_id smallint, merged_into_id int, stood_days int4multirange, closed_days int4multirange,
               live boolean, named boolean, listed int4multirange, stood int4multirange, closed int4multirange, type text,
               wtype text, tier text, pin text, verdict text, verdict_curator boolean, verdict_version int,
               verdict_record int, accepted boolean, was_admitted boolean, state text, admitted_through int,
               admitted_through_work int, present int4multirange, holds_works boolean, holds_masterpiece boolean)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  today  int := today_day();
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_before(LIKE settle_before_row)');
  RETURN QUERY
  WITH recagg AS (SELECT * FROM membership_records(s)),
  fact AS (SELECT * FROM membership_statements(s)),
  -- a curator's kind answer on a work held here today (ADR-0084, #1753): the venue is in that kind through the
  -- work, the lowest such work named; a planned kind's answer files it there, and nothing offers it until the kind is
  -- live
  wk AS (
    SELECT wv.place_id, a.kind_id, min(wv.work_id) AS work_id
      FROM work_venues wv JOIN works w ON w.id = wv.work_id
     CROSS JOIN LATERAL unnest(w.kind_answers) a(kind_id)
     WHERE wv.place_id = ANY (s) AND wv.days @> today AND w.merged_into_id IS NULL
     GROUP BY wv.place_id, a.kind_id),
  k AS (SELECT place_id, kind_id FROM recagg UNION SELECT place_id, kind_id FROM fact WHERE verdict IS NOT NULL
        UNION SELECT place_id, kind_id FROM wk)
  SELECT k.place_id, k.kind_id, p.merged_into_id, p.stood_days, p.closed_days, kk.live, p.name IS NOT NULL AS named, f.listed, f.stood,
         f.closed, f.type, ra.wtype, f.tier, f.pin, f.verdict, f.verdict_curator, f.verdict_version,
         f.verdict_record,
         coalesce(ra.any_accepted, false) AS accepted, b.own_admitted AS was_admitted,
         CASE WHEN f.verdict_curator IS NOT TRUE AND o.state <> 'admitted' AND wk.work_id IS NOT NULL THEN 'admitted'
              ELSE o.state END AS state,
         CASE WHEN f.verdict_curator IS NOT TRUE AND ra.any_accepted AND f.verdict = 'refused' AND NOT f.kept
                   AND f.below_line THEN cy.through_id END AS admitted_through,
         CASE WHEN f.verdict_curator IS NOT TRUE AND o.state <> 'admitted' THEN wk.work_id END AS admitted_through_work,
         coalesce(ra.present, '{(,)}') AS present,
         EXISTS (SELECT 1 FROM work_venues wv WHERE wv.place_id = k.place_id AND wv.days @> today) AS holds_works,
         EXISTS (SELECT 1 FROM work_venues wv JOIN works w ON w.id = wv.work_id
                  WHERE wv.place_id = k.place_id AND wv.days @> today AND w.is_iconic) AS holds_masterpiece
    FROM k JOIN places p ON p.id = k.place_id JOIN kinds kk ON kk.id = k.kind_id
    LEFT JOIN recagg ra ON ra.place_id = k.place_id AND ra.kind_id = k.kind_id
    LEFT JOIN fact f ON f.place_id = k.place_id AND f.kind_id = k.kind_id
    LEFT JOIN wk ON wk.place_id = k.place_id AND wk.kind_id = k.kind_id
    LEFT JOIN membership_carry(s) cy ON cy.place_id = k.place_id
    LEFT JOIN settle_before b ON b.place_id = k.place_id AND b.kind_id = k.kind_id
    CROSS JOIN LATERAL (SELECT membership_state(f.verdict_curator, f.verdict, ra.any_accepted, ra.any_proposed, ra.place_id IS NOT NULL,
                                                f.kept, cy.through_id IS NOT NULL AND f.below_line) AS state) o;
END $$;

-- A membership's state by step 4's rule (settle_memberships()): a curator's admission decides; otherwise an accepted
-- record admits unless the shown admission refuses, no curator put the place back over that refusal (kept) and no
-- component carries it below the kind's line (carried); a record still waiting leaves it waiting, records all refused
-- refuse it, and with no record a shown admission decides.
CREATE OR REPLACE FUNCTION membership_state(curator boolean, verdict text, accepted boolean, proposed boolean,
                                            recorded boolean, kept boolean, carried boolean)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN curator THEN CASE WHEN verdict = 'refused' THEN 'refused' ELSE 'admitted' END
              WHEN accepted THEN CASE WHEN verdict = 'refused' AND NOT kept AND NOT carried THEN 'refused'
                                      ELSE 'admitted' END
              WHEN proposed THEN 'waiting'
              WHEN recorded THEN 'refused'
              WHEN verdict = 'admitted' THEN 'admitted'
              ELSE 'refused' END
$$;

-- What the records of the sources filling a kind say of each place in it (membership_rows()): whether one is accepted
-- or still waiting, the days a source still listed the place (present), and a waiting membership's type, its own
-- record's from the versions no curator refused.
CREATE OR REPLACE FUNCTION membership_records(s int[])
RETURNS TABLE (place_id int, kind_id smallint, any_accepted boolean, any_proposed boolean, present int4multirange, wtype text)
LANGUAGE sql STABLE AS $$
  WITH rec AS (
    SELECT r.place_id, so.kind_id, r.status, r.missing_since
      FROM records r JOIN sources so ON so.id = r.source_id
     WHERE r.place_id = ANY (s) AND so.kind_id IS NOT NULL),
  recagg AS (
    SELECT place_id, kind_id, bool_or(status = 'accepted') AS any_accepted, bool_or(status = 'proposed') AS any_proposed,
           CASE WHEN bool_or(status = 'accepted' AND missing_since IS NULL) THEN '{(,)}'::int4multirange
                WHEN bool_or(status = 'accepted')
                THEN int4multirange(int4range(NULL, utc_day(max(missing_since) FILTER (WHERE status = 'accepted'))))
                ELSE '{}'::int4multirange END AS present
      FROM rec GROUP BY place_id, kind_id),
  wt AS (
    SELECT r.place_id, so.kind_id, min(v.value_code) AS type
      FROM records r JOIN sources so ON so.id = r.source_id
      JOIN claims c ON c.record_id = r.id AND c.field = 'type'
      JOIN claim_versions v ON v.claim_id = c.id AND v.status <> 'refused' AND v.retracted_at IS NULL AND NOT v.dropped
     WHERE r.place_id = ANY (s) AND r.status = 'proposed'
     GROUP BY r.place_id, so.kind_id)
  SELECT ra.place_id, ra.kind_id, ra.any_accepted, ra.any_proposed, ra.present, wt.type::text
    FROM recagg ra LEFT JOIN wt ON wt.place_id = ra.place_id AND wt.kind_id = ra.kind_id
$$;

-- What the shown statements of each place say of it in each kind (membership_rows()): its admission verdict, of
-- whom and by which version and record, whether a curator answered that refusal kept and whether it is below the
-- kind's line, its listing, standing and closures, and its type, tier and crowding pin.
CREATE OR REPLACE FUNCTION membership_statements(s int[])
RETURNS TABLE (place_id int, kind_id smallint, verdict text, verdict_curator boolean, verdict_version int, verdict_record int,
               listed int4multirange, stood int4multirange, closed int4multirange, type text, tier text, pin text,
               kept boolean, below_line boolean)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)');
  RETURN QUERY
  SELECT f.place_id, f.kind_id, f.verdict, f.verdict_curator, f.verdict_version, f.verdict_record, f.listed, f.stood,
         f.closed, f.type, f.tier, f.pin,
         -- a put-back for now: the source's refusal shown is the one a curator answered kept (ADR-0067 d2, ADR-0097
         -- d1), so the source's next admission version, which supersedes it, applies the rule again; and whether that
         -- refusal is below the kind's line, the one refusal the carry overturns
         EXISTS (SELECT 1 FROM questions q WHERE q.version_id = f.verdict_version
                    AND q.ask = 'admission' AND q.answer = 'kept'),
         EXISTS (SELECT 1 FROM claim_versions fv WHERE fv.id = f.verdict_version AND fv.reason = 'below-the-line')
    FROM (
      SELECT place_id, kind_key AS kind_id,
             ((array_agg(value_code ORDER BY version_id) FILTER (WHERE field = 'admission'))[1])::text AS verdict,
             (array_agg(curator ORDER BY version_id) FILTER (WHERE field = 'admission'))[1] AS verdict_curator,
             (array_agg(version_id ORDER BY version_id) FILTER (WHERE field = 'admission'))[1] AS verdict_version,
             (array_agg(record_id ORDER BY version_id) FILTER (WHERE field = 'admission'))[1] AS verdict_record,
             range_agg(shown_days) FILTER (WHERE field = 'listed') AS listed,
             range_agg(shown_days) FILTER (WHERE field = 'stood') AS stood,
             range_agg(shown_days) FILTER (WHERE field = 'closure') AS closed,
             (min(value_code) FILTER (WHERE field = 'type'))::text AS type,
             (min(value_code) FILTER (WHERE field = 'tier'))::text AS tier,
             (min(value_code) FILTER (WHERE field = 'crowding'))::text AS pin
        FROM settle_shown
       WHERE place_id = ANY (s) AND kind_key <> 0
         AND field IN ('admission', 'listed', 'stood', 'closure', 'type', 'tier', 'crowding')
       GROUP BY place_id, kind_key) f;
END $$;

-- The carry (membership_rows(), #2125 folding #2060): a component of a World Heritage site offered today that is
-- seen only inside a place (its shown within statement of the role only_inside) admits that place's accepted records in every
-- kind their source's own rule refused below its line, the lowest such component named as the reason: the
-- Praetorium of Cologne, a component of the Lower German Limes seen on the Archäologische Zone's underground route,
-- carries the Zone into Archaeology though its 3 Wikipedia editions are below the line of 22. A statement says it,
-- not the visitability question or a shape: a component may stand within a place and still be visited on its own,
-- and one seen only inside has a point of its own. Only a refusal below the kind's line is carried, the one whose
-- reason is 'below-the-line': a refusal of the kind itself ('not-this-kind': the Zone is no art museum) stands, in a
-- kind with type words or none, since the reason says why the rule refused and a type cannot (Art Museums has none)
CREATE OR REPLACE FUNCTION membership_carry(s int[]) RETURNS TABLE (place_id int, through_id int)
LANGUAGE sql STABLE AS $$
  SELECT t.id AS place_id, min(c.place_id) AS through_id
    FROM unnest(s) t(id)
   -- a statement naming a place folded into this one names this one
   CROSS JOIN LATERAL (SELECT t.id UNION ALL SELECT f.id FROM places f WHERE f.merged_into_id = t.id) tf(id)
   CROSS JOIN LATERAL (SELECT c.place_id FROM claim_versions v JOIN claims c ON c.id = v.claim_id
                        WHERE v.value_place_id = tf.id AND v.field = 'within' AND v.role = 'only_inside'
                          AND v.retracted_at IS NULL AND c.place_id <> t.id OFFSET 0) c
   WHERE EXISTS (SELECT 1 FROM shown_claims sw JOIN places x ON x.id = sw.place_id AND x.merged_into_id IS NULL
                  WHERE sw.place_id = c.place_id AND sw.field = 'within' AND sw.role = 'only_inside'
                    AND sw.value_place_id = t.id AND sw.shown_days @> (SELECT today_day()))
     AND EXISTS (SELECT 1 FROM shown_claims sp JOIN places w ON w.id = sp.value_place_id
                   JOIN memberships ws ON ws.place_id = coalesce(w.merged_into_id, w.id) AND ws.kind_id = 1
                                      AND ws.offered_days @> (SELECT today_day())
                  WHERE sp.place_id = c.place_id AND sp.field = 'part_of' AND sp.role = 'component' AND sp.shown_days @> (SELECT today_day()))
   GROUP BY t.id
$$;

-- settle_memberships()'s World Heritage part, once the memberships are written: each site's inscription, and the
-- places a site's components are seen only inside, marked to settle again where the site's offer moved (sites: the
-- places of s offered as World Heritage before the step).
CREATE OR REPLACE FUNCTION settle_world_heritage(s int[], sites int[]) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  today  int := today_day();
  moved  int[];   -- the sites whose offer moved here
BEGIN
  PERFORM plpgsql_check_pragma('table: settle_shown(LIKE shown_claims)');
  -- each World Heritage site's inscription, from its shown statements of kind 1, written where it moved; a site's
  -- membership going takes its row
  INSERT INTO world_heritage_inscriptions AS w (place_id, criteria, area_ha, buffer_ha, buffer_outline, danger_days)
  SELECT m.place_id,
         criteria_set(coalesce(array_agg(x.value_code) FILTER (WHERE x.field = 'criterion'), '{}')),
         min(x.value_num) FILTER (WHERE x.field = 'area_ha'),
         min(x.value_num) FILTER (WHERE x.field = 'buffer_ha'),
         (array_agg(ST_Multi(x.value_geom)) FILTER (WHERE x.field = 'buffer_outline'))[1],
         coalesce(range_agg(x.shown_days) FILTER (WHERE x.field = 'danger'), '{}')
    FROM memberships m
    LEFT JOIN settle_shown x ON x.place_id = m.place_id AND x.kind_key = 1
                            AND x.field IN ('criterion', 'area_ha', 'buffer_ha', 'buffer_outline', 'danger')
   WHERE m.place_id = ANY (s) AND m.kind_id = 1
   GROUP BY m.place_id
  ON CONFLICT (place_id) DO UPDATE
     SET criteria = EXCLUDED.criteria, area_ha = EXCLUDED.area_ha, buffer_ha = EXCLUDED.buffer_ha,
         buffer_outline = EXCLUDED.buffer_outline, danger_days = EXCLUDED.danger_days
   WHERE (w.criteria, w.area_ha, w.buffer_ha, w.buffer_outline, w.danger_days)
         IS DISTINCT FROM (EXCLUDED.criteria, EXCLUDED.area_ha, EXCLUDED.buffer_ha, EXCLUDED.buffer_outline, EXCLUDED.danger_days);
  -- where a World Heritage site's offer moved here, the places its components are seen only inside are settled again
  -- at this commit: the carry (membership_carry()) read the site's membership as it stood before this step
  SELECT array_agg(coalesce(b.id, a.place_id)) INTO moved
    FROM unnest(sites) b(id)
    FULL JOIN (SELECT m.place_id FROM memberships m WHERE m.place_id = ANY (s) AND m.kind_id = 1 AND m.offered_days @> today) a
      ON a.place_id = b.id
   WHERE a.place_id IS NULL OR b.id IS NULL;
  PERFORM mark_places(ARRAY(
    SELECT DISTINCT sw.value_place_id
      FROM settle_shown sp JOIN places w ON w.id = sp.value_place_id
      JOIN settle_shown sw ON sw.place_id = sp.place_id AND sw.field = 'within' AND sw.role = 'only_inside'
     WHERE sp.field = 'part_of' AND sp.role = 'component' AND coalesce(w.merged_into_id, w.id) = ANY (moved)));
END $$;
