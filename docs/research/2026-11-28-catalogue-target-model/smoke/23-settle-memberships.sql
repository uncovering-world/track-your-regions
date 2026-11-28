-- smoke/23-settle-memberships.sql: Placement, the dirty set and settle (model.sql § 11 and § 15), memberships: the
-- Wadden Sea as one area, a rule change that refuses an admitted place, a place that stops being listed, works and an
-- iconic one on loan, and a component seen only inside a larger place.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/10-settle.sql.
-- It holds ADR-0020, ADR-0021, ADR-0045, ADR-0055, ADR-0067, ADR-0097, ADR-0160, ADR-0172, ADR-0177, ADR-0180,
-- ADR-0207, ADR-0216, ADR-0218.
-- Cases settle-127 to settle-157.
-- It needs from earlier files:
--   smoke/14-regions-first-release.sql: the helpers c_attr, c_copy_release, c_ground, c_own
--   smoke/14-regions-several-providers.sql: the variable :curation_before
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- the Wadden Sea, one World Heritage Site along the Dutch, German and Danish coasts, read as one area record (fixture
-- outline: three boxes, most of them at sea) (ADR-0207 d1). The fixture world has no Netherlands or Germany, and the
-- North Sea is a hole in it; a staged copy of the 2024 release adds the two coasts as areas of land no unit holds
-- (fixture boxes inside the hole), with their countries. Mandø By, a village on a Wadden island, at its real
-- coordinates, is a point inside the Danish box
BEGIN;
INSERT INTO countries (key, iso_code, item, name, kind) VALUES ('NL', 'NL', 'Q55', 'Netherlands', 'iso_entry'), ('DE', 'DE', 'Q183', 'Germany', 'iso_entry');
INSERT INTO own_geometries (key, sha256, shape, geom, publisher, licence, land)
SELECT k, encode(sha256(ST_AsBinary(g)), 'hex'), 'area', g, 'fixture', 'fixture', g
  FROM (VALUES ('site-nl-wadden-coast', box(4.6, 53.0, 7.2, 53.2)), ('site-de-wadden-coast', box(7.5, 53.0, 8.0, 54.5))) x(k, g);
SELECT c_copy_release(24, 9940, 'Visitor fixture: the Wadden coasts');
SELECT c_own(9940, 'NL', (SELECT ref FROM own_geometries WHERE key = 'site-nl-wadden-coast'), '{}'),
       c_own(9940, 'DE', (SELECT ref FROM own_geometries WHERE key = 'site-de-wadden-coast'), '{}');
SELECT c_attr(9940, 'canon', 'NL', 'NL'), c_attr(9940, 'canon', 'DE', 'DE');
SELECT derive_release(9940::smallint) > 0;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994007', 'traveller Visitor 7 (fixture)', 'user') RETURNING id AS site_u7 \gset
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994008', 'traveller Visitor 8 (fixture)', 'user') RETURNING id AS site_u8 \gset
SELECT t_place() AS site_ws, t_place() AS site_mando \gset
SELECT t_record(1, '9942', :site_ws) AS site_ws_rec \gset
SELECT t_say(:site_ws_rec, 'name', 'Wadden Sea'), t_say(:site_ws_rec, 'listed', NULL, 1, '2009-06'),
       t_say(:site_ws_rec, 'outline', ST_AsText(ST_Multi(ST_Union(ARRAY[box(4.7, 52.997, 7.5, 53.6), box(7.2, 53.0, 7.7, 55.06), box(7.4, 55.06, 8.6, 55.6)]))));
SELECT t_record(12, 'Q9940021', :site_mando) AS site_mando_rec \gset
SELECT t_say(:site_mando_rec, 'name', 'Mandø By'), t_say(:site_mando_rec, 'location', pt(8.5583, 55.2763));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-127 the Wadden Sea is placed by the land it covers: Denmark alone in 2024, where the coasts are sea; the Netherlands, Germany and Denmark in the fixture release, each holding the share, and not the rest of the world it clips by a sliver; most of it lies at sea',
  t_regions(:site_ws, 24) || '|' || t_regions(:site_ws, 9940)
  || '|' || (SELECT string_agg(x.ext || ':' || (x.share >= ground_share_min()), ',' ORDER BY x.ext) FROM (
               SELECT cr.external_id AS ext, sum(pb.share) AS share
                 FROM place_bricks pb JOIN canon_region_bricks crb ON crb.brick_id = pb.brick_id AND crb.release_id = 9940
                 JOIN canon_regions cr ON cr.id = crb.region_id
                WHERE pb.place_id = :site_ws AND pb.cause = 'outline' GROUP BY cr.external_id) x)
  || '|' || (SELECT sum(pb.share) < 0.5 FROM place_bricks pb JOIN canon_region_bricks crb ON crb.brick_id = pb.brick_id AND crb.release_id = 9940
              WHERE pb.place_id = :site_ws AND pb.cause = 'outline'),
  'DK:outline|DE:outline,DK:outline,NL:outline|DE:true,DK:true,NL:true,area/rest-of-the-fixture-world:false|true');
