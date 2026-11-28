-- smoke/27-settle-lists.sql: The catalogue's register changes settled, each rule with a case.
-- It runs under the canon's releases.
-- It holds ADR-0219 d9 (a traveller's stored state).
-- Cases settle-750 to settle-751: a source's register change names its works for the worker as well as its places,
-- and a kind made captive names its places, whose settle reaches the travellers who saw something there.
-- It needs from earlier files nothing but smoke.sql's helpers (t_wd_work, t_admitted_place, t_user, t_saw,
-- t_settle_later) and the base layer (smoke/01-base.sql): its kinds, places, works and travellers are its own, rolled back.

-- ---------------------------------------------------------------- a source's register change and its works
-- Rodin's The Thinker, as Wikidata states it (a work): Wikidata's priority changed reorders every statement it makes,
-- the work's name among them, so the change names the work for the worker, as it names the places
BEGIN;
SELECT t_wd_work(96500001, 'The Thinker (register fixture)') AS sl_thinker \gset
SELECT settle_now();
UPDATE sources SET priority = priority + 1 WHERE id = 12;
SELECT expect('settle-750 a source''s register change names every subject it states about for the worker, its works too: Wikidata''s priority changed names The Thinker for the worker',
  EXISTS (SELECT 1 FROM settle_later s WHERE s.work_id = :sl_thinker)::text,
  'true');
ROLLBACK;

-- ---------------------------------------------------------------- a kind made captive
-- The Nairobi Animal Orphanage, in a kind of zoos not yet said to hold its animals captive: a lion seen there is a wild
-- sighting in the traveller's rows. The kind made captive names its places for the worker, whose settle marks the
-- traveller, and the pass stores the sighting as captive (counted beside the tick, never in the wild)
BEGIN;
INSERT INTO kinds (id, name, slug, verb) VALUES (9650, 'Wildlife (register fixture)', 'wildlife-register-fixture', 'seen');
INSERT INTO kinds (id, name, slug) VALUES (9651, 'Zoos (register fixture)', 'zoos-register-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9650), (11, 9651);
INSERT INTO identifiers (scheme, value, place_id) SELECT 'wikidata', 'Q96500201', t_place() RETURNING place_id AS sl_lion \gset
SELECT t_say(t_cur(:sl_lion), 'name', 'Lion (register fixture)'), t_say(t_cur(:sl_lion), 'is_class'),
       t_say(t_cur(:sl_lion), 'admission', 'admitted', 9650, rsn => 'curator-word');
SELECT t_admitted_place('Nairobi Animal Orphanage (register fixture)', 9651, 36.7947, -1.3727) AS sl_orphanage \gset
SELECT settle_now();
SELECT t_user(96501, 'a lion seen at the Nairobi Animal Orphanage (register fixture)') AS sl_u \gset
SELECT t_saw(:sl_u, :sl_lion, :sl_orphanage, NULL);
SELECT settle_now();
SELECT string_agg(DISTINCT s.captive::text, ',') AS sl_seen_before, traveller_marked(:sl_u) AS sl_marked_before FROM traveller_seen s
 WHERE s.user_id = :sl_u AND s.at_place_id = :sl_orphanage \gset
UPDATE kinds SET captive = true WHERE id = 9651;
SELECT EXISTS (SELECT 1 FROM settle_later s WHERE s.place_id = :sl_orphanage) AS sl_named \gset
SELECT t_settle_later() >= 1 AS sl_settled \gset
SELECT traveller_marked(:sl_u) AS sl_marked \gset
SELECT settle_traveller(:sl_u) = :sl_u AS sl_passed \gset
SELECT expect('settle-751 a kind made captive names its places for the worker, whose settle marks the travellers who saw something there: the zoos'' kind made captive, the lion seen at the Nairobi Animal Orphanage is wild before, the traveller is marked, and the pass stores it captive',
  :'sl_seen_before' || '/' || :'sl_marked_before' || '/' || :'sl_named' || '/' || :'sl_marked' || '/'
  || (SELECT string_agg(DISTINCT s.captive::text, ',') FROM traveller_seen s WHERE s.user_id = :sl_u AND s.at_place_id = :sl_orphanage),
  'false/f/t/t/true');
ROLLBACK;
