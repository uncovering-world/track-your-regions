-- smoke/17-registers.sql: The catalogue's registers (model.sql § 6 and § 18): kinds, sources, the kinds each source
-- speaks of, and the fields a claim may state.
-- It runs under the canon's releases. Its cases that run under the provider's mirror are in smoke/05-registers.sql.
-- It holds ADR-0043, ADR-0166, ADR-0210, ADR-0217.
-- Cases registers-017 to registers-049.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- UNESCO's region of a site (Türkiye under "Europe and North America") is dropped on purpose: a grouping of states
-- parties is a view of countries, never a field of a place
SELECT expect('registers-017 no field holds UNESCO''s region', (SELECT count(*) FROM fields WHERE name ~ 'region')::text, '0');

-- a planned kind is a kinds row not live, named on its register line; a curator's answer files a place under it.
-- Michelangelo's David arrives in Monuments & memorials; a curator answers that it belongs to a planned kind.
BEGIN;
INSERT INTO kinds (id, name, slug, live) VALUES (9221, 'Sculptures (fixture)', 'sculptures-fixture', false);
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9221);
INSERT INTO coverage_kinds (slug, name, form, definition, status, kind_id) VALUES ('sculptures-fixture', 'Sculptures (fixture)', 'place', 'a fixture', 'proposed', 9221);
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9221);
SELECT t_record(6, 'Q9202101', 9221) AS ring_david \gset
SELECT t_say(:ring_david, 'name', 'David'), t_say(:ring_david, 'location', pt(11.2587, 43.7768)), t_say(:ring_david, 'admission', 'admitted', 6);
SELECT t_arrive(:ring_david, 'refused');
SELECT t_say(t_cur(9221), 'name', 'David');
SELECT t_say(t_cur(9221), 'admission', 'admitted', 9221);
SELECT settle_now();
SELECT expect('registers-018 refused in Monuments & memorials, filed under the planned kind, offered nowhere, and counted as its demand',
  (SELECT string_agg(kind_id || ':' || state || ':' || (NOT isempty(offered_days))::text, ',' ORDER BY kind_id) FROM memberships WHERE place_id = 9221)
  || '/' || (SELECT count(*) FROM memberships m JOIN kinds k ON k.id = m.kind_id JOIN coverage_kinds c ON c.kind_id = k.id
              WHERE NOT k.live AND c.status = 'proposed' AND m.state = 'admitted'),
  '6:refused:false,9221:admitted:false/1');
ROLLBACK;

-- a listing period means the same in every list: a square's on a city's register (fixture)
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (9226);
SELECT t_say(t_cur(9226), 'name', 'A listed square (fixture)'), t_say(t_cur(9226), 'location', pt(-3.7074, 40.4155)),
       t_say(t_cur(9226), 'admission', 'admitted', 9), t_say(t_cur(9226), 'listed', NULL, 9, '1998');
SELECT settle_now();
SELECT expect('registers-019 Squares & streets keeps a listing period: offered from it, not before',
  offered(9226, 9, d('2000-06-01')) || '/' || offered(9226, 9, d('1990-06-01')), 'true/false');
ROLLBACK;
BEGIN;
INSERT INTO places (id) OVERRIDING SYSTEM VALUE VALUES (41201), (41202), (41203), (41204), (41205), (41206), (41207), (41208), (41209);
INSERT INTO works (id) OVERRIDING SYSTEM VALUE VALUES (41201);

-- a run states a Commons file only; a file we host is a curator's to name (ADR-0043 d3)
SELECT t_record(3, 'Q41201', 41201) AS fld_art_rec \gset
SELECT expect_error('registers-020 a run of Public art cannot state a picture we host',
  format('SELECT t_say(%s, %L, %L, cr => %L)', :fld_art_rec, 'picture', '/images/fld-41201.jpg', '{"author":"A photographer (fixture)","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/","detailsUrl":"https://commons.wikimedia.org/wiki/File:Fld_41201.jpg"}'), '23514');