INSERT INTO visits (user_id, place_id) VALUES (:site_u7, :site_ws);
SELECT expect('settle-128 the Wadden Sea is ticked as one place, one World Heritage Site; where it lies in three countries the tick asks which side the traveller was on',
  (SELECT count(*) FROM live_visits WHERE user_id = :site_u7) || '/' || (SELECT count(*) FROM visited_places WHERE user_id = :site_u7)
  || '/' || (SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:site_u7))
  || '/' || c_ground(:site_u7, 24) || '|' || c_ground(:site_u7, 9940),
  '1/1/1:1/DK:counted|DE:several,DK:several,NL:several');
INSERT INTO visits (user_id, place_id) VALUES (:site_u8, :site_mando);
SELECT expect('settle-129 a tick on Mandø By visits the Wadden Sea it lies within, and paints only Denmark, where the village stands',
  (SELECT string_agg(DISTINCT p.name, ',' ORDER BY p.name) FROM visited_places vp JOIN places p ON p.id = vp.place_id
    WHERE vp.user_id = :site_u8 AND vp.place_id IN (:site_ws, :site_mando))
  || '/' || (SELECT basis FROM lies_within WHERE inner_id = :site_mando AND outer_id = :site_ws)
  || '/' || (SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:site_u8))
  || '/' || c_ground(:site_u8, 9940),
  'Mandø By,Wadden Sea/point/1:1/DK:counted');
ROLLBACK;
-- the same site read as ADR-0218 d10 reads a serial one: three area components (fixture boxes, the same three) of a
-- whole with no outline of its own. A component is in no kind of its own, and a point inside it lies within it all
-- the same: the tick on Mandø By visits the Danish component, and so the site, 1 of 3
BEGIN;
INSERT INTO users (uuid, display_name, role) VALUES ('00000000-0000-4000-8000-000000994009', 'traveller Visitor 9 (fixture)', 'user') RETURNING id AS site_u9 \gset
SELECT t_place() AS site_wss, t_place() AS site_wnl, t_place() AS site_wde, t_place() AS site_wdk, t_place() AS site_mando2 \gset
SELECT t_record(1, '9946', :site_wss) AS site_wss_rec \gset
SELECT t_say(:site_wss_rec, 'name', 'Wadden Sea'), t_say(:site_wss_rec, 'listed', NULL, 1, '2009-06');
SELECT t_say(t_cur(x.p), 'name', x.n), t_say(t_cur(x.p), 'outline', ST_AsText(x.g)),
       t_say(t_cur(x.p), 'part_of', :site_wss::text, skey => 'wadden', rl => 'component')
  FROM (VALUES (:site_wnl, 'Dutch Wadden Sea (fixture)', box(4.7, 52.997, 7.5, 53.6)), (:site_wde, 'German Wadden Sea (fixture)', box(7.2, 53.0, 7.7, 55.06)),
               (:site_wdk, 'Danish Wadden Sea (fixture)', box(7.4, 55.06, 8.6, 55.6))) x(p, n, g);
SELECT t_say(t_record(12, 'Q9940022', :site_mando2), 'name', 'Mandø By'), t_say(t_record(12, 'Q9940022', :site_mando2), 'location', pt(8.5583, 55.2763));
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:site_u9, :site_mando2);
SELECT expect('settle-130 read as a serial site, a tick on Mandø By visits the Danish component it lies within: the Wadden Sea reads 1 of 3',
  (SELECT basis FROM lies_within WHERE inner_id = :site_mando2 AND outer_id = :site_wdk)
  || '/' || (SELECT k || ' of ' || n FROM whole_progress(:site_u9, :site_wss))
  || '/' || (SELECT string_agg(kind_id || ':' || places, ',' ORDER BY kind_id) FROM kind_visits(:site_u9)),
  'point/1 of 3/1:1');
ROLLBACK;

-- thieboudienne, a dish, whose item gives the coordinate of Saint-Louis (fixture kind and item) (ADR-0218 d8)
BEGIN;
INSERT INTO kinds (id, name, slug, verb, tick_paints, live) VALUES (4100, 'Dishes (curation fixture)', 'dishes-curation-fixture', 'tasted', false, false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 4100);
SELECT t_place(41080) AS cur_dish \gset
SELECT t_say(t_cur(:cur_dish), 'name', 'Thieboudienne (curation)'), t_say(t_cur(:cur_dish), 'admission', 'admitted', 4100);
SELECT t_say(t_record(12, 'Q4100080', :cur_dish), 'location', pt(-16.4897, 16.0179));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-131 a dish, tasted, takes no pin, though its item gives its town''s coordinate', (SELECT shape || '/' || (location IS NULL) FROM places WHERE id = :cur_dish), 'none/true');
ROLLBACK;

