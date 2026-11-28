-- smoke/24-kept.sql: Kept from today (model.sql § 12): curators' scopes, the readership and guide copies admission
-- reads, an item's labels.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/11-kept.sql.
-- It holds ADR-0052, ADR-0134.
-- Cases kept-012 to kept-034.
-- It needs from earlier files:
--   smoke/14-regions-guards-and-mirror.sql: the variable :catalogue_before
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- a Wikidata source states its fame line, and the admin's line control moves it within the rules
SELECT expect('kept-012 Places of worship enters at 22 Wikipedia editions and stays at 18; Archaeology''s finds at 18 and 15',
  (SELECT string_agg(id || ':' || concat_ws('/', enter_editions, stay_editions, find_enter_editions, find_stay_editions), ',' ORDER BY id)
     FROM sources WHERE enter_editions IS NOT NULL), '4:22/18,5:22/18/18/15');
BEGIN;
UPDATE sources SET enter_editions = 25, stay_editions = 20 WHERE id = 4; -- the admin's line control
SELECT expect('kept-013 the admin moves Places of worship''s line', (SELECT enter_editions || '/' || stay_editions FROM sources WHERE id = 4), '25/20');
SELECT expect_error('kept-014 a stay line above the enter line would refuse what the run just admitted', 'UPDATE sources SET stay_editions = 26 WHERE id = 4', '23514');
SELECT expect_error('kept-015 a line of 1001 editions admits nothing: a typo', 'UPDATE sources SET enter_editions = 1001 WHERE id = 4', '23514');
SELECT expect_error('kept-016 a finds'' line stands only beside the places''', 'UPDATE sources SET find_enter_editions = 18, find_stay_editions = 15 WHERE id = 6', '23514');
SELECT expect_error('kept-017 UNESCO keeps no editions line', 'UPDATE sources SET enter_editions = 22, stay_editions = 18 WHERE id = 1', '23514');
ROLLBACK;

-- an item id is never a name; a place no language names is offered to no reader until it is named; the run looks past
-- the reading languages into the country's. Mogilev's Stargazer (Q61890612) has a Russian label and none in the reading
-- languages; Belarus's languages are Belarusian and Russian.
BEGIN;
UPDATE countries SET languages = '{be,ru}' WHERE key = 'BY';
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9201);
SELECT t_record(12, 'Q61890612', 9201) AS ring_star \gset
SELECT t_say(:ring_star, 'location', pt(30.3317, 53.8947));
SELECT t_say(t_cur(9201), 'admission', 'admitted', 3);
SELECT expect_error('kept-018 the label service''s answer for an item with no label, its id, is refused as a name', format('SELECT t_say(%s, %L, %L)', :ring_star, 'name', 'Q61890612'), '23514');
SELECT settle_now();
SELECT expect('kept-019 admitted with no name: offered to no reader, and the queue asks for its name',
  (SELECT state || '/' || isempty(offered_days) FROM memberships WHERE place_id = 9201 AND kind_id = 3) || '/' || (SELECT count(*) FROM queue WHERE place_id = 9201 AND ask = 'unnamed'),
  'admitted/true/1');
-- the run asks the label service in the reading languages, then Belarus's, and finds the Russian label
SELECT t_say(:ring_star, 'name', 'Памятник Звездочёту', lng => (SELECT languages[2] FROM countries WHERE key = 'BY'));
SELECT settle_now();
SELECT expect('kept-020 named in Russian, the language of the country it stands in: offered, and nothing is asked',
  (SELECT p.name || ' (' || s.lang || ')' FROM places p JOIN shown_claims s ON s.place_id = p.id AND s.field = 'name' WHERE p.id = 9201)
  || '/' || offered(9201, 3, today_day()) || '/' || (SELECT count(*) FROM queue WHERE place_id = 9201 AND ask = 'unnamed'),
  'Памятник Звездочёту (ru)/true/0');