SELECT t_say(:fld_art_rec, 'picture', 'https://commons.wikimedia.org/wiki/Special:FilePath/Fld_41201.jpg', cr => '{"author":"A photographer (fixture)","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/","detailsUrl":"https://commons.wikimedia.org/wiki/File:Fld_41201.jpg"}') AS fld_pic_run,
       t_say(t_cur(41201), 'picture', '/images/fld-41201.jpg', cr => '{"author":"A curator (fixture)","license":"CC BY 4.0","licenseUrl":null,"detailsUrl":null}') AS fld_pic_cur \gset
SELECT expect('registers-021 the run''s Commons file and a curator''s hosted file are pictures',
  (SELECT string_agg(c.source_id || ':' || v.value_text, ' ' ORDER BY c.source_id) FROM claim_versions v JOIN claims c ON c.id = v.claim_id WHERE v.id IN (:fld_pic_run, :fld_pic_cur)),
  '3:https://commons.wikimedia.org/wiki/Special:FilePath/Fld_41201.jpg 11:/images/fld-41201.jpg');

-- a work Art Museums places at a museum (41202) by English Wikipedia's list of the museum's works, which the work's own
-- statements do not name, says so (ADR-0166 d3)
SELECT t_record(2, 'Q41202', NULL, 41201) AS fld_work_rec \gset
SELECT t_say(:fld_work_rec, 'held_at', '41202', skey => 'shelf', rsn => 'wikipedia-shelf') AS fld_shelf \gset
SELECT expect('registers-022 a work placed by Wikipedia''s shelf is marked so', (SELECT field || ':' || reason FROM claim_versions WHERE id = :fld_shelf), 'held_at:wikipedia-shelf');
SELECT expect_error('registers-023 a mark the registry does not know is refused',
  format('SELECT t_say(%s, %L, %L, skey => %L, rsn => %L)', :fld_work_rec, 'held_at', '41202', 'guess', 'guessed-shelf'), '23514');

-- St Magnus Cathedral (41203) ended its Catholic use in 1560, at the Reformation; an item that gives the end of a use
-- with no name and no start is reported so, and a curator names it (ADR-0217 d2)
SELECT t_record(4, 'Q41203', 41203) AS fld_magnus_rec \gset
SELECT t_say(:fld_magnus_rec, 'use', NULL, NULL, NULL, '1560', skey => 'ended') AS fld_use \gset
SELECT expect('registers-024 an unnamed use is the end of one',
  (SELECT coalesce(value_text, '(unnamed)') || ':' || coalesce(valid_from, '?') || '-' || valid_until FROM claim_versions WHERE id = :fld_use),
  '(unnamed):?-1560');
SELECT t_say(t_cur(41203), 'use', 'Catholic cathedral', NULL, '1137', '1560', skey => 'cathedral', ans => :fld_use) AS fld_use_named \gset
SELECT expect('registers-025 a curator names the use the run reported unnamed',
  (SELECT value_text || ' ' || valid_from || '-' || valid_until || ', answering ' || (answers_version_id = :fld_use) FROM claim_versions WHERE id = :fld_use_named),
  'Catholic cathedral 1137-1560, answering true');
SELECT expect_error('registers-026 an unnamed use that has not ended says nothing, and is refused',
  format('SELECT t_say(%s, %L, NULL, NULL, NULL, %L, skey => %L)', :fld_magnus_rec, 'use', '..', 'open'), '23514');
SELECT expect_error('registers-027 an unnamed use with a start of its own is refused: a start comes with a name',
  format('SELECT t_say(%s, %L, NULL, NULL, %L, %L, skey => %L)', :fld_magnus_rec, 'use', '1137', '1560', 'both'), '23514');
SELECT expect_error('registers-028 a name is never left unnamed', format('SELECT t_say(%s, %L, NULL)', :fld_magnus_rec, 'name'), '23514');
SELECT expect_error('registers-029 nor a description', format('SELECT t_say(t_cur(%s), %L, NULL)', 41203, 'description'), '23514');

-- a season runs from a month, with a day where known, to another, open or held (ADR-0217 d9): Sceilg Mhichíl (41204)
-- from mid-May to September, the Gion Matsuri (41205) 1 to 31 July
SELECT t_say(t_cur(41204), 'season', 'open:05/09', skey => 'open:05/09') AS fld_s1,
       t_say(t_cur(41204), 'season', 'open:05-15/09~', skey => 'open:05-15/09~') AS fld_s2,
       t_say(t_cur(41205), 'season', 'held:07-01/07-31', skey => 'held:07-01/07-31') AS fld_s3 \gset