SELECT (t_left(41000, 41199, 'Q4100%') + (SELECT count(*) FROM kinds WHERE id = 4100)) AS curation_after \gset
SELECT expect('settle-132 the part leaves nothing behind', (:curation_after - :curation_before)::text, '0');

-- the Guggenheim, admitted, then refused by a rule change on Art Museums' next run (ADR-0045 d6, ADR-0067, ADR-0097);
-- the machine proposes the withdrawal and a curator decides. A put-back "for now" is the answer kept, and holds while
-- the refusal it answered is the source's shown one
BEGIN;
SELECT t_place(42001) AS s_gug, t_place(42002) AS s_refo \gset
SELECT t_run(2) AS s_gug_run1 \gset
SELECT t_record(2, 'Q942000001', :s_gug) AS s_gug_rec, t_record(2, 'Q942000002', :s_refo) AS s_refo_rec \gset
SELECT t_say(:s_gug_rec, 'name', 'Solomon R. Guggenheim Museum'), t_say(:s_gug_rec, 'location', pt(-73.9590, 40.7830)),
       t_say(:s_gug_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:s_refo_rec, 'name', 'Fixture gallery below the line'), t_say(:s_refo_rec, 'location', pt(-73.9500, 40.7800)),
       t_say(:s_refo_rec, 'admission', 'refused', 2, rsn => 'below-the-line');
SELECT t_arrive(:s_gug_rec, 'accepted'), t_arrive(:s_refo_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_run(2) AS s_gug_run2 \gset
SELECT t_say(:s_gug_rec, 'admission', 'refused', 2, rsn => 'rule-change') AS s_gug_no \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-133 a rule change refuses the Guggenheim: out of Art Museums, and a curator is asked, of its record, the refusing version and its run',
  (SELECT state FROM memberships WHERE place_id = :s_gug AND kind_id = 2) || '/'
  || (SELECT string_agg(q.record_id || ':' || q.version_id || ':' || q.opened_run_id || ':' || q.opener, ',')
        FROM questions q JOIN queue u ON u.question_id = q.id WHERE q.place_id = :s_gug AND q.ask = 'admission'),
  'refused/' || :s_gug_rec || ':' || :s_gug_no || ':' || :s_gug_run2 || ':run');
SELECT mark_places(ARRAY[:s_gug, :s_refo]);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-134 settled again it is asked once; a gallery the rule refused on arrival was never in the kind and is asked nothing',
  (SELECT count(*) FROM questions WHERE place_id = :s_gug AND ask = 'admission') || '/'
  || (SELECT count(*) FROM questions WHERE place_id = :s_refo AND ask = 'admission'), '1/0');
-- the curator puts it back for now (Tate Liverpool's case, closed for refurbishment): the answer kept, no statement
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now()
 WHERE place_id = :s_gug AND ask = 'admission' RETURNING id AS s_gug_q \gset
INSERT INTO curation_log (act, user_id, place_id, record_id, question_id, kind_id, pinned)
VALUES ('question_answered', 1, :s_gug, :s_gug_rec, :s_gug_q, 2, false);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-135 put back for now: the Guggenheim is offered again over the run''s refusal, with no curators'' admission, and the log says not pinned',
  (SELECT state || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :s_gug AND kind_id = 2) || '/'
  || (SELECT count(*) FROM claims WHERE place_id = :s_gug AND source_id = 11 AND field = 'admission') || '/'
  || (SELECT pinned::text FROM curation_log WHERE question_id = :s_gug_q), 'admitted/true/0/false');
SELECT t_run(2) AS s_gug_run3 \gset
SELECT t_say(:s_gug_rec, 'admission', 'refused', 2, rsn => 'below-the-line') AS s_gug_no2 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-136 the source''s next admission version applies the rule again: out, and the refusal comes back as a question of that version',
  (SELECT state FROM memberships WHERE place_id = :s_gug AND kind_id = 2) || '/'
  || (SELECT string_agg(version_id::text, ',') FROM queue WHERE place_id = :s_gug AND ask = 'admission'), 'refused/' || :s_gug_no2);
SELECT expect_error('settle-137 the log''s pinned is an admission answer''s',
  format('INSERT INTO curation_log (act, user_id, place_id, field, reason_code, pinned) VALUES (%L, 1, %s, %L, %L, true)', 'stated', :s_gug, 'admission', 'other'), '23514');
ROLLBACK;

