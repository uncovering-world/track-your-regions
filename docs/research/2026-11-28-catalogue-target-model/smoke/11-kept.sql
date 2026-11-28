-- smoke/11-kept.sql: Kept from today (model.sql § 12): curators' scopes, the readership and guide copies admission
-- reads, an item's labels.
-- It runs under the provider's mirror, before the canon's first release. Its cases that read the canon's releases are
-- in smoke/24-kept.sql.
-- It holds ADR-0192, ADR-0194.
-- Cases kept-001 to kept-011.
-- It needs nothing from an earlier domain file: smoke.sql's helpers and the base layer (smoke/01-base.sql) are all it reads.

-- ---------------------------------------------------------------- a curator's alias joins the sources' aliases
-- the Hippodrome of Constantinople, today Sultanahmet Square, once At Meydanı (fixture item; websites fixture)
BEGIN;
SELECT t_run(12);
SELECT t_place() AS y9 \gset
SELECT t_record(12, 'Q7360009', :y9) AS hippodrome_rec \gset
SELECT t_say(:hippodrome_rec, 'name', 'Hippodrome of Constantinople');
SELECT t_say(:hippodrome_rec, 'alias', 'Atmeydani', skey => 'a1');
SELECT t_say(:hippodrome_rec, 'alias', 'Hippodrome of Istanbul', skey => 'a2');
SELECT t_say(:hippodrome_rec, 'website', 'https://example.org/hippodrome', skey => 'w1');
COMMIT;
SELECT t_say(t_cur(:y9), 'alias', 'Sultanahmet Square', skey => 'c1');
SELECT t_say(t_cur(:y9), 'website', 'https://example.com/sultanahmet-square', skey => 'cw1');
SELECT expect('kept-001 the card shows all three aliases and both websites; search finds every name', (SELECT string_agg(value_text, ', ' ORDER BY value_text) FROM shown_claims WHERE place_id = :y9 AND field = 'alias') || ' / ' || (SELECT count(*) FROM shown_claims WHERE place_id = :y9 AND field = 'website') || ' / ' || (SELECT cardinality(other_names) FROM places WHERE id = :y9), 'Atmeydani, Hippodrome of Istanbul, Sultanahmet Square / 2 / 4');

-- ---------------------------------------------------------------- a many field combines by its registry flag
-- Wikidata's two aliases of Hagia Sophia stay when a curator adds one ('union')
BEGIN;
SELECT t_place() AS r_hagia \gset
SELECT t_record(12, 'Q' || (7600000 + :r_hagia), :r_hagia) AS r_hagia_wd \gset
SELECT t_say(:r_hagia_wd, 'name', 'Hagia Sophia');
SELECT t_say(:r_hagia_wd, 'location', pt(28.9801, 41.0086));
SELECT t_say(:r_hagia_wd, 'alias', 'Ayasofya', skey => 'a1');
SELECT t_say(:r_hagia_wd, 'alias', 'Church of the Holy Wisdom', skey => 'a2');
COMMIT;
SELECT t_say(t_cur(:r_hagia), 'alias', 'Hagia Sophia Grand Mosque', skey => 'c1');
SELECT expect('kept-002 three aliases shown, and all three found by search', (SELECT string_agg(value_text, ', ' ORDER BY value_text) FROM shown_claims WHERE place_id = :r_hagia AND field = 'alias') || '/' || (SELECT cardinality(other_names) FROM places WHERE id = :r_hagia), 'Ayasofya, Church of the Holy Wisdom, Hagia Sophia Grand Mosque/4');
-- a curator's criteria replace UNESCO's as one set ('replace'; Historic Areas of Istanbul under a fixture id, the
-- correction fixture)
BEGIN;
SELECT t_place() AS r_ist \gset
SELECT t_record(1, '7602', :r_ist) AS r_ist_whc \gset
SELECT t_say(:r_ist_whc, 'name', 'Historic Areas of Istanbul (fixture id)');
SELECT t_say(:r_ist_whc, 'listed', NULL, 1, '1985', NULL, '1985');
SELECT t_say(:r_ist_whc, 'criterion', c, 1, skey => c) FROM unnest(ARRAY['i', 'ii', 'iii', 'iv']) c;
COMMIT;
SELECT t_say(t_cur(:r_ist), 'criterion', c, 1, skey => c) FROM unnest(ARRAY['i', 'ii', 'iii']) c;
SELECT expect('kept-003 the curator''s set replaces UNESCO''s: iv is not shown', (SELECT string_agg(value_code || ':' || source_id, ',' ORDER BY value_code) FROM shown_claims WHERE place_id = :r_ist AND field = 'criterion'), 'i:11,ii:11,iii:11');
SELECT expect('kept-004 the registry flags each many field', (SELECT string_agg(name || ':' || combine, ',' ORDER BY name) FROM fields WHERE name IN ('alias', 'website', 'criterion', 'country')), 'alias:union,country:replace,criterion:replace,website:union');