SELECT expect('registers-030 a month alone, a month and day, and a held window are seasons',
  (SELECT string_agg(value_code, ',' ORDER BY id) FROM claim_versions WHERE id IN (:fld_s1, :fld_s2, :fld_s3)),
  'open:05/09,open:05-15/09~,held:07-01/07-31');
SELECT expect_error('registers-031 a month is two digits', format('SELECT t_say(t_cur(%s), %L, %L, skey => %L)', 41204, 'season', 'open:5/9', 'open:5/9'), '23514');
SELECT expect_error('registers-032 a window has two ends', format('SELECT t_say(t_cur(%s), %L, %L, skey => %L)', 41205, 'season', 'held:07', 'held:07'), '23514');

-- a component line with no name of its own (a station of the Struve Arc, 1187-005, Seville's 383bis-001) is never named
-- by its reference, its list line or an OpenStreetMap object (ADR-0210 d4)
SELECT t_record(10, '41201-005#1', 41206) AS fld_line_rec \gset
SELECT expect_error('registers-033 no component reference is a name', format('SELECT t_say(%s, %L, %L)', :fld_line_rec, 'name', '1187-005'), '23514');
SELECT expect_error('registers-034 nor one with a suffix', format('SELECT t_say(%s, %L, %L)', :fld_line_rec, 'name', '383bis-001'), '23514');
SELECT expect_error('registers-035 nor one with a two-digit line and a suffix', format('SELECT t_say(%s, %L, %L)', :fld_line_rec, 'name', '1142-01bis'), '23514');
SELECT expect_error('registers-036 nor a list line', format('SELECT t_say(%s, %L, %L)', :fld_line_rec, 'name', '985ter-001#2'), '23514');
SELECT expect_error('registers-037 nor a site''s list line', format('SELECT t_say(%s, %L, %L)', :fld_line_rec, 'name', '775#1'), '23514');
SELECT expect_error('registers-038 nor an OpenStreetMap way', format('SELECT t_say(t_cur(%s), %L, %L)', 41206, 'name', 'way/1032001'), '23514');
SELECT expect_error('registers-039 nor a relation', format('SELECT t_say(t_cur(%s), %L, %L)', 41206, 'name', 'relation/2514541'), '23514');
SELECT t_say(:fld_line_rec, 'name', 'Fuglenes (fixture)') AS fld_n1, t_say(t_cur(41207), 'name', '1914-1918') AS fld_n2,
       t_say(t_cur_work(41201), 'name', '1984') AS fld_n3 \gset
SELECT expect('registers-040 a station''s own name stands, and so does a memorial''s span of years and a work''s year',
  (SELECT string_agg(value_text, ', ' ORDER BY id) FROM claim_versions WHERE id IN (:fld_n1, :fld_n2, :fld_n3)),
  'Fuglenes (fixture), 1914-1918, 1984');

-- a stretch of aqueduct (41208) under Archaeology's world bars (fixture figures, #2446). The refusal is its rule's
-- code; its figures are the place's statements and its bars the run's, so the card words them
SELECT t_run(5) AS fld_arch_run \gset
SELECT t_record(5, 'Q41208', 41208) AS fld_aq_rec \gset
SELECT t_say(:fld_aq_rec, 'editions', '24'), t_say(:fld_aq_rec, 'readers', '46234');
INSERT INTO run_pools (run_id, tier, pool_size) VALUES (:fld_arch_run, 'world', 1000);
INSERT INTO run_bars (run_id, tier, signal, statistic, value) VALUES
  (:fld_arch_run, 'world', 'editions', 'enter', 34), (:fld_arch_run, 'world', 'readers', 'enter', 151266),
  (:fld_arch_run, 'world', 'guided_readers', 'enter', 25428), (:fld_arch_run, 'world', 'editions', 'median', 30),
  (:fld_arch_run, 'world', 'readers', 'median', 98000), (:fld_arch_run, 'world', 'guide_editions', 'median', 2);
SELECT t_say(:fld_aq_rec, 'admission', 'refused', 5, rsn => 'below-the-line') AS fld_refusal \gset
SELECT expect('registers-041 the refusal is its rule''s code, beside the figures and the bars it was measured against',
  (SELECT reason FROM claim_versions WHERE id = :fld_refusal) || ' / '
  || (SELECT string_agg(c.field || ' ' || v.value_num, ', ' ORDER BY c.field) FROM claims c JOIN claim_versions v ON v.claim_id = c.id
       WHERE c.record_id = :fld_aq_rec AND c.field IN ('editions', 'readers')) || ' / '
  || (SELECT string_agg(signal || ' ' || value, ', ' ORDER BY signal) FROM run_bars WHERE run_id = :fld_arch_run AND statistic = 'enter'),
  'below-the-line / editions 24, readers 46234 / editions 34, guided_readers 25428, readers 151266');
SELECT expect_error('registers-042 a run''s refusal is no sentence',
  format('SELECT t_say(%s, %L, %L, 5, rsn => %L)', :fld_aq_rec, 'admission', 'refused', '24 editions, under the bar of 34'), '23514');
SELECT expect_error('registers-043 nor a curator''s: their words are the curation log''s',
  format('SELECT t_say(t_cur(%s), %L, %L, 5, rsn => %L)', 41208, 'admission', 'refused', 'kept out: only a stretch of wall'), '23514');
SELECT t_say(t_cur(41208), 'admission', 'refused', 5, rsn => 'not-worth-a-visit') AS fld_cur_refusal \gset
INSERT INTO curation_log (user_id, act, place_id, kind_id, field, version_id, reason_code, reason_text)
VALUES (1, 'stated', 41208, 5, 'admission', :fld_cur_refusal, 'not-worth-a-visit', 'a stretch of aqueduct seen from the park (fixture)');
SELECT expect('registers-044 a curator''s refusal names its code, and the log keeps their words',
  (SELECT v.reason || ' / ' || l.reason_text FROM claim_versions v JOIN curation_log l ON l.version_id = v.id WHERE v.id = :fld_cur_refusal),
  'not-worth-a-visit / a stretch of aqueduct seen from the park (fixture)');
SELECT expect('registers-045 the medians of a run''s pool the card reads: editions, readers and guide editions',
  (SELECT string_agg(signal || ' ' || value, ', ' ORDER BY signal) FROM run_bars WHERE run_id = :fld_arch_run AND statistic = 'median'),
  'editions 30, guide_editions 2, readers 98000');
SELECT expect_error('registers-046 guide editions are a figure, never a bar',
  format('INSERT INTO run_bars (run_id, tier, signal, statistic, value) VALUES (%s, %L, %L, %L, 1)', :fld_arch_run, 'world', 'guide_editions', 'enter'), '23514');
SELECT expect_error('registers-047 the readers a guided place enters by are a bar, with no median',
  format('INSERT INTO run_bars (run_id, tier, signal, statistic, value) VALUES (%s, %L, %L, %L, 1)', :fld_arch_run, 'world', 'guided_readers', 'median'), '23514');

-- Groeningemuseum's street address, Dijver 12 (#1193): a run states one (a fixture number), a curator corrects it, and
-- the correction stands through the next run
SELECT t_record(2, 'Q41209', 41209) AS fld_groen_rec \gset
SELECT t_arrive(:fld_groen_rec, 'accepted');
SELECT t_say(:fld_groen_rec, 'address', 'Dijver 16', lng => 'nl') AS fld_addr1 \gset
SELECT t_answer(:fld_addr1, 'accepted');
SELECT t_say(t_cur(41209), 'address', 'Dijver 12', lng => 'nl');
SELECT t_run(2) AS fld_am_run \gset
SELECT t_say(:fld_groen_rec, 'address', 'Dijver 14', lng => 'nl');
SELECT expect('registers-048 the curator''s address is shown, in its language, through the next run',
  (SELECT value_text || ' (' || lang || ') from ' || source_id FROM shown_claims WHERE place_id = 41209 AND field = 'address'), 'Dijver 12 (nl) from 11');
SELECT expect_error('registers-049 an address is held trimmed', format('SELECT t_say(t_cur(%s), %L, %L)', 41209, 'address', ' Dijver 12'), '23514');
ROLLBACK;