-- Places of worship stops listing Nidaros Cathedral for one run and its next run lists it again (ADR-0216 d3, ADR-0020
-- d1, ADR-0021); later a curator finds a miss a false alarm
BEGIN;
SELECT t_place(42010) AS s_nid \gset
SELECT t_run(4) AS s_pow1 \gset
SELECT t_record(4, 'Q942000010', :s_nid) AS s_nid_rec \gset
SELECT t_say(:s_nid_rec, 'name', 'Nidaros Cathedral'), t_say(:s_nid_rec, 'location', pt(10.3969, 63.4269)), t_say(:s_nid_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:s_nid_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_run(4) AS s_pow_miss \gset
UPDATE records SET missing_since = t_now(-2) WHERE id = :s_nid_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :s_nid, :s_nid_rec, 'run', :s_pow_miss) RETURNING id AS s_nid_q \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_run(4) AS s_pow_back \gset
UPDATE records SET missing_since = NULL, last_seen_run_id = :s_pow_back WHERE id = :s_nid_rec;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-138 the run that lists Nidaros again closes its missing question moot with its run, the return recorded; it is offered again',
  (SELECT (closed_at IS NOT NULL) || '/' || coalesce(closed_run_id = :s_pow_back, false) || '/' || (answer IS NULL) FROM questions WHERE id = :s_nid_q)
  || '/' || (SELECT count(*) FROM queue WHERE question_id = :s_nid_q) || '/' || offered(:s_nid, 4, today_day()), 'true/true/true/0/true');
SELECT t_run(4) AS s_pow_miss2 \gset
UPDATE records SET missing_since = t_now(-2) WHERE id = :s_nid_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :s_nid, :s_nid_rec, 'run', :s_pow_miss2) RETURNING id AS s_nid_q2 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT offered(:s_nid, 4, today_day())::text AS s_nid_gone \gset
-- the curator's "still listed": the answer dispatch clears the record's mark with the answer
UPDATE questions SET answer = 'listed', answered_by = 1, answered_at = now(), closed_at = now() WHERE id = :s_nid_q2;
UPDATE records SET missing_since = NULL WHERE id = :s_nid_rec;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-139 a false alarm answered still listed: the mark cleared with the answer, Nidaros is offered again, and the answer is the curator''s, no run''s',
  :'s_nid_gone' || '/' || offered(:s_nid, 4, today_day()) || '/' || (SELECT (closed_run_id IS NULL)::text FROM questions WHERE id = :s_nid_q2), 'false/true/true');
SELECT expect_error('settle-140 no run closes a question a curator answered',
  format('UPDATE questions SET closed_run_id = %s WHERE id = %s', :s_pow_miss2, :s_nid_q2), '23514');
SELECT t_run(4) AS s_pow_miss3 \gset
UPDATE records SET missing_since = t_now() WHERE id = :s_nid_rec;
INSERT INTO questions (ask, place_id, record_id, opener, opened_run_id) VALUES ('missing', :s_nid, :s_nid_rec, 'run', :s_pow_miss3) RETURNING id AS s_nid_q3 \gset
SELECT expect('settle-141 the next run that still leaves it out marks it again and asks anew',
  (SELECT string_agg(question_id::text, ',') FROM queue WHERE place_id = :s_nid AND ask = 'missing'), :'s_nid_q3');
ROLLBACK;

-- Museum Barberini already holds two works; one of its Monets is marked iconic, then lent elsewhere while the other
-- work stays
BEGIN;
SELECT t_place(42020) AS s_barb, t_place(42021) AS s_lend \gset
SELECT t_record(2, 'Q942000020', :s_barb) AS s_barb_rec \gset
SELECT t_say(:s_barb_rec, 'name', 'Museum Barberini'), t_say(:s_barb_rec, 'location', pt(13.0601, 52.3953)), t_say(:s_barb_rec, 'admission', 'admitted', 2);
SELECT t_arrive(:s_barb_rec, 'accepted');
SELECT t_say(t_cur(:s_lend), 'name', 'Fixture lending museum'), t_say(t_cur(:s_lend), 'location', pt(2.3400, 48.8600));
SELECT t_work() AS s_monet, t_work() AS s_other \gset
SELECT t_say(t_cur_work(:s_monet), 'name', 'Monet (fixture)'), t_say(t_cur_work(:s_monet), 'held_at', :s_barb::text, skey => 'b');
SELECT t_say(t_cur_work(:s_other), 'name', 'Second work (fixture)'), t_say(t_cur_work(:s_other), 'held_at', :s_barb::text, skey => 'b');
SELECT settle_now(), t_open_due() >= 0;
SELECT holds_works || '/' || holds_masterpiece AS s_barb_before FROM memberships WHERE place_id = :s_barb AND kind_id = 2 \gset
SELECT t_say(t_cur_work(:s_monet), 'iconic', 'true');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-142 a Monet the Barberini already holds is marked iconic: the museum holds a masterpiece from that commit',
  :'s_barb_before' || '>' || (SELECT holds_works || '/' || holds_masterpiece FROM memberships WHERE place_id = :s_barb AND kind_id = 2), 'true/false>true/true');