-- a place no language names waits for a curator's name
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9202);
SELECT t_say(t_record(12, 'Q9200802', 9202), 'location', pt(30.3350, 53.8960));
SELECT t_say(t_cur(9202), 'admission', 'admitted', 3);
SELECT settle_now();
SELECT expect('kept-021 no language names it: not offered, asked', offered(9202, 3, today_day()) || '/' || (SELECT count(*) FROM queue WHERE place_id = 9202 AND ask = 'unnamed'), 'false/1');
SELECT t_say(t_cur(9202), 'name', 'A sculpture on Leninskaya Street (fixture)');
SELECT settle_now();
SELECT expect('kept-022 a curator names it: offered, and the ask is answered', offered(9202, 3, today_day()) || '/' || (SELECT count(*) FROM queue WHERE place_id = 9202 AND ask = 'unnamed'), 'true/0');
SELECT expect_error('kept-023 an item id is no label either', $$INSERT INTO item_labels (item, lang, label) VALUES ('Q61890612', 'en', 'Q61890612')$$, '23514');
ROLLBACK;

-- what a run read is dated in one home: a Wikidata run names the entities dump it read, and an OpenStreetMap fact its
-- own door and instant (claim_versions.evidence, ADR-0134 d5)
BEGIN;
INSERT INTO runs (source_id, copies_read) VALUES (5, '{"wikidata-entities": "2026-10-26"}') RETURNING id AS ring_wd_run \gset
SELECT expect('kept-024 the dump''s date is among the copies the run read, and nowhere else',
  (SELECT copies_read ->> 'wikidata-entities' FROM runs WHERE id = :ring_wd_run) || '/' || (SELECT count(*) FROM information_schema.columns WHERE table_name = 'runs' AND column_name ~ 'dumped'),
  '2026-10-26/0');
ROLLBACK;

-- the policy values the schema copies from @tyr/shared are generated (db:fields:check), and the picture rule is the
-- package's whole: a Commons description page ends like a picture and is none
SELECT expect('kept-025 a file is a picture, the page about it and a language edition''s own upload are not; the near-global span and the short move are the package''s',
  is_picture_url('https://commons.wikimedia.org/wiki/Special:FilePath/Louvre_Museum_Wikimedia_Commons.jpg') || '/'
  || is_picture_url('https://commons.wikimedia.org/wiki/File:Louvre_Museum_Wikimedia_Commons.jpg') || '/'
  || is_picture_url('https://commons.wikimedia.org/wiki/File%3ALouvre_Museum_Wikimedia_Commons.jpg') || '/'
  || is_picture_url('https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg') || '/' || near_global_deg() || '/' || short_move_m(),
  'true/false/false/false/350/250');

-- the tables a copier writes name it (check-owners.mjs reads the comments), and item_labels' reader answers a reader in
-- their languages, else the 'mul' label, else any, and never with the item's id
BEGIN;
INSERT INTO item_labels (item, lang, label) VALUES ('Q61890612', 'ru', 'Памятник Звездочёту'),
  ('Q9202401', 'de', 'Prüfstück'), ('Q9202401', 'mul', 'Test piece'), ('Q9202401', 'fr', 'Pièce d''essai');
SELECT expect('kept-026 the label in the reader''s language, else mul, else any; none for an item with no label',
  concat_ws('/', item_label('Q9202401', '{fr,en}'), item_label('Q9202401', '{en}'), item_label('Q61890612', '{en,de}'), coalesce(item_label('Q9202402', '{en}'), '-')),
  'Pièce d''essai/Test piece/Памятник Звездочёту/-');
ROLLBACK;

-- a measured count of venues is an input keyed on its place and kind, so settle taking a membership away takes no
-- measurement with it
BEGIN;
SELECT t_place(9125) AS c_ven \gset
SELECT t_record(4, 'Q9190125', :c_ven) AS c_ven_rec \gset
SELECT t_say(:c_ven_rec, 'name', 'Sant''Agnese in Agone'), t_say(:c_ven_rec, 'location', pt(12.4727, 41.8989));
SELECT t_say(:c_ven_rec, 'admission', 'admitted', 4);
SELECT t_arrive(:c_ven_rec, 'accepted');
SELECT settle_now();
INSERT INTO place_venues (place_id, kind_id, venues, radius_m) VALUES (:c_ven, 4, 3, 150);
SET LOCAL ROLE tyr_settle;
DELETE FROM memberships WHERE place_id = :c_ven;
RESET ROLE;
SELECT expect('kept-027 the count outlives the membership settle took away', (SELECT venues || '/' || radius_m FROM place_venues WHERE place_id = :c_ven AND kind_id = 4), '3/150');
ROLLBACK;

