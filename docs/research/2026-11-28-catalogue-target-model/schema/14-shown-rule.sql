-- =============================================================================================
-- 14. The rule of what is shown, and the gate's invariants. Each is stated once here and read everywhere.
-- =============================================================================================

-- model.sql § 14, the rule of what is shown (eligible_versions, shown_claims) and the queue of what is asked.

-- Why a record's coordinate is approximate (#1853), a predicate over the record, never stored on the place, so
-- the visitor's sentence and the curator's minute cell say which: 'shared' when another record of the same source
-- states the same point (Echmiatsin's churches on one street coordinate), whatever its precision, since which of them it
-- stands for is the question; else 'whole-minute' when both axes are whole minutes, a cell of about 1.8 by 1.5 km (the
-- Longmen Grottoes' 34°28'N 112°28'E stands 10 km from the caves); NULL when it is neither. A whole minute is read
-- within 1e-5 degree, about a metre: the World Heritage list writes some minutes cut to five places (Novgorod's
-- 58.53333), while the nearest point given to the second stands 0.17" from one (Glovers Reef's 16.799952). The rule's
-- one copy: the run and the card read it here.
-- It is planned by the plan cache's own choice (plan_cache_mode = auto), whatever its caller forces: the border ask
-- reads it for every point of a settle whose statements force custom plans, and a forced custom plan would plan it
-- again for each.
CREATE OR REPLACE FUNCTION record_coordinate_approximate(rec int) RETURNS varchar LANGUAGE sql STABLE
SET plan_cache_mode = auto AS $$
  WITH v AS (
    SELECT c.source_id, cv.value_geom
      FROM claims c JOIN claim_versions cv ON cv.claim_id = c.id
     WHERE c.record_id = rec AND c.field = 'location' AND cv.status = 'accepted' AND cv.retracted_at IS NULL
       AND NOT cv.withdrawn AND NOT cv.dropped)
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM v JOIN claim_versions o ON o.field = 'location' AND o.retracted_at IS NULL
                   AND o.status = 'accepted' AND NOT o.withdrawn AND NOT o.dropped
                   AND o.value_geom && ST_Expand(v.value_geom, 0.0001) AND o.record_id <> rec
                   JOIN claims oc ON oc.id = o.claim_id AND oc.source_id = v.source_id
                  WHERE ST_DWithin(o.value_geom::geography, v.value_geom::geography, 1))
      THEN 'shared'
    WHEN EXISTS (SELECT 1 FROM v WHERE abs(ST_X(v.value_geom) * 60 - round(ST_X(v.value_geom) * 60)) < 1e-5 * 60
                                    AND abs(ST_Y(v.value_geom) * 60 - round(ST_Y(v.value_geom) * 60)) < 1e-5 * 60)
      THEN 'whole-minute' END
$$;

-- A version is eligible while it is accepted, current, of an accepted record, its statement is not deprecated, and it
-- states a value (a drop never is). A relation's target, and a map's node, is read through a merge, one step (the
-- merge repoints its folds: places_merge_repoint, map_nodes_repoint). Every reader that shows a value reads this view
-- or a cache settle wrote from it, and so does the version gate; nothing else decides. The one restatement is the view's
-- own kind_refused, which asks the place's admission statements the same rule, since a view cannot read itself.
-- role_is_key: the registry's word that the role is part of the value (a classification's property).
CREATE OR REPLACE VIEW eligible_versions AS
SELECT v.id AS version_id, c.id AS claim_id, c.record_id, c.source_id, c.place_id, c.work_id, c.kind_id, c.kind_key,
       c.field, c.datatype, c.many, c.timed, c.statement_key, c.rank, c.ranked_by,
       v.value_text, v.value_code, v.value_num, v.value_item, v.value_geom, v.value_region_key, v.credit,
       coalesce(tp.merged_into_id, v.value_place_id) AS value_place_id,
       coalesce(tw.merged_into_id, v.value_work_id) AS value_work_id,
       v.lang, v.role, v.ordinal, v.months, v.valid_from, v.valid_until, v.valid, v.withdrawn, v.reason, v.asserted_at,
       so.priority, c.rank = 'preferred' AS preferred, so.role = 'curator' AS curator, fd.combine,
       coalesce(tn.merged_into_id, v.value_node_id) AS value_node_id, fd.role_is_key,
       r.identifier_id, so.kind_id AS source_kind_id, v.answers_version_id,
       -- a kind record's point whose place is refused in that kind, by the curator's stated no or else by the record's
       -- own (a rule's refusal written on it): stated facts, never the derived membership (ADR-0218 d5)
       CASE WHEN c.field = 'location' AND so.role <> 'curator' AND so.kind_id IS NOT NULL THEN
         coalesce((SELECT a.value_code = 'refused' FROM claims ac JOIN claim_versions a ON a.claim_id = ac.id
                     JOIN sources aso ON aso.id = ac.source_id
                    WHERE ac.place_id = c.place_id AND ac.field = 'admission' AND ac.kind_key = so.kind_id
                      AND (aso.role = 'curator' OR ac.record_id = c.record_id) AND ac.rank <> 'deprecated' AND NOT ac.moot
                      AND a.status = 'accepted' AND a.retracted_at IS NULL AND NOT a.dropped AND NOT a.withdrawn
                    ORDER BY aso.role = 'curator' DESC, a.id DESC LIMIT 1), false)
         ELSE false END AS kind_refused
  FROM claim_versions v
  JOIN claims c ON c.id = v.claim_id
  JOIN records r ON r.id = c.record_id
  JOIN sources so ON so.id = c.source_id
  JOIN fields fd ON fd.name = c.field
  LEFT JOIN places tp ON tp.id = v.value_place_id
  LEFT JOIN works tw ON tw.id = v.value_work_id
  LEFT JOIN map_nodes tn ON tn.id = v.value_node_id
 WHERE v.status = 'accepted' AND v.retracted_at IS NULL AND NOT v.dropped AND r.status = 'accepted' AND c.rank <> 'deprecated'
   AND NOT c.moot;

-- The rule of what is shown, per day. Of the eligible versions of one field of one subject (and kind), a
-- version is shown on the days of its period that no better-ranked version covers (shown_days). Better is, in order:
-- a curator's (a curator's edit beats a source's preferred statement), the preferred rank, the source's priority,
-- then of two kind sources of one priority the point of a kind the place is admitted in before one of a kind it is
-- refused in (ADR-0218 d5: by the curator's no or the record's own, kind_refused), and the lower kind (ADR-0218 d5:
-- Places of worship's point before Archaeology's), then
-- one id's records together, a source's records of one item read as one reading, whose newer one shows whatever the
-- sources' priorities (ADR-0085 d2: Places of worship and Archaeology read one temple's item), and the curators'
-- written last (after a merge the survivor's newer edit wins), the lower record, and within one record of a
-- single-valued field the newer version (an overlap left is asked, the newer shows meanwhile). Two sources' readings
-- under different ids that differ are asked (the queue's views arm). So Christ the Saviour's curator-corrected end of 1931 hides only 1839-1931 of Wikidata's view,
-- and 2000-today still shows; a curator's London point for 1831-1968 leaves Lake Havasu from 1971 standing. A
-- many-valued field ranks one record's set as one ('replace': criteria, countries) or each value on its own ('union':
-- aliases, websites, the wholes a place is part of); a field whose role is part of the value ranks each role's values
-- apart (a classification: Baroque as a style, P149, and as a movement, P135, are two values). A "no value" competes
-- and shows nothing. Partitioned by subject, so a read of some places computes only theirs (every window is
-- partitioned by place and work).
CREATE OR REPLACE VIEW shown_claims AS
SELECT * FROM (
  SELECT b.*, int4multirange(b.valid) - coalesce(b.better_days, '{}'::int4multirange) AS shown_days
    FROM (
      SELECT n.*,
             range_agg(n.valid) OVER (
               PARTITION BY n.place_id, n.work_id, n.kind_key, n.field,
                            -- an arrival point is one value by its name, else by its point
                            CASE WHEN n.combine = 'union'
                                 THEN coalesce(n.value_place_id::text, n.value_work_id::text, n.value_region_key::text, n.value_node_id::text,
                                               n.value_item, n.value_code, n.value_text, encode(ST_AsEWKB(n.value_geom), 'hex')) END,
                            CASE WHEN n.role_is_key THEN n.role END
               ORDER BY n.curator DESC, n.preferred DESC, n.item_priority, n.item_refused, n.item_kind_id NULLS LAST,
                        CASE WHEN NOT n.curator THEN n.identifier_id END, n.record_newest DESC NULLS LAST,
                        -- one transaction's words share now(): its later version wins
                        n.record_last_version DESC NULLS LAST, n.record_id,
                        CASE WHEN NOT n.many THEN n.asserted_at END DESC NULLS LAST,
                        CASE WHEN NOT n.many THEN n.version_id END DESC NULLS LAST
               RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW EXCLUDE GROUP) AS better_days
        FROM (SELECT e.*, max(e.asserted_at) OVER w AS record_newest, max(e.version_id) OVER w AS record_last_version,
                     -- a source's records of one item rank together, by the best of them
                     min(e.priority) OVER i AS item_priority, min(e.source_kind_id) OVER i AS item_kind_id,
                     bool_and(e.kind_refused) OVER i AS item_refused
                FROM eligible_versions e
              -- the record's partition holds the item's (a record reads one identifier), listed after it, so one sort
              -- serves both windows and the ranking below
              WINDOW i AS (PARTITION BY e.place_id, e.work_id, e.kind_key, e.field, CASE WHEN NOT e.curator THEN e.identifier_id END),
                     w AS (PARTITION BY e.place_id, e.work_id, e.kind_key, e.field, CASE WHEN NOT e.curator THEN e.identifier_id END, e.record_id)) n) b) s
 WHERE NOT withdrawn AND NOT isempty(shown_days);

-- ADR-0218 d7: where a place's navigation link leads: its main arrival point (the one a curator ranked preferred;
-- of two preferred, which a merge of two places can leave, the older statement's), else its only one, else its pin.
-- The reader sees confirmed arrival points only, and the pin never moves to one (Yellowstone's pin stays in the park;
-- "get directions" leads to its north entrance). A place of shape none has no navigation point (NULL): it has no pin,
-- and an arrival point a source or a curator gives it is kept and not read; it is shown by its parts, and the card
-- links each part's own (Hadrian's Wall's forts).
CREATE OR REPLACE FUNCTION navigation_point(place int) RETURNS geometry
LANGUAGE sql STABLE AS $$
  WITH a AS (
    SELECT s.value_geom, s.preferred, s.version_id FROM shown_claims s
     WHERE s.place_id = place AND s.work_id IS NULL AND s.field = 'arrival_point' AND s.shown_days @> (SELECT today_day())
       AND EXISTS (SELECT 1 FROM places p WHERE p.id = place AND p.shape IS DISTINCT FROM 'none'))
  SELECT coalesce(
    (SELECT a.value_geom FROM a WHERE a.preferred ORDER BY a.version_id LIMIT 1),
    (SELECT CASE WHEN count(*) = 1 THEN (array_agg(a.value_geom))[1] END FROM a),
    (SELECT p.location FROM places p WHERE p.id = place))
$$;

-- What a map asks whose answer is data, the queue's input beside its questions (map_questions()): an item a feed of
-- the map reads that the shown value of an offered subject of the feed's carries (feed_read_kinds()), that the map has
-- not answered and that is none of its nodes (map_value, answered by a row of map_values); and a region label
-- resolved to nothing (map_label: "Baltic region", answered by its key). An item is asked once per (map, feed, item),
-- with how many subjects carry it, never per place: the Byzantine Empire (Q12544) as a culture, carried by Little
-- Hagia Sophia and Hagia Sophia in Trabzon, is asked of the archaeology map, which reads P2596; the Great Wave's Edo
-- period of the archaeology map alone, since geology reads P2348 of places, and of World Heritage places only; Himeji
-- Castle's Edo period of none, since archaeology reads P2348 of archaeological sites and geology's feed is closed (it
-- asks nothing). A curator's no-value hides the value, and with it the ask. PL/pgSQL, since the offered predicate it
-- reads is stated with placement (§ 15), after the queue that reads this.
CREATE OR REPLACE FUNCTION map_asks()
RETURNS TABLE (ask text, map_id smallint, about text, value text, subjects int, asked_at timestamptz)
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN QUERY
  -- each asking feed's statements first (claim_versions_classified, own_items), less the items the map answers or holds
  -- as a node, and only then the shown rule, for the subjects that state what is left: a read of the queue reads the
  -- open asks, never every classification of the catalogue
  WITH f AS MATERIALIZED (SELECT f.map_id, f.feed FROM map_feeds f WHERE f.asks),
  cand AS MATERIALIZED (
    SELECT DISTINCT f.map_id, f.feed, v.value_item AS item, c.place_id, c.work_id
      FROM f JOIN claim_versions v ON v.field = 'classified_as' AND v.role = f.feed AND v.value_item IS NOT NULL
                                  AND v.retracted_at IS NULL
      JOIN claims c ON c.id = v.claim_id
     WHERE NOT EXISTS (SELECT 1 FROM map_values a WHERE a.map_id = f.map_id AND a.feed = f.feed AND a.item = v.value_item)
       AND NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.map_id = f.map_id AND n.item = v.value_item)),
  said AS (
    SELECT cd.map_id, cd.feed, cd.item::text AS item, cd.place_id, cd.work_id, s.asserted_at
      FROM cand cd CROSS JOIN LATERAL (
        SELECT s.asserted_at FROM shown_claims s
         WHERE s.place_id = cd.place_id AND s.field = 'classified_as' AND s.role = cd.feed AND s.value_item = cd.item
           AND s.shown_days @> (SELECT today_day())) s
     WHERE cd.place_id IS NOT NULL
    UNION ALL
    SELECT cd.map_id, cd.feed, cd.item::text, cd.place_id, cd.work_id, s.asserted_at
      FROM cand cd CROSS JOIN LATERAL (
        SELECT s.asserted_at FROM shown_claims s
         WHERE s.work_id = cd.work_id AND s.field = 'classified_as' AND s.role = cd.feed AND s.value_item = cd.item
           AND s.shown_days @> (SELECT today_day())) s
     WHERE cd.work_id IS NOT NULL
    UNION ALL
    SELECT f.map_id, f.feed, o.item, o.place_id, o.work_id, NULL::timestamptz
      FROM f JOIN own_items o ON f.feed = 'own_item'
     WHERE NOT EXISTS (SELECT 1 FROM map_values a WHERE a.map_id = f.map_id AND a.feed = f.feed AND a.item = o.item)
       AND NOT EXISTS (SELECT 1 FROM map_nodes n WHERE n.map_id = f.map_id AND n.item = o.item))
  SELECT 'map_value'::text, s.map_id, s.feed::text, s.item, count(DISTINCT coalesce(s.place_id, -s.work_id))::int, min(s.asserted_at)
    FROM said s
   WHERE EXISTS (SELECT 1 FROM feed_read_kinds(s.map_id, s.feed, s.place_id, s.work_id))
   GROUP BY s.map_id, s.feed, s.item
  UNION ALL
  SELECT 'map_label', t.map_id, 'region', t.term,
         (SELECT count(*) FROM map_node_terms nt WHERE nt.map_id = t.map_id AND nt.vocab = 'region' AND nt.term = t.term)::int, NULL
    FROM map_terms t
   WHERE t.vocab = 'region' AND t.region_key_id IS NULL;