SELECT t_retract(v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.work_id = :s_monet AND c.field = 'held_at' AND v.retracted_at IS NULL;
SELECT t_say(t_cur_work(:s_monet), 'held_at', :s_lend::text, skey => 'l', rl => 'loan');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-143 its only masterpiece lent elsewhere, the other work staying: the Barberini holds works and no masterpiece',
  (SELECT holds_works || '/' || holds_masterpiece FROM memberships WHERE place_id = :s_barb AND kind_id = 2), 'true/false');
ROLLBACK;

-- Lucy at the National Museum of Ethiopia, answered of Archaeology and of a planned kind (fixture: Science & nature
-- museums), then lent to Houston (#1753)
BEGIN;
INSERT INTO kinds (id, name, slug, live) VALUES (4201, 'Science & nature museums (fixture)', 'science-and-nature-fixture', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 4201);
SELECT t_place(42030) AS s_nme, t_place(42031) AS s_hmns \gset
SELECT t_say(t_cur(:s_nme), 'name', 'National Museum of Ethiopia'), t_say(t_cur(:s_nme), 'location', pt(38.7613, 9.0405));
SELECT t_say(t_cur(:s_hmns), 'name', 'Houston Museum of Natural Science'), t_say(t_cur(:s_hmns), 'location', pt(-95.3898, 29.7221));
SELECT t_work() AS s_lucy \gset
SELECT t_say(t_cur_work(:s_lucy), 'name', 'Lucy'), t_say(t_cur_work(:s_lucy), 'held_at', :s_nme::text, skey => 'h');
SELECT t_say(t_cur_work(:s_lucy), 'kind_answer', NULL, 5), t_say(t_cur_work(:s_lucy), 'kind_answer', NULL, 4201);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-144 Lucy answered of Archaeology and of a planned kind: the museum holding her is in both through her, offered in the live one only',
  (SELECT string_agg(kind_id || ':' || state || ':' || (admitted_through_work = :s_lucy) || ':' || (offered_days @> today_day()), ',' ORDER BY kind_id)
     FROM memberships WHERE place_id = :s_nme), '5:admitted:true:true,4201:admitted:true:false');
SELECT t_retract(v.id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id
 WHERE c.work_id = :s_lucy AND c.field = 'held_at' AND v.retracted_at IS NULL;
SELECT t_say(t_cur_work(:s_lucy), 'held_at', :s_hmns::text, skey => 'l', rl => 'loan');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-145 Lucy on loan in Houston: the answer goes with the work, and Addis Ababa''s museum leaves its kinds',
  (SELECT count(*) FROM memberships WHERE place_id = :s_nme) || '/'
  || (SELECT string_agg(kind_id || ':' || state || ':' || (admitted_through_work = :s_lucy), ',' ORDER BY kind_id) FROM memberships WHERE place_id = :s_hmns),
  '0/5:admitted:true,4201:admitted:true');
SELECT t_say(t_cur(:s_hmns), 'admission', 'refused', 5);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-146 a curators'' refusal of Houston in Archaeology stands over the work''s answer',
  (SELECT state || '/' || coalesce(admitted_through_work::text, 'none') FROM memberships WHERE place_id = :s_hmns AND kind_id = 5), 'refused/none');
SELECT expect_error('settle-147 a kind answer is a curator''s alone',
  format('SELECT t_say(t_record(5, %L, NULL, %s), %L, NULL, 5)', 'Q942000032', :s_lucy, 'kind_answer'), '23514');
ROLLBACK;

-- the Praetorium of Cologne, seen only inside the Archäologische Zone, carries it past Archaeology's line (its type a
-- site, 3 editions against 22); Places of worship's rule finds the Zone of none of its types, and that refusal of the
-- kind is not carried
BEGIN;
SELECT t_place(42070) AS s_lgl, t_place(42071) AS s_prae, t_place(42072) AS s_zone \gset
SELECT t_record(1, '9420', :s_lgl) AS s_lgl_rec \gset
SELECT t_say(:s_lgl_rec, 'name', 'Frontiers of the Roman Empire – The Lower German Limes (fixture)'), t_say(:s_lgl_rec, 'listed', NULL, 1, '2021-07');
SELECT t_say(t_cur(:s_prae), 'name', 'Praetorium of Cologne'), t_say(t_cur(:s_prae), 'location', pt(6.9585, 50.9383)),
       t_say(t_cur(:s_prae), 'part_of', :s_lgl::text, skey => 'limes', rl => 'component'),
       t_say(t_cur(:s_prae), 'within', :s_zone::text, skey => 'zone', rl => 'only_inside');