-- the Hippodrome of Constantinople in Squares & streets (fixture item), an alias from that source and one from Wikidata
BEGIN;
SELECT t_place() AS k_hipp \gset
SELECT t_run(9) AS k_sq_run \gset
SELECT t_record(9, 'Q' || (7100000 + 23), :k_hipp) AS k_hipp9 \gset
SELECT t_record(12, 'Q' || (7100000 + 23)) AS k_hipp12 \gset
SELECT t_say(:k_hipp9, 'name', 'Hippodrome of Constantinople');
SELECT t_say(:k_hipp9, 'alias', 'Sultanahmet Square', skey => 'a1');
SELECT t_say(:k_hipp9, 'admission', 'admitted', 9, rsn => 'admitted-by-readers');
SELECT t_say(:k_hipp9, 'type', 'square', 9);
SELECT t_say(:k_hipp12, 'alias', 'At Meydanı', skey => 'b1');
COMMIT;
SELECT t_arrive(:k_hipp9, 'accepted');
SELECT expect('kept-005 both sources'' other names are searched', (SELECT (search_text ~ 'sultanahmet square' AND search_text ~ 'at meydani')::text FROM places WHERE id = :k_hipp), 'true');
SELECT expect('kept-006 the Hippodrome is a square of Squares & streets today', (SELECT type || '/' || (offered_days @> today_day()) FROM memberships WHERE place_id = :k_hipp AND kind_id = 9), 'square/true');
SELECT expect_error('kept-007 "hippodrome" is no type word of the kind', format('SELECT t_say(%s, %L, %L, 9)', :k_hipp9, 'type', 'hippodrome'), '23514');

-- an item-valued statement reads its item's label and article
BEGIN;
SELECT t_place(8172) AS g_lin \gset
SELECT t_record(12, 'Q8190172', :g_lin) AS g_lin_rec \gset
SELECT t_say(:g_lin_rec, 'name', 'Lincoln Memorial');
SELECT t_say(:g_lin_rec, 'commemorates', 'Q91', skey => 'Q91');
INSERT INTO item_labels (item, lang, label) VALUES ('Q91', 'en', 'Abraham Lincoln') ON CONFLICT DO NOTHING;
INSERT INTO wikipedia_editions (item, wiki, title, size) VALUES ('Q91', 'enwiki', 'Abraham Lincoln', 180000) ON CONFLICT DO NOTHING; -- the size a fixture figure
SELECT expect('kept-008 "Commemorates Abraham Lincoln", with his article', (SELECT 'Commemorates ' || l.label || ' (' || e.title || ')' FROM shown_claims s JOIN item_labels l ON l.item = s.value_item AND l.lang = 'en' LEFT JOIN wikipedia_editions e ON e.item = s.value_item AND e.wiki = 'enwiki' WHERE s.place_id = :g_lin AND s.field = 'commemorates'), 'Commemorates Abraham Lincoln (Abraham Lincoln)');
ROLLBACK;

-- Piazza Farnese's venue count sits beside its membership (ADR-0192, ADR-0194)
BEGIN;
SELECT t_place(8175) AS g_pf \gset
SELECT t_record(9, 'Q8190175', :g_pf) AS g_pf_rec \gset
SELECT t_say(:g_pf_rec, 'name', 'Piazza Farnese'), t_say(:g_pf_rec, 'location', pt(12.4713, 41.8947)), t_say(:g_pf_rec, 'type', 'square', 9);
SELECT t_arrive(:g_pf_rec, 'accepted');
SELECT settle_now();
INSERT INTO place_venues (place_id, kind_id, venues, radius_m, run_id) SELECT :g_pf, 9, 41, 150, max(id) FROM runs WHERE source_id = 9;
SELECT expect('kept-009 the cafés and bars counted around the square sit beside its membership', (SELECT venues || ' within ' || radius_m || ' m' FROM place_venues WHERE place_id = :g_pf AND kind_id = 9), '41 within 150 m');
SELECT expect_error('kept-010 a count is around a point or along a street, never both', format('UPDATE place_venues SET along_m = 100 WHERE place_id = %s', :g_pf), '23514');
SELECT expect_error('kept-011 a count names a place the catalogue holds', format('INSERT INTO place_venues (place_id, kind_id, venues, radius_m) VALUES (%s, 9, 3, 150)', 8100000), '23503');
ROLLBACK;