END $$;

-- The curator's work list (one queue). change: a proposed version beside an accepted one; drop: a gated source no
-- longer states an accepted value; proposal: a new statement; arrival: a record waiting; missing, pair, pin,
-- rough, admission, visitable, member, series, outline, venue: the open questions (a missing question whose record is
-- listed again, a member question whose member was re-pointed, an outline question whose outline was restated or which
-- a curator's outline answers, and a venue question whose work a held_at places, are moot by this view); cycle: an
-- edge settle left out; unplaced, country,
-- placement: what placement left to a curator in the release readers read (placement_asks:
-- a pin in a strait or beyond reach, a source's country the ground holds none of, a point-only place within the border
-- reach (near_border_m(): 400 m, 1.4 km for a whole-minute or shared point) of another country's leaf whose sources are
-- silent or disagree, a placement a release cannot carry; the card reads the
-- row by place, release and ask for its reason, region, countries, offered leaves and distance, so a pin beyond reach
-- shows its nearest leaf and how far it is: Khor Rori's point, a degree east of the site, shows Sudh at 27.6 km);
-- region_gone: a region-valued fact on a view's region a view's delete took (asked again, its value untouched),
-- or that an editor's change left to a curator (ADR-0219 d7: a split, a deletion, a closing, a merge onto other
-- ground), offering what the change produced (region_gone_offers()); overlap: two current versions of one record's
-- single-valued field covering one day (Messene's two coordinates), the newer shown until a curator ranks
-- one; unnamed: an admitted place no language names, offered to no reader until a curator's name answers it; views:
-- two readings of a place's name, subtitle, picture or article under different ids that differ; unpinned: a curator's
-- point, area or line the place does not take;
-- map_reason, map_flag: a map's questions, each with its map, and map_flag with the node and the term's value it asks
-- about; map_value, map_label: what a map asks whose answer is data (map_asks()), with its map, its feed (or
-- 'region') as the field and its item (or label). An answer of a map's is a write of the map writer.
CREATE OR REPLACE VIEW queue AS
SELECT 'arrival'::text AS ask, r.place_id, r.work_id, NULL::int AS other_place_id, r.id AS record_id,
       NULL::int AS claim_id, NULL::int AS version_id, NULL::int AS question_id, r.source_id, NULL::smallint AS kind_id,
       NULL::varchar AS field, r.first_seen_run_id AS run_id, r.created_at AS asked_at,
       NULL::smallint AS map_id, NULL::int AS node_id, NULL::text AS item
  FROM records r WHERE r.status = 'proposed'
   -- an arrival its kind's crowding would keep out is not asked (scored from its own record, settle_crowding());
   -- it is asked once its neighbours change and it would be shown
   AND NOT EXISTS (SELECT 1 FROM sources so JOIN memberships m ON m.place_id = r.place_id AND m.kind_id = so.kind_id
                    WHERE so.id = r.source_id AND m.state = 'waiting' AND m.crowded)
UNION ALL
SELECT pa.ask, pa.place_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'placed_in', NULL, NULL, NULL, NULL, NULL
  FROM placement_asks pa WHERE pa.release_id = current_release()
UNION ALL
SELECT CASE WHEN v.dropped THEN 'drop'
            WHEN EXISTS (SELECT 1 FROM claim_versions a WHERE a.claim_id = v.claim_id AND a.status = 'accepted' AND a.retracted_at IS NULL)
            THEN 'change' ELSE 'proposal' END,
       c.place_id, c.work_id, NULL, c.record_id, c.id, v.id, NULL, c.source_id, c.kind_id, c.field, v.asserted_run_id, v.asserted_at,
       NULL, NULL, NULL
  FROM claim_versions v JOIN claims c ON c.id = v.claim_id JOIN records r ON r.id = c.record_id
 WHERE v.status = 'proposed' AND v.retracted_at IS NULL AND r.status = 'accepted'
UNION ALL
SELECT q.ask, q.place_id, q.work_id, q.other_place_id, q.record_id, NULL, q.version_id, q.id, r.source_id, NULL, NULL, q.opened_run_id, q.opened_at,
       coalesce(mv.map_id, nt.map_id), nt.node_id, coalesce(mv.item, nt.value)::text
  FROM questions q LEFT JOIN records r ON r.id = q.record_id
  LEFT JOIN map_values mv ON mv.id = q.map_value_id
  LEFT JOIN map_node_terms nt ON nt.id = q.map_node_term_id
 WHERE q.closed_at IS NULL
   -- a member re-pointed by its view's editor is asked no more
   AND (q.ask <> 'member' OR EXISTS (SELECT 1 FROM region_members rm JOIN canon_regions f ON f.id = q.canon_region_id
                                      WHERE rm.id = q.region_member_id AND f.external_id IN (rm.canon_external_id, rm.clip_external_id)))
   -- two outlines are asked about while both stand and no curator's outline of the place answers them
   AND (q.ask <> 'outline' OR NOT EXISTS (SELECT 1 FROM claim_versions v WHERE v.id IN (q.version_id, q.other_version_id) AND v.retracted_at IS NOT NULL)
                              AND NOT EXISTS (SELECT 1 FROM eligible_versions e WHERE e.place_id = q.place_id AND e.field = 'outline' AND e.curator))
   -- a work is asked where it is shown until a held_at places it
   AND (q.ask <> 'venue' OR NOT EXISTS (SELECT 1 FROM work_venues wv WHERE wv.work_id = q.work_id AND wv.days @> (SELECT today_day())))
UNION ALL
SELECT 'cycle', pc.part_id, NULL, pc.whole_id, c.record_id, pc.claim_id, pc.version_id, NULL, c.source_id, NULL, 'part_of', NULL, pc.found_at,
       NULL, NULL, NULL
  FROM part_cycles pc JOIN claims c ON c.id = pc.claim_id
UNION ALL
SELECT 'region_gone', c.place_id, c.work_id, NULL, c.record_id, c.id, v.id, NULL, c.source_id, c.kind_id, c.field, NULL, rk.mapped_at,
       NULL, NULL, NULL
  FROM region_keys rk JOIN claim_versions v ON v.value_region_key = rk.id JOIN claims c ON c.id = v.claim_id
 WHERE rk.canon_region_id IS NULL AND (rk.region_id IS NULL OR rk.region_change_id IS NOT NULL)
   AND v.retracted_at IS NULL AND v.status <> 'refused'
UNION ALL
-- two places with one outline: one place or two, until a curator's pair answer names them or a curator's
-- within says which lies in which (the row then takes the statement's basis, settle_lies_within())
SELECT 'mutual', lw.inner_id, NULL, lw.outer_id, NULL, NULL, NULL, NULL, NULL, NULL, 'outline', NULL, NULL, NULL, NULL, NULL
  FROM lies_within lw
 WHERE lw.basis = 'mutual'
   AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.ask = 'pair' AND q.answer IS NOT NULL
                      AND ((q.place_id, q.other_place_id) = (lw.inner_id, lw.outer_id) OR (q.place_id, q.other_place_id) = (lw.outer_id, lw.inner_id)))
UNION ALL
-- A run's choice among its item's coordinates that nothing decides (ADR-0204 d2, d5: no outline within a kilometre and
-- no other source's view within a short move of either) is asked here: the run states each coordinate as a slot of
-- the record's location, its choice written last, so the place shows it until a curator ranks one; a choice the
-- outline or another view decides is stated alone and asks nothing.
-- two statements of one record's single field cannot both hold the slot '' (claims' key), so every overlapping pair has
-- a statement of a later slot: the arm starts from those few (claims_later_slot) and asks the gist index for the
-- other, reporting the newer version of each pair (a scan of every accepted version cost the queue 150 ms).
-- The subject, source and kind are the later-slot statement's own (both versions are of one record), so a queue read
-- of one place reaches claims_place through cx; a pair of two later slots is taken once, from its lower claim.
SELECT DISTINCT 'overlap', cx.place_id, cx.work_id, NULL::int, x.record_id,
       CASE WHEN x.id > y.id THEN x.claim_id ELSE y.claim_id END, greatest(x.id, y.id), NULL::int, cx.source_id, cx.kind_id,
       x.field, CASE WHEN x.id > y.id THEN x.asserted_run_id ELSE y.asserted_run_id END,
       CASE WHEN x.id > y.id THEN x.asserted_at ELSE y.asserted_at END, NULL::smallint, NULL::int, NULL::text
  FROM claims cx
  -- each step is an index probe fenced by OFFSET 0: the set of later slots is nearly always small, and the
  -- planner otherwise hashes every accepted version or starts a parallel worker for it
  CROSS JOIN LATERAL (SELECT x.* FROM claim_versions x
                       WHERE x.claim_id = cx.id AND x.status = 'accepted' AND x.retracted_at IS NULL AND NOT x.withdrawn AND NOT x.dropped
                      OFFSET 0) x
  CROSS JOIN LATERAL (SELECT y.* FROM claim_versions y
                       WHERE y.record_id = x.record_id AND y.kind_key = x.kind_key AND y.field = x.field AND y.valid && x.valid
                         AND y.claim_id <> x.claim_id AND NOT y.many AND y.status = 'accepted' AND y.retracted_at IS NULL
                         AND NOT y.withdrawn AND NOT y.dropped OFFSET 0) y
  CROSS JOIN LATERAL (SELECT cy.id, cy.statement_key FROM claims cy WHERE cy.id = y.claim_id AND cy.rank = 'normal' OFFSET 0) cy
 WHERE cx.statement_key <> '' AND NOT cx.many AND cx.rank = 'normal'   -- a curator's rank of either answers it
   AND (cy.statement_key = '' OR cx.id < cy.id)
UNION ALL
-- #1272: a candidate item of a component line, until a curator answers it (one taken back is open again); moot
-- once the line's place holds the item (a merge brought it: the Temple of Artemis line merged with the sanctuary), or
-- while a pair question stands between the line's place and the place the item identifies, whose answer settles both
-- (#2189, #1944: the Kalkalpen line Urlach reaches a curator in one queue)
SELECT 'component_item', r.place_id, NULL, NULL, ic.record_id, NULL, NULL, NULL, r.source_id, NULL, NULL, ic.opened_run_id, ic.proposed_at,
       NULL, NULL, NULL
  FROM item_candidates ic JOIN records r ON r.id = ic.record_id
 WHERE ic.answer IS NULL
   AND NOT EXISTS (SELECT 1 FROM identifiers i
                    WHERE i.scheme = 'wikidata' AND i.value = ic.item AND i.place_id IS NOT NULL
                      AND (i.place_id = r.place_id
                           OR EXISTS (SELECT 1 FROM questions q
                                       WHERE q.ask = 'pair' AND least(q.place_id, q.other_place_id) = least(i.place_id, r.place_id)
                                         AND greatest(q.place_id, q.other_place_id) = greatest(i.place_id, r.place_id))))
UNION ALL
-- a place admitted in a kind that no language names (Mogilev's Stargazer, whose item has no label
-- in the languages the run asked), until a curator names it
SELECT 'unnamed', p.id, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'name', NULL, NULL, NULL, NULL, NULL
  FROM places p
 WHERE p.name IS NULL AND p.merged_into_id IS NULL
   AND EXISTS (SELECT 1 FROM memberships m WHERE m.place_id = p.id AND m.state = 'admitted')
UNION ALL
-- ADR-0084 d4, ADR-0109 d3: two readings of a place's name, subtitle, picture or Wikipedia article under different ids
-- that differ, until a curator states the field or ranks one of them: the newer version of each pair, as settle derived
-- it (views_asks)
SELECT 'views', va.place_id, NULL, NULL, va.record_id, va.claim_id, va.version_id, NULL, va.source_id, va.kind_id, va.field, NULL, va.asked_at,
       NULL, NULL, NULL
  FROM views_asks va
UNION ALL
-- ADR-0218 d5: a curator's point, area or line the place does not take shows as none, since nothing pins it (Ponta de
-- São Lourenço stated a point before its coordinate, a serial World Heritage site stated a point with no coordinate
-- of its own), until the curator gives its ground or states it none
SELECT 'unpinned', e.place_id, NULL, NULL, e.record_id, e.claim_id, e.version_id, NULL, e.source_id, NULL, 'shape', NULL, e.asserted_at,
       NULL, NULL, NULL
  FROM eligible_versions e JOIN places p ON p.id = e.place_id
 WHERE e.field = 'shape' AND e.curator AND NOT e.withdrawn AND e.value_code <> 'none'
   AND p.shape = 'none' AND p.merged_into_id IS NULL
UNION ALL
SELECT a.ask, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, a.about, NULL, a.asked_at, a.map_id, NULL, a.value
  FROM map_asks() a;


-- What a region_gone ask offers a curator (ADR-0219 d7): the regions the change that left the key produced
-- (Tuscany divided in three: its three provinces; a closing: the open regions now holding its bricks) and the region
-- that took its ground (a merge's target), while they stand open.
CREATE OR REPLACE FUNCTION region_gone_offers(p_key integer) RETURNS TABLE (region_id integer)
LANGUAGE sql STABLE AS $$
  SELECT g.id FROM region_keys k JOIN region_changes c ON c.id = k.region_change_id
    JOIN regions g ON g.id IN (SELECT x.region_id FROM region_change_results x WHERE x.change_id = c.id UNION SELECT c.successor_region_id)
   WHERE k.id = p_key AND NOT g.ended
$$;

-- One object that is both a place and a work under one item (the Pergamon Altar): one visit
-- (live_visits).
CREATE OR REPLACE VIEW place_work_ties AS
SELECT ip.scheme, ip.value, ip.place_id, iw.work_id
  FROM identifiers ip JOIN identifiers iw ON iw.scheme = ip.scheme AND iw.value = ip.value AND iw.role = 'identifies' AND iw.work_id IS NOT NULL
 WHERE ip.role = 'identifies' AND ip.place_id IS NOT NULL;