SELECT t_record(5, 'Q942000072', :s_zone) AS s_zone_rec5 \gset
SELECT t_record(4, 'Q942000072', :s_zone) AS s_zone_rec4 \gset
SELECT t_say(:s_zone_rec5, 'name', 'Archäologische Zone Köln'), t_say(:s_zone_rec5, 'location', pt(6.9580, 50.9385)),
       t_say(:s_zone_rec5, 'type', 'site', 5), t_say(:s_zone_rec5, 'admission', 'refused', 5, rsn => 'below-the-line');
SELECT t_say(:s_zone_rec4, 'admission', 'refused', 4, rsn => 'not-this-kind');
SELECT t_arrive(:s_zone_rec5, 'accepted'), t_arrive(:s_zone_rec4, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-148 the Zone is carried past Archaeology''s line through the Praetorium, and stays out of Places of worship, whose rule finds it of none of its types',
  (SELECT string_agg(kind_id || ':' || state || ':' || coalesce((admitted_through = :s_prae)::text, 'none'), ',' ORDER BY kind_id)
     FROM memberships WHERE place_id = :s_zone AND kind_id IN (4, 5)), '4:refused:none,5:admitted:true');
-- the refusal's reason decides, never a type, so a kind with no type words carries too. The Museo Arcivescovile of
-- Ravenna, below Art Museums' line (fixture), is the one way into the Archiepiscopal Chapel, a component of the Early
-- Christian Monuments of Ravenna, and is carried into Art Museums; the Zone, which Art Museums refuses as no art
-- museum, stays out of it
SELECT t_place(42073) AS s_rav, t_place(42074) AS s_rav_chapel, t_place(42075) AS s_rav_mus \gset
SELECT t_record(1, '9421', :s_rav) AS s_rav_rec \gset
SELECT t_say(:s_rav_rec, 'name', 'Early Christian Monuments of Ravenna'), t_say(:s_rav_rec, 'listed', NULL, 1, '1996-12');
SELECT t_say(t_cur(:s_rav_chapel), 'name', 'Archiepiscopal Chapel'), t_say(t_cur(:s_rav_chapel), 'location', pt(12.1981, 44.4153)),
       t_say(t_cur(:s_rav_chapel), 'part_of', :s_rav::text, skey => 'ravenna', rl => 'component'),
       t_say(t_cur(:s_rav_chapel), 'within', :s_rav_mus::text, skey => 'museum', rl => 'only_inside');
SELECT t_record(2, 'Q942000075', :s_rav_mus) AS s_rav_mus_rec2 \gset
SELECT t_record(2, 'Q942000072', :s_zone) AS s_zone_rec2 \gset
SELECT t_say(:s_rav_mus_rec2, 'name', 'Museo Arcivescovile'), t_say(:s_rav_mus_rec2, 'location', pt(12.1980, 44.4152)),
       t_say(:s_rav_mus_rec2, 'admission', 'refused', 2, rsn => 'below-the-line');
SELECT t_say(:s_zone_rec2, 'admission', 'refused', 2, rsn => 'not-this-kind');
SELECT t_arrive(:s_rav_mus_rec2, 'accepted'), t_arrive(:s_zone_rec2, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-149 the Museo Arcivescovile is carried into Art Museums through the Archiepiscopal Chapel, and the Zone, not of the kind, stays refused there',
  (SELECT string_agg(CASE place_id WHEN :s_rav_mus THEN 'museum' ELSE 'zone' END || ':' || state || ':'
                     || coalesce((admitted_through = :s_rav_chapel)::text, 'none'), ',' ORDER BY place_id)
     FROM memberships WHERE place_id IN (:s_rav_mus, :s_zone) AND kind_id = 2), 'zone:refused:none,museum:admitted:true');
ROLLBACK;

-- the Belfries of Belgium and France, whose Flemish parts are each "Stadhuis met Belfort" (fixture items and labels);
-- the walk's edges are part_edges' alone
BEGIN;
SELECT t_place(42040) AS s_bel, t_place(42041) AS s_bel1, t_place(42042) AS s_bel2, t_place(42043) AS s_bel3,
       t_place(42044) AS s_bel4 \gset