SELECT (t_left(9100, 9199, 'Q91901%') + (SELECT count(*) FROM users WHERE uuid LIKE '00000000-0000-4000-8000-0000091%') + (SELECT count(*) FROM world_views WHERE name LIKE 'catalogue%')) AS catalogue_after \gset
SELECT expect('kept-028 the part leaves nothing behind', (:catalogue_after - :catalogue_before)::text, '0');

-- Ephesus's World Heritage item, with a Turkish article and no English one (fixture items), and the work a rule
-- admitted a record for (ADR-0052 d1)
BEGIN;
SELECT t_place(42050) AS s_eph \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q942000050', :s_eph);
INSERT INTO identifiers (scheme, value, place_id, role, decided_by, decided_at) VALUES ('wikidata', 'Q942000051', :s_eph, 'removed', 1, now());
SELECT t_record(5, 'Q942000052', :s_eph) AS s_eph_rec \gset
INSERT INTO record_rule_reads (run_id, record_id, rule, works, admitted_for)
SELECT last_seen_run_id, id, 'admitted-by-works', 3, 'Q942000053' FROM records WHERE id = :s_eph_rec;
SELECT t_work() AS s_eph_w \gset
SELECT t_say(t_cur_work(:s_eph_w), 'name', 'Artemis of Ephesus (fixture)'), t_say(t_cur_work(:s_eph_w), 'found_at_item', 'Q942000054');
SELECT expect('kept-029 the editions are copied for every item the catalogue names, one with no English article as any: an identifier, a rule''s admitting work, a statement''s item; never an id a curator removed',
  (SELECT string_agg(i, ',' ORDER BY i) FROM catalogue_items() i WHERE i LIKE 'Q942000___'), 'Q942000050,Q942000052,Q942000053,Q942000054');
INSERT INTO wikipedia_editions (item, wiki, title, size) VALUES ('Q942000050', 'trwiki', 'Efes', 41000),
       ('Q942000050', 'dewiki', 'Ephesos', 52000), ('Q942000050', 'frwiki', 'Éphèse', 30000);
SELECT expect('kept-030 past the reader''s language (Japanese), English and Turkish, the largest edition left by size is read',
  (SELECT wiki FROM wikipedia_editions WHERE item = 'Q942000050' AND wiki NOT IN ('jawiki', 'enwiki', 'trwiki') ORDER BY size DESC, wiki LIMIT 1), 'dewiki');
SELECT expect_error('kept-031 an edition holds its size',
  format('INSERT INTO wikipedia_editions (item, wiki, title) VALUES (%L, %L, %L)', 'Q942000050', 'itwiki', 'Efeso'), '23502');
-- a copier's "unknown" written as -1 would rank the Italian edition below every real one rather than be refused
SELECT expect_error('kept-032 and a size it holds is never negative',
  format('INSERT INTO wikipedia_editions (item, wiki, title, size) VALUES (%L, %L, %L, -1)', 'Q942000050', 'itwiki', 'Efeso'), '23514');
SELECT expect_error('kept-033 the work a rule admitted a record for is an item, not a name',
  format('UPDATE record_rule_reads SET admitted_for = %L WHERE record_id = %s', 'Pietà', :s_eph_rec), '23514');
ROLLBACK;

SELECT expect('kept-034 the part leaves nothing behind',
  ((SELECT count(*) FROM places WHERE id BETWEEN 42000 AND 42199) + (SELECT count(*) FROM identifiers WHERE value LIKE 'Q942000___' OR (scheme = 'whc' AND value = '9420'))
   + (SELECT count(*) FROM kinds WHERE id = 4201) + (SELECT count(*) FROM wikipedia_editions WHERE item LIKE 'Q942000___'))::text, '0');