SELECT t_say(t_cur(:s_bel), 'name', 'Belfries of Belgium and France');
SELECT t_say(t_cur(x.p), 'name', x.n), t_say(t_cur(x.p), 'location', pt(x.lon, x.lat)),
       t_say(t_cur(x.p), 'part_of', :s_bel::text, skey => 'bel', rl => 'component')
  FROM (VALUES (:s_bel1, 'Stadhuis met Belfort', 4.1010, 51.0280), (:s_bel2, 'Stadhuis met Belfort', 2.8640, 51.0320),
               (:s_bel3, 'Stadhuis met Belfort', 3.5560, 51.1850), (:s_bel4, 'Belfort van Brugge', 3.2248, 51.2085)) x(p, n, lon, lat);
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q942000041', :s_bel1), ('wikidata', 'Q942000042', :s_bel2),
       ('wikidata', 'Q942000043', :s_bel3);
INSERT INTO item_labels (item, lang, label) VALUES ('Q942000041', 'nl', 'Stadhuis van Dendermonde'),
       ('Q942000042', 'nl', 'Stadhuis van Diksmuide'), ('Q942000043', 'nl', 'Stadhuis van Eeklo');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-150 three parts named Stadhuis met Belfort read apart by their items'' labels; a part named like no other keeps its name',
  (SELECT string_agg(part_name_apart(x, :s_bel), ' | ' ORDER BY x) FROM unnest(ARRAY[:s_bel1, :s_bel2, :s_bel3, :s_bel4]) x),
  'Stadhuis van Dendermonde | Stadhuis van Diksmuide | Stadhuis van Eeklo | Belfort van Brugge');
SELECT expect('settle-151 an edge is spelled once: settle()''s steps keep part_edges()'' edges, and the check finds the Belfries'' four leaves in step',
  (SELECT count(*) FROM pg_proc WHERE proname LIKE 'settle%' AND prosrc LIKE '%''component'', ''member'', ''copy''%') || '/'
  || (SELECT count(*) FROM pg_proc WHERE proname = 'part_edges' AND prosrc LIKE '%''component'', ''member'', ''copy''%') || '/'
  || (SELECT count(*) FROM whole_leaves WHERE whole_id = :s_bel) || '/'
  || (SELECT count(*) FROM whole_leaves_out_of_step() WHERE whole_id = :s_bel), '0/1/4/0');
ROLLBACK;

-- Dance (I) at MoMA is a version of Dance II that Matisse made, not a copy
BEGIN;
SELECT t_work() AS s_dance2, t_work() AS s_dance1, t_work() AS s_orig, t_work() AS s_cast \gset
SELECT t_say(t_cur_work(:s_dance2), 'name', 'Dance II'), t_say(t_cur_work(:s_dance1), 'name', 'Dance (I)'),
       t_say(t_cur_work(:s_dance1), 'copy_of', :s_dance2::text, rl => 'version');
SELECT t_say(t_cur_work(:s_orig), 'name', 'Original (fixture)'), t_say(t_cur_work(:s_cast), 'name', 'Cast (fixture)'),
       t_say(t_cur_work(:s_cast), 'copy_of', :s_orig::text);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-152 Dance II is no set of copies, its version a work of its own; an original with a copy is one',
  (SELECT string_agg(has_copies::text, '/' ORDER BY id) FROM works WHERE id IN (:s_dance2, :s_orig)), 'false/true');
ROLLBACK;

-- "place de la République" in Lyon and "Place de la République" in Paris (ADR-0160 d2, #1967)
BEGIN;
SELECT t_place(42060) AS s_rl, t_place(42061) AS s_rp, t_place(42062) AS s_bc \gset
SELECT t_record(9, 'Q942000060', :s_rl) AS s_rl_rec, t_record(9, 'Q942000061', :s_rp) AS s_rp_rec, t_record(9, 'Q942000062', :s_bc) AS s_bc_rec \gset
SELECT t_say(x.r, 'name', x.n), t_say(x.r, 'subtitle', x.sub), t_say(x.r, 'location', pt(x.lon, x.lat)),
       t_say(x.r, 'type', 'square', 9), t_say(x.r, 'admission', 'admitted', 9)
  FROM (VALUES (:s_rl_rec, 'place de la République', 'square in Lyon', 4.8357, 45.7606),
               (:s_rp_rec, 'Place de la République', 'square in Paris', 2.3631, 48.8674),
               (:s_bc_rec, 'Place Bellecour', 'square in Lyon', 4.8320, 45.7578)) x(r, n, sub, lon, lat);
SELECT t_arrive(r, 'accepted') FROM unnest(ARRAY[:s_rl_rec, :s_rp_rec, :s_bc_rec]) r;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-153 two squares of one name, in either capitalization, read apart by the town their subtitles name; a name of its own reads as it stands',
  name_apart(:s_rl) || ' | ' || name_apart(:s_rp) || ' | ' || name_apart(:s_bc),
  'place de la République (Lyon) | Place de la République (Paris) | Place Bellecour');
ROLLBACK;

-- six fixture churches at Lalibela (readers, guide editions and editions are fixture numbers), one with no point, the
-- least known pinned 'list', and two waiting arrivals alike but for their guides (ADR-0177, ADR-0055, ADR-0172 d1,
-- ADR-0180)
BEGIN;
SELECT t_run(4) AS s_pw_run \gset
CREATE TEMP TABLE commit_ch (k int, lon float, lat float, readers int, guide int, editions int, id int, rec int);
INSERT INTO commit_ch (k, lon, lat, readers, guide, editions) VALUES
  (1, 39.0470, 12.0310, 500, 1, 40), (2, 39.0475, 12.0315, 500, 7, 40), (3, 39.0480, 12.0320, NULL, 1, 60),
  (4, 39.0485, 12.0325, 2, 1, 60), (5, 39.0490, 12.0330, 1, 0, 1), (6, NULL, NULL, 500, 1, 40),
  (7, 39.3000, 12.3000, 500, 1, 40), (8, 39.3100, 12.3100, 500, 7, 40);
UPDATE commit_ch SET id = t_place(42100 + k);
UPDATE commit_ch SET rec = t_record(4, 'Q' || (942000100 + k), id);
SELECT count(t_say(rec, 'name', 'Lalibela fixture church ' || k)), count(t_say(rec, 'type', 'church', 4)),
       count(t_say(rec, 'admission', 'admitted', 4)), count(t_say(rec, 'editions', editions::text)),
       count(t_say(rec, 'guide_editions', guide::text)) FROM commit_ch;
SELECT count(t_say(rec, 'location', pt(lon, lat))) FROM commit_ch WHERE lon IS NOT NULL;
SELECT count(t_say(rec, 'readers', readers::text)) FROM commit_ch WHERE readers IS NOT NULL;
SELECT count(t_arrive(rec, 'accepted')) FROM commit_ch WHERE k <= 6;
SELECT t_say(t_cur(id), 'crowding', 'list', 4) FROM commit_ch WHERE k = 5;
SELECT settle_now(), t_open_due() >= 0;
SELECT t_score_fame(4) > 0;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('settle-154 fame reads whether a guide uses the item, not how many: one Wikivoyage edition or seven, alike churches score alike, admitted or waiting; the count is kept',
  (SELECT (max(mf.fame) = min(mf.fame)) || ':' || count(mf.fame) FROM commit_ch u JOIN memberships m ON m.place_id = u.id AND m.kind_id = 4 LEFT JOIN membership_fame mf ON mf.place_id = m.place_id AND mf.kind_id = m.kind_id WHERE u.k IN (1, 2)) || '/'
  || (SELECT m.state || ':' || (max(mf.fame) = min(mf.fame)) || ':' || count(mf.fame) FROM commit_ch u JOIN memberships m ON m.place_id = u.id AND m.kind_id = 4 LEFT JOIN membership_fame mf ON mf.place_id = m.place_id AND mf.kind_id = m.kind_id WHERE u.k IN (7, 8) GROUP BY m.state) || '/'
  || (SELECT mf.guide_editions FROM commit_ch u JOIN memberships m ON m.place_id = u.id AND m.kind_id = 4 LEFT JOIN membership_fame mf ON mf.place_id = m.place_id AND mf.kind_id = m.kind_id WHERE u.k = 2),
  'true:2/waiting:true:2/7');
SELECT expect('settle-155 a church no source gives readers for is unmeasured there, not least read: it outranks one alike but for the fewest readers',
  (SELECT (af.fame > bf.fame)::text FROM commit_ch ua JOIN memberships a ON a.place_id = ua.id AND a.kind_id = 4 LEFT JOIN membership_fame af ON af.place_id = a.place_id AND af.kind_id = a.kind_id, commit_ch ub JOIN memberships b ON b.place_id = ub.id AND b.kind_id = 4 LEFT JOIN membership_fame bf ON bf.place_id = b.place_id AND bf.kind_id = b.kind_id
    WHERE ua.k = 3 AND ub.k = 4), 'true');
SELECT expect('settle-156 a church with no point is no candidate: it keeps its signals and no fame',
  (SELECT m.state || '/' || (mf.fame IS NULL) || '/' || mf.editions FROM commit_ch u JOIN memberships m ON m.place_id = u.id AND m.kind_id = 4 LEFT JOIN membership_fame mf ON mf.place_id = m.place_id AND mf.kind_id = m.kind_id WHERE u.k = 6), 'admitted/true/40');
SELECT expect('settle-157 the least known church, pinned to the list, still holds the rule''s count: four better known within 10 km',
  (SELECT better_near || '/' || crowded || '/' || crowding_pin FROM commit_ch u JOIN memberships m ON m.place_id = u.id AND m.kind_id = 4 WHERE u.k = 5), '4/false/list');
ROLLBACK;
