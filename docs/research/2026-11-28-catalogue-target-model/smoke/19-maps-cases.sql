-- smoke/19-maps-cases.sql: Structural maps (model.sql § 7a), the subjects and the cases: what a subject is on each
-- map, a place and a whole and its parts, a cast group, a curator's placement, a merge, and the maps' questions and
-- marks. It runs in the transaction smoke/19-maps-load.sql opens, and ends it with its ROLLBACK.
-- It runs under the canon's releases.
-- It holds ADR-0198, ADR-0206.
-- Cases maps-053 to maps-176.
-- It needs from earlier files:
--   smoke/19-maps-load.sql: the helpers beside, card, counted, m_cov, nm, open_asks, pairs, saw, t_node, up_of; the
--     variables :hv, :mesopotamia, :mu2, :mu3, :mu4, :ussr
-- and smoke.sql's helpers and the base layer (smoke/01-base.sql).

-- ---------------------------------------------------------------- the subjects, as their sources state them
-- places of worship (source 4), archaeological sites (5), towers (7), bridges (8): each arrival waits for a curator.
-- Wikidata's statements are source 12's; every classification is classified_as with its property as the role
CREATE TEMP TABLE pw (qid text, name text, lon float, lat float, src int, kind int);
INSERT INTO pw VALUES
  ('Q683632', 'Great Mosque of Djenné', -4.555555555, 13.905277777, 4, 4), ('Q4176', 'Cologne Cathedral', 6.958333333, 50.941388888, 4, 4),
  ('Q390150', 'Salisbury Cathedral', -1.7975, 51.064722, 4, 4), ('Q209705', 'Roskilde Cathedral', 12.080308333, 55.642669444, 4, 4),
  ('Q695065', 'St. Mary''s Church, Lübeck', 10.685, 53.8677, 4, 4), ('Q12506', 'Hagia Sophia', 28.98, 41.008333333, 4, 4),
  ('Q1144576', 'Little Hagia Sophia', 28.971944, 41.002778, 4, 4), ('Q1568666', 'Hagia Sophia, Trabzon', 39.696111111, 41.003333333, 4, 4),
  ('Q1263246', 'King''s College Chapel', 0.116388888, 52.204722222, 4, 4),
  ('Q643098', 'Shah Mosque', 51.677777777, 32.654805555, 4, 4), ('Q838359', 'Imam Ali Mosque', 44.314166666, 31.996111111, 4, 4),
  ('Q1977280', 'Igreja de São Domingos', -9.138447, 38.714722, 4, 4),
  ('Q1754247', 'Pisa Cathedral', 10.395502, 43.723293, 4, 4), ('Q1278477', 'Pisa Baptistery', 10.3942, 43.72327, 4, 4),
  ('Q39054', 'Leaning Tower of Pisa', 10.396624, 43.72301, 7, 7),
  ('Q167566', 'Palace of Culture and Science', 21.006388888, 52.231666666, 7, 7),
  ('Q2022067', 'Kotelnicheskaya Embankment Building', 37.64288, 55.7471, 7, 7),
  ('Q83125', 'Tower Bridge', -0.075277777, 51.505555555, 8, 8),
  ('Q71551737', 'Western Deffufa', 30.4099, 19.60083, 5, 5);
CREATE TEMP TABLE subj (qid text PRIMARY KEY, place_id int, work_id int, rec int);
INSERT INTO subj (qid, place_id) SELECT qid, t_place() FROM pw;
UPDATE subj s SET rec = t_record(pw.src, s.qid, s.place_id) FROM pw WHERE pw.qid = s.qid;
-- Cologne Cathedral is the smoke's own: its item finds the record of it there, so its subject is that place
UPDATE subj s SET place_id = r.place_id FROM records r WHERE r.id = s.rec AND r.place_id <> s.place_id;
SELECT count(t_say(s.rec, 'name', pw.name)) + count(t_say(s.rec, 'location', pt(pw.lon, pw.lat)))
       + count(t_say(s.rec, 'admission', 'admitted', pw.kind, rsn => 'admitted-by-readers')) FROM subj s JOIN pw USING (qid);
-- P149, architectural style; P135 movement; P2596 archaeological culture (Wikidata, read 2026-11-19)
SELECT count(t_cls(t_record(12, v.qid), v.prop, v.item)) FROM (VALUES
  ('Q683632', 'P149', 'Q489021'), ('Q4176', 'P149', 'Q176483'), ('Q390150', 'P149', 'Q176483'), ('Q209705', 'P149', 'Q695863'),
  ('Q695065', 'P149', 'Q695863'), ('Q12506', 'P149', 'Q47591'), ('Q12506', 'P149', 'Q163687'), ('Q1144576', 'P149', 'Q47591'),
  ('Q1144576', 'P149', 'Q527449'), ('Q1568666', 'P149', 'Q47591'), ('Q1263246', 'P149', 'Q46825'),
  ('Q643098', 'P149', 'Q5957125'), ('Q838359', 'P149', 'Q5957125'), ('Q1977280', 'P149', 'Q37853'), ('Q1977280', 'P135', 'Q37853'),
  ('Q1754247', 'P149', 'Q46261'), ('Q1278477', 'P149', 'Q46261'), ('Q39054', 'P149', 'Q46261'),
  ('Q167566', 'P149', 'Q180902'), ('Q2022067', 'P149', 'Q1134824'), ('Q83125', 'P149', 'Q186363'),
  ('Q12506', 'P2596', 'Q47591'), ('Q12506', 'P2596', 'Q527449'), ('Q1144576', 'P2596', 'Q12544'), ('Q1568666', 'P2596', 'Q12544')) v(qid, prop, item);
-- World Heritage Sites (source 1, references and inscription dates; the Palace of Westminster stands alone for its
-- site, fixture), each with its Wikidata item
CREATE TEMP TABLE whs (qid text, ref text, name text, lon float, lat float, listed text, place_id int, rec int);
INSERT INTO whs (qid, ref, name, lon, lat, listed) VALUES
  ('Q71279', '847', 'Castle of the Teutonic Order in Malbork', 19.027777777, 54.039722222, '1997-12'),
  ('Q750245', '395', 'Piazza del Duomo, Pisa', 10.394778, 43.723428, '1987-12'),
  ('Q62408', '426', 'Palace of Westminster', -0.124166666, 51.499444444, '1987-12'),
  ('Q639217', '720', 'Messel Pit Fossil Site', 8.756667, 49.9175, '1995-12'),
  ('Q118841', '75', 'Grand Canyon National Park', -112.095277777, 36.0975, '1979-10'),
  ('Q188754', '661', 'Himeji-jo', 134.693906, 34.839447, '1993-12');
UPDATE whs SET place_id = t_place();
UPDATE whs SET rec = t_record(1, ref, place_id);
INSERT INTO identifiers (scheme, value, place_id) SELECT 'wikidata', qid, place_id FROM whs;
SELECT count(t_say(rec, 'name', name)) + count(t_say(rec, 'location', pt(lon, lat))) + count(t_say(rec, 'listed', NULL, 1, listed)) FROM whs;
SELECT count(t_cls(t_record(12, v.qid), v.prop, v.item)) FROM (VALUES
  ('Q71279', 'P149', 'Q176483'), ('Q71279', 'P149', 'Q186363'), ('Q750245', 'P149', 'Q46261'),
  ('Q62408', 'P149', 'Q15609295'), ('Q62408', 'P149', 'Q186363'), ('Q62408', 'P149', 'Q750752')) v(qid, prop, item);
SELECT place_id AS malbork FROM whs WHERE qid = 'Q71279' \gset
SELECT place_id AS piazza FROM whs WHERE qid = 'Q750245' \gset
SELECT place_id AS westminster FROM whs WHERE qid = 'Q62408' \gset
SELECT place_id AS messel FROM whs WHERE qid = 'Q639217' \gset
SELECT place_id AS canyon FROM whs WHERE qid = 'Q118841' \gset
SELECT place_id AS himeji FROM whs WHERE qid = 'Q188754' \gset
-- Himeji Castle's keep was built in the Edo period's first years (1601-1609): a curator's P2348 (fixture statement), a
-- historical period no map holds and no map asks of a World Heritage castle
SELECT t_cls(t_cur(:himeji), 'P2348', 'Q184963') AS himeji_edo \gset
-- the Piazza's buildings are its parts by a curator's word (P527 on Wikidata; the site is one component)
SELECT count(t_say(t_cur(s.place_id), 'part_of', :piazza::text, skey => 'piazza', rl => 'member')) FROM subj s WHERE s.qid IN ('Q1754247', 'Q1278477', 'Q39054');
-- archaeological sites and museums: Uruk, Nekhen, the National Museum of Iraq; the Louvre, the Egyptian Museum and the
-- British Museum
SELECT t_place() AS uruk \gset
SELECT t_place() AS nekhen \gset
SELECT t_place() AS nmi \gset
SELECT t_place() AS m_louvre \gset
SELECT t_place() AS egm \gset
SELECT t_place() AS m_bm \gset
SELECT t_record(5, 'Q168518', :uruk) AS uruk_rec \gset
SELECT t_record(5, 'Q278988', :nekhen) AS nekhen_rec \gset
SELECT t_record(5, 'Q521251', :nmi) AS nmi_rec \gset
SELECT t_record(2, 'Q19675', :m_louvre) AS louvre_rec \gset
SELECT t_record(2, 'Q201219', :egm) AS egm_rec \gset
SELECT t_record(2, 'Q6373', :m_bm) AS bm_rec \gset
SELECT t_say(:uruk_rec, 'name', 'Uruk'), t_say(:uruk_rec, 'location', pt(45.6374, 31.3259)), t_say(:uruk_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
SELECT t_say(:nekhen_rec, 'name', 'Nekhen'), t_say(:nekhen_rec, 'location', pt(32.779444444, 25.097222222)), t_say(:nekhen_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
SELECT t_say(:nmi_rec, 'name', 'National Museum of Iraq'), t_say(:nmi_rec, 'location', pt(44.385833333, 33.328611111)), t_say(:nmi_rec, 'admission', 'admitted', 5, rsn => 'admitted-by-readers');
SELECT t_say(:louvre_rec, 'name', 'Louvre Museum'), t_say(:louvre_rec, 'location', pt(2.335833333, 48.861111111)), t_say(:louvre_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:egm_rec, 'name', 'Egyptian Museum'), t_say(:egm_rec, 'location', pt(31.233333333, 30.047777777)), t_say(:egm_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
SELECT t_say(:bm_rec, 'name', 'British Museum'), t_say(:bm_rec, 'location', pt(-0.126944444, 51.519444444)), t_say(:bm_rec, 'admission', 'admitted', 2, rsn => 'admitted-by-readers');
-- Uruk's P2596: Sumer and the Uruk period; its P571, -3199, is a place's standing, never a period by the date rule
SELECT t_cls(t_record(12, 'Q168518'), 'P2596', 'Q35355'), t_cls(t_record(12, 'Q168518'), 'P2596', 'Q731494');
SELECT t_say(t_record(12, 'Q168518'), 'stood', NULL, NULL, '-3199');
-- the Burgess Shale (Q852085): its temporal range starts and ends in the Miaolingian, two statements (P523, P524); it
-- is a part of the Canadian Rocky Mountain Parks, here admitted to World Heritage by a curator's word (fixture)
SELECT t_place() AS burgess \gset
SELECT t_say(t_record(12, 'Q852085', :burgess), 'name', 'Burgess Shale');
SELECT t_say(t_record(12, 'Q852085'), 'location', pt(-116.467, 51.4333));
SELECT t_say(t_cur(:burgess), 'admission', 'admitted', 1, rsn => 'curator-word');
SELECT t_cls(t_record(12, 'Q852085'), 'P523', 'Q5025304'), t_cls(t_record(12, 'Q852085'), 'P524', 'Q5025304');
-- the works. The Mona Lisa (Q12418): P135 the Italian Renaissance (Q1404472), begun 1503, at the Louvre
SELECT t_work() AS lisa \gset
SELECT t_record(12, 'Q12418', NULL, :lisa) AS lisa_rec \gset
SELECT t_say(:lisa_rec, 'name', 'Mona Lisa'), t_cls(:lisa_rec, 'P135', 'Q1404472'),
       t_say(:lisa_rec, 'stood', NULL, NULL, '1503'), t_say(:lisa_rec, 'held_at', :m_louvre::text, skey => 'louvre');
-- the Narmer Palette (Q368138): P2348 the Early Dynastic Period, the First Dynasty and the Predynastic Period; P2596
-- ancient Egypt's culture; -3100; found at the Temple of Hierakonpolis (Q1036241), an item no catalogue place holds;
-- at the Egyptian Museum in Cairo (P195)
SELECT t_work() AS narmer \gset
SELECT t_record(12, 'Q368138', NULL, :narmer) AS narmer_rec \gset
SELECT t_say(:narmer_rec, 'name', 'Narmer Palette'), t_say(:narmer_rec, 'stood', NULL, NULL, '-3100'),
       t_say(:narmer_rec, 'found_at_item', 'Q1036241'), t_cls(:narmer_rec, 'P2596', 'Q634708'),
       t_say(:narmer_rec, 'held_at', :egm::text, skey => 'egm');
SELECT count(t_cls(:narmer_rec, 'P2348', x)) FROM unnest(ARRAY['Q187979', 'Q203859', 'Q714601']) x;
-- the Warka Vase (Q656070): no period and no culture; -3100, found at Uruk (P189), at the National Museum of Iraq
SELECT t_work() AS warka \gset
SELECT t_record(12, 'Q656070', NULL, :warka) AS warka_rec \gset
SELECT t_say(:warka_rec, 'name', 'Warka Vase'), t_say(:warka_rec, 'stood', NULL, NULL, '-3100'),
       t_say(:warka_rec, 'found_at', :uruk::text), t_say(:warka_rec, 'held_at', :nmi::text, skey => 'nmi');
-- the Great Wave off Kanagawa (Q252485): P2348 the Edo period (Q184963), a historical period no map holds; an
-- impression at the British Museum (fixture statement)
SELECT t_work() AS m_wave \gset
SELECT t_record(12, 'Q252485', NULL, :m_wave) AS m_wave_rec \gset
SELECT t_say(:m_wave_rec, 'name', 'The Great Wave off Kanagawa'), t_cls(:m_wave_rec, 'P2348', 'Q184963'),
       t_say(:m_wave_rec, 'held_at', :m_bm::text, skey => 'bm');
-- fixture works: a find from Nekhen dated -3200 with no period; a work of the Italian Renaissance made in 1497. And the
-- Coronation of Napoleon (Q1231009), finished in 1807 and at the Louvre, which carries no P135 (#913)
SELECT t_work() AS nfind \gset
SELECT t_say(t_cur_work(:nfind), 'name', 'A find from Nekhen (fixture)'), t_say(t_cur_work(:nfind), 'stood', NULL, NULL, '-3200'),
       t_say(t_cur_work(:nfind), 'found_at', :nekhen::text);
SELECT t_work() AS w1497 \gset
SELECT t_say(t_cur_work(:w1497), 'name', 'A work of the Italian Renaissance, 1497 (fixture)'),
       t_cls(t_cur_work(:w1497), 'P135', 'Q1404472'), t_say(t_cur_work(:w1497), 'stood', NULL, NULL, '1497'),
       t_say(t_cur_work(:w1497), 'held_at', :m_louvre::text, skey => 'louvre');
SELECT t_work() AS coronation \gset
SELECT t_record(12, 'Q1231009', NULL, :coronation) AS coronation_rec \gset
SELECT t_say(:coronation_rec, 'name', 'The Coronation of Napoleon'), t_say(:coronation_rec, 'stood', NULL, NULL, '1807'),
       t_say(:coronation_rec, 'held_at', :m_louvre::text, skey => 'louvre');
-- the Burghers of Calais (ADR-0206 d6): three casts of one sculpture, P135 Impressionism (Q40415) on Calais's item;
-- the London and Philadelphia casts and the group are fixture places a curator holds
SELECT t_place() AS burghers \gset
SELECT t_say(t_cur(:burghers), 'name', 'The Burghers of Calais (the casts, fixture)');
CREATE TEMP TABLE casts (name text, lon float, lat float, place_id int);
INSERT INTO casts (name, lon, lat) VALUES ('The Burghers of Calais, Calais', 1.853527777, 50.952277777),
  ('The Burghers of Calais, Victoria Tower Gardens (fixture)', -0.1253, 51.4965), ('The Burghers of Calais, Rodin Museum (fixture)', -75.1736, 39.9617);
UPDATE casts SET place_id = t_place();
INSERT INTO identifiers (scheme, value, place_id) SELECT 'wikidata', 'Q29273401', place_id FROM casts WHERE name = 'The Burghers of Calais, Calais';
SELECT count(t_say(t_cur(place_id), 'name', name)) + count(t_say(t_cur(place_id), 'location', pt(lon, lat)))
       + count(t_say(t_cur(place_id), 'admission', 'admitted', 3, rsn => 'curator-word'))
       + count(t_say(t_cur(place_id), 'part_of', :burghers::text, skey => 'burghers', rl => 'copy')) FROM casts;
SELECT t_cls(t_record(12, 'Q29273401'), 'P135', 'Q40415');
SELECT count(t_cls(t_cur(place_id), 'P135', 'Q40415')) FROM casts WHERE name <> 'The Burghers of Calais, Calais';
SELECT place_id AS cast_london FROM casts WHERE name LIKE '%Victoria Tower%' \gset
-- a class object: the humpback whale, held by a curator in a fixture kind, its own item Q132905
SELECT t_place() AS whale \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q132905', :whale);
SELECT t_say(t_cur(:whale), 'name', 'Humpback whale'), t_say(t_cur(:whale), 'is_class'),
       t_say(t_cur(:whale), 'admission', 'admitted', 11, rsn => 'curator-word');
-- a class object that is no animal: the khachkar, Armenia's carved cross-stone, under Monuments & memorials, its item a
-- fixture id, in Armenian architecture by a curator's P149; Noratus cemetery, on Lake Sevan's west shore (approximate
-- point), is one of the class by a curator's word: its khachkars are the type (§ 2.8.9)
SELECT t_place() AS khachkar \gset
SELECT t_place() AS noratus \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q8190210', :khachkar);
SELECT t_say(t_cur(:khachkar), 'name', 'Khachkar'), t_say(t_cur(:khachkar), 'is_class'),
       t_say(t_cur(:khachkar), 'admission', 'admitted', 6, rsn => 'curator-word'), t_cls(t_cur(:khachkar), 'P149', 'Q2860299');
SELECT t_say(t_cur(:noratus), 'name', 'Noratus cemetery'), t_say(t_cur(:noratus), 'location', pt(45.1797, 40.3753)),
       t_say(t_cur(:noratus), 'admission', 'admitted', 6, rsn => 'curator-word'),
       t_say(t_cur(:noratus), 'part_of', :khachkar::text, skey => 'khachkar', rl => 'member');
-- the Praetorium of Cologne, seen only inside the Archäologische Zone (on its underground route), in ancient Roman
-- architecture by a curator's P149 (fixture ids)
SELECT t_place() AS prae \gset
SELECT t_place() AS zone \gset
SELECT t_say(t_cur(:prae), 'name', 'Praetorium of Cologne'), t_say(t_cur(:prae), 'location', pt(6.9585, 50.9383)),
       t_say(t_cur(:prae), 'admission', 'admitted', 5, rsn => 'curator-word'), t_cls(t_cur(:prae), 'P149', 'Q223750');
SELECT t_record(5, 'Q8190237', :zone) AS zone_rec \gset
SELECT t_say(:zone_rec, 'name', 'Archäologische Zone Köln'), t_say(:zone_rec, 'location', pt(6.9580, 50.9385));
SELECT t_say(t_cur(:prae), 'within', :zone::text, skey => 'zone', rl => 'only_inside');
-- Mather Point, a viewpoint on the Grand Canyon's South Rim, within the park by a curator's word (fixture place)
SELECT t_place() AS mather \gset
SELECT t_say(t_cur(:mather), 'name', 'Mather Point (fixture)'), t_say(t_cur(:mather), 'location', pt(-112.1077, 36.0617)),
       t_say(t_cur(:mather), 'within', :canyon::text, skey => 'canyon');
SELECT settle_now(), t_open_due() >= 0;
SELECT count(t_arrive(rec, 'accepted')) FROM subj;
SELECT settle_now(), t_open_due() >= 0;
SELECT t_arrive(:uruk_rec, 'accepted'), t_arrive(:nekhen_rec, 'accepted'), t_arrive(:nmi_rec, 'accepted'), t_arrive(:louvre_rec, 'accepted'),
       t_arrive(:egm_rec, 'accepted'), t_arrive(:bm_rec, 'accepted'), t_arrive(:zone_rec, 'accepted');
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS djenne FROM subj WHERE qid = 'Q683632' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS m_cologne FROM subj WHERE qid = 'Q4176' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS salisbury FROM subj WHERE qid = 'Q390150' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS roskilde FROM subj WHERE qid = 'Q209705' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS lubeck FROM subj WHERE qid = 'Q695065' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS hagia FROM subj WHERE qid = 'Q12506' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS little FROM subj WHERE qid = 'Q1144576' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS kings FROM subj WHERE qid = 'Q1263246' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS shah FROM subj WHERE qid = 'Q643098' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS imam FROM subj WHERE qid = 'Q838359' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS domingos FROM subj WHERE qid = 'Q1977280' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS m_tower FROM subj WHERE qid = 'Q39054' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS pkin FROM subj WHERE qid = 'Q167566' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS kotel FROM subj WHERE qid = 'Q2022067' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS towerbridge FROM subj WHERE qid = 'Q83125' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS deffufa FROM subj WHERE qid = 'Q71551737' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT rec AS m_cologne_pow FROM subj WHERE qid = 'Q4176' \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-053 the places are offered and placed on the fixture canon, Uruk in the Mesopotamia grouping and Kotelnicheskaya in the Soviet Union''s; the works offered where they are held',
  (SELECT count(*) FROM subj s WHERE m_offered(s.place_id)) || '/' || (SELECT count(*) FROM whs WHERE m_offered(place_id)) || '/'
  || (SELECT count(*) FROM place_view_regions WHERE region_id = :mesopotamia AND place_id = :uruk AND listing = 'offered') || '/'
  || (SELECT count(*) FROM place_view_regions WHERE region_id = :ussr AND place_id IN (:kotel, :pkin) AND listing = 'offered') || '/'
  || m_offered(NULL, :lisa)::text || ':' || m_offered(NULL, :m_wave)::text || ':' || m_offered(NULL, :nfind)::text || '/' || (SELECT count(*) FROM casts WHERE m_offered(place_id)) || '/'
  || m_offered(:whale)::text || ':' || m_offered(:khachkar)::text || ':' || m_offered(:burgess)::text || ':' || m_offered(:prae)::text || '/'
  || (SELECT string_agg(inner_id || ':' || basis, ',' ORDER BY inner_id) FROM lies_within WHERE outer_id IN (:zone, :canyon)),
  '19/6/1/1/true:true:false/3/true:true:true:true/' || :prae || ':only_inside,' || :mather || ':stated');
-- ---------------------------------------------------------------- 1: the Great Mosque of Djenné
SELECT expect('maps-054 Djenné sits at Sudano-Sahelian architecture, a branch of Islamic architecture, by its P149', card(:djenne),
  'Islamic architecture > Sudano-Sahelian architecture:value');
SELECT expect('maps-055 the style''s labels read as Mali through the curator''s lookup; Sahel and West Africa stay unresolved, never guessed',
  (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM node_countries(nd('architecture', 'Q489021')) x JOIN countries c ON c.id = x.country_id), 'ML');

-- ---------------------------------------------------------------- 2: the Mona Lisa and a work with no movement
SELECT expect('maps-056 the Mona Lisa: Wikidata says the Italian Renaissance; begun in 1503, it is in the High Renaissance',
  pairs(NULL, :lisa) || ' | ' || card(NULL, :lisa), 'High Renaissance:date,Italian Renaissance:value | Renaissance > Italian Renaissance > High Renaissance:date');
SELECT expect('maps-057 beside it on its scale: the Early Renaissance before, Mannerism after, which grew from it (a link of the map''s own kind)',
  beside(nd('movements', 'High Renaissance')) || '/' || (SELECT nm(l.target_id) FROM map_edges l WHERE l.node_id = nd('movements', 'Mannerism') AND l.kind = 'descends_from'),
  'Early Renaissance:earlier,Mannerism:later/High Renaissance');
SELECT expect('maps-058 a year two phases share is in both (fixture work of 1497)', pairs(NULL, :w1497), 'Early Renaissance:date,High Renaissance:date,Italian Renaissance:value');
SELECT t_cls(t_cur_work(:lisa), 'P135', 'Q1474884') AS lisa_cur \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-059 a curator states the High Renaissance as any source would: it places the Mona Lisa below the scale, so the date places nothing',
  (SELECT status FROM claim_versions WHERE id = :lisa_cur) || ' / ' || pairs(NULL, :lisa) || ' | ' || card(NULL, :lisa),
  'accepted / High Renaissance:value,Italian Renaissance:value | Renaissance > Italian Renaissance > High Renaissance:value by a curator');
SELECT t_cls(t_cur_work(:lisa), 'P135', 'Q1404472', true);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-060 the curator''s no-value for the Italian Renaissance hides Wikidata''s', pairs(NULL, :lisa), 'High Renaissance:value');
SELECT t_cls(t_cur_work(:w1497), 'P135', 'Q1472236');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-061 a more specific value: the work of 1497 at the Early Renaissance, and the date places nothing', pairs(NULL, :w1497), 'Early Renaissance:value,Italian Renaissance:value');
SELECT t_rank(t_cur_work(:w1497), 'classified_as', 'deprecated', skey => t_clskey(t_cur_work(:w1497), 'P135', 'Q1404472'));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-062 a deprecated value places nothing', pairs(NULL, :w1497), 'Early Renaissance:value');
SELECT expect('maps-063 the Coronation of Napoleon, with no movement, is not placed by its year and France; it is listed for a curator, carrying nothing the map reads',
  card(NULL, :coronation) || '/' || (SELECT coalesce(carries, 'nothing') FROM map_uncovered(mp('movements')) WHERE work_id = :coronation), 'none/nothing');

-- ---------------------------------------------------------------- 3: the Narmer Palette, on Egypt's scale beside Sumer's
SELECT expect('maps-064 the Narmer Palette by its three P2348 values: the First Dynasty, in the Early Dynastic Period, and the Predynastic Period',
  card(NULL, :narmer), 'Egyptian chronology > Early Dynastic Period of Egypt > First Dynasty of Egypt:value | Egyptian chronology > Prehistoric Egypt > Predynastic Period of Egypt:value');
SELECT expect('maps-065 its values place it below its scale, so its date places nothing', (SELECT count(*) FROM node_subjects WHERE work_id = :narmer AND basis = 'date')::text, '0');
SELECT expect('maps-066 beside the Early Dynastic Period: Mesopotamia''s Jemdet Nasr and Early Dynastic periods; the Uruk period only touches it',
  beside(nd('archaeology', 'Early Dynastic Period of Egypt')), 'Prehistoric Egypt:earlier,Old Kingdom of Egypt:later,Early Dynastic period:same time,Jemdet Nasr period:same time');
SELECT expect('maps-067 -3100 on the map: Egypt''s Predynastic Period beside Sumer''s Uruk period',
  (SELECT string_agg(nm(s.scale_id) || ':' || nm(s.node_id), ',' ORDER BY nm(s.scale_id) COLLATE "C") FROM scale_at(mp('archaeology'), '-3100') s),
  'Egyptian chronology:Predynastic Period of Egypt,Mesopotamian chronology:Uruk period');
SELECT expect('maps-068 the Warka Vase, with no period, is placed by its date and its find spot, the map''s found_at feed: Uruk lies in Mesopotamia, -3100 in the Uruk period',
  card(NULL, :warka), 'Mesopotamian chronology > Uruk period:date');
SELECT expect('maps-069 a find on the canon''s Egypt descends the scales its year falls in (fixture find, -3200)',
  card(NULL, :nfind), 'Egyptian chronology > Prehistoric Egypt > Predynastic Period of Egypt:date');
-- The date rule is keyed by the work (node_pairs' made, by work_id): a place has no year of making, so Uruk's P571 is
-- never read by it.
SELECT expect('maps-070 a place is never dated: Uruk sits where its cultures put it, its -3199 places nothing',
  pairs(:uruk) || ' | ' || card(:uruk), 'Mesopotamian chronology:value,Uruk period:value | Mesopotamian chronology > Uruk period:value');
SELECT expect('maps-071 the Edo period is asked once, of the map that reads P2348 for works, for the Great Wave: Himeji Castle''s, a World Heritage castle''s, asks no map',
  (SELECT string_agg(m.slug || ':' || a.feed || ':' || a.subjects, ',') FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') a JOIN maps m ON m.id = a.map_id WHERE a.item = 'Q184963') || ' / '
  || (SELECT string_agg(m.slug, ',' ORDER BY m.slug) FROM maps m WHERE EXISTS (SELECT 1 FROM feed_read_kinds(m.id, 'P2348', :himeji, NULL))),
  'archaeology:P2348:1 / geology');

-- ---------------------------------------------------------------- 4: fossil sites and geological time
SELECT expect('maps-072 the Burgess Shale''s range is two statements, P523 and P524, each the Miaolingian, which it shows under the Cambrian, the Paleozoic and the Phanerozoic',
  (SELECT string_agg(role, ',' ORDER BY role) FROM shown_claims WHERE place_id = :burgess AND field = 'classified_as') || ' / ' || card(:burgess),
  'P523,P524 / Geologic time scale (ICS) > Phanerozoic > Paleozoic > Cambrian > Miaolingian:value');
SELECT expect('maps-073 505 million years ago on the scale: the Wuliuan',
  (SELECT string_agg(nm(s.node_id), ',') FROM scale_at(mp('geology'), 'Y-505000000') s), 'Wuliuan');
SELECT expect('maps-074 the Messel Pit carries nothing a geological map reads: it sits nowhere and is on the curator''s list, kind by kind',
  card(:messel) || '/' || (SELECT array_to_string(kinds, ',') || ':' || coalesce(carries, 'nothing') FROM map_uncovered(mp('geology')) WHERE place_id = :messel) || '/'
  || (SELECT string_agg(kind_id || ':' || subjects || ':' || placed, ',' ORDER BY kind_id) FROM m_cov('geology') WHERE kind_id = 1),
  'none/1:nothing/1:7:1');
SELECT t_cls(t_cur(:messel), 'P2348', 'Q76274') AS messel_cur \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-075 the curator gives it the Eocene by hand, with no finer stage: off the list, at the Eocene, by a curator',
  (SELECT status FROM claim_versions WHERE id = :messel_cur) || ' / ' || card(:messel) || ' / '
  || (SELECT count(*) FROM map_uncovered(mp('geology')) WHERE place_id = :messel) || '/' || (SELECT placed FROM m_cov('geology') WHERE kind_id = 1),
  'accepted / Geologic time scale (ICS) > Phanerozoic > Cenozoic > Paleogene > Eocene:value by a curator / 0/2');
SELECT count(t_cls(t_cur(:canyon), 'P2348', x)) FROM unnest(ARRAY['Q79064', 'Q65955', 'Q133738', 'Q76402', 'Q104162']) x;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-076 the Grand Canyon shows the periods its rocks name: the Vishnu Schist''s Proterozoic below, then the Cambrian, Devonian, Carboniferous and Permian; the Ordovician and Silurian it lacks are not filled in',
  pairs(:canyon) || ' / ' || (SELECT count(*) FROM node_subjects ns WHERE ns.place_id = :canyon AND ns.node_id IN (nd('geology', 'Ordovician'), nd('geology', 'Silurian'))),
  'Cambrian:value,Carboniferous:value,Devonian:value,Permian:value,Proterozoic:value / 0');

-- ---------------------------------------------------------------- 5: Brick Gothic under Gothic; Gothic art and a building type
SELECT expect('maps-077 Brick Gothic is under Gothic architecture, in northern Germany, Denmark and Poland (its Baltic region label unresolved)',
  node_path(nd('architecture', 'Q695863'), '{en}') || ' / ' || (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM node_countries(nd('architecture', 'Q695863')) x JOIN countries c ON c.id = x.country_id),
  'medieval architecture > Gothic architecture > Brick Gothic / DE,DK,PL');
SELECT expect('maps-078 Roskilde Cathedral sits at Brick Gothic by the node''s own item, with no mapping row', card(:roskilde) || ' / '
  || (SELECT count(*) FROM map_values WHERE map_id = mp('architecture') AND item = 'Q695863'),
  'medieval architecture > Gothic architecture > Brick Gothic:value / 0');
SELECT expect('maps-079 Gothic art, one item and two maps: the architecture map answers it with Gothic architecture, the movements map holds it as a node; King''s College Chapel, whose only P149 it is, sits at Gothic architecture',
  (SELECT nm(node_id) FROM map_values WHERE map_id = mp('architecture') AND feed = 'P149' AND item = 'Q46825') || '/' || nm(nd('movements', 'Q46825')) || ' / ' || card(:kings),
  'Gothic architecture/Gothic art / medieval architecture > Gothic architecture:value');
SELECT expect('maps-080 Hagia Sophia''s basilica is a building type, refused: one style; Little Hagia Sophia has two',
  card(:hagia) || ' / ' || (SELECT refused FROM map_values WHERE map_id = mp('architecture') AND item = 'Q163687') || ' / ' || card(:little),
  'Byzantine architecture:value / type / Byzantine architecture:value | Islamic architecture > Ottoman architecture:value');

-- ---------------------------------------------------------------- 6: places with several styles
SELECT expect('maps-081 Malbork Castle sits at Gothic architecture and at Gothic Revival, by its two P149 values', card(:malbork),
  'historicist architecture > neo-medieval architecture > Gothic Revival:value | medieval architecture > Gothic architecture:value');
SELECT expect('maps-082 the Palace of Westminster shows its most specific Gothic, Perpendicular, and its Gothic Revival; English Gothic, above Perpendicular, is not repeated',
  card(:westminster), 'historicist architecture > neo-medieval architecture > Gothic Revival:value | medieval architecture > Gothic architecture > English Gothic architecture > Perpendicular Gothic:value');

-- ---------------------------------------------------------------- 7: what a traveller who saw three Gothic cathedrals saw of a node
INSERT INTO visits (user_id, place_id) VALUES (:mu2, :m_cologne), (:mu2, :salisbury), (:mu2, :roskilde);
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, work_id) VALUES (:mu2, :lisa);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-083 Gothic architecture: the traveller saw 3 of the places under it, said with no N ("you saw 3"); its list holds its 7 offered places (Gothic, Brick Gothic, Perpendicular)',
  saw(:mu2, nd('architecture', 'Q176483')) || ' / ' || counted(nd('architecture', 'Q176483')),
  'saw 3 / Castle of the Teutonic Order in Malbork, Cologne Cathedral, King''s College Chapel, Palace of Westminster, Roskilde Cathedral, Salisbury Cathedral, St. Mary''s Church, Lübeck');
SELECT expect('maps-084 Brick Gothic: saw 1', saw(:mu2, nd('architecture', 'Q695863')), 'saw 1');
SELECT expect('maps-085 a container counts every node below it: medieval architecture, which holds Gothic''s places and Pisa''s three buildings, saw 3',
  saw(:mu2, nd('architecture', 'Q1349760')), 'saw 3');
SELECT expect('maps-086 another traveller has seen none', saw(:mu3, nd('architecture', 'Q176483')), 'saw 0');
SELECT expect('maps-087 the Mona Lisa, seen, and the work of 1497 at the Louvre count under the Renaissance; under Egypt''s scale the Narmer Palette counts, unseen, and the Nekhen find, at no venue, does not; under Mesopotamia''s the Warka Vase and Uruk',
  saw(:mu2, nd('movements', 'Renaissance')) || ': ' || counted(nd('movements', 'Renaissance')) || ' / ' || saw(:mu2, nd('archaeology', 'Egyptian chronology')) || ': ' || counted(nd('archaeology', 'Egyptian chronology'))
  || ' / ' || saw(:mu2, nd('archaeology', 'Mesopotamian chronology')) || ': ' || counted(nd('archaeology', 'Mesopotamian chronology')),
  'saw 1: A work of the Italian Renaissance, 1497 (fixture), Mona Lisa / saw 0: Narmer Palette / saw 0: Uruk, Warka Vase');

-- ---------------------------------------------------------------- 8: a curator places a place by the field, under the curators' source
SELECT t_cls(t_cur(:malbork), 'P149', 'Q695863') AS malbork_brick \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-088 a curator states Brick Gothic for Malbork Castle: its card shows Brick Gothic, by a curator, and Gothic Revival',
  (SELECT status FROM claim_versions WHERE id = :malbork_brick) || ' / ' || card(:malbork),
  'accepted / historicist architecture > neo-medieval architecture > Gothic Revival:value | medieval architecture > Gothic architecture > Brick Gothic:value by a curator');
SELECT expect('maps-089 Brick Gothic now lists Malbork too, and the traveller still saw 1 there; Gothic counts Malbork once: its 7 places, 3 seen',
  saw(:mu2, nd('architecture', 'Q695863')) || ': ' || counted(nd('architecture', 'Q695863')) || ' / ' || saw(:mu2, nd('architecture', 'Q176483')) || ': ' || counted(nd('architecture', 'Q176483')),
  'saw 1: Castle of the Teutonic Order in Malbork, Roskilde Cathedral, St. Mary''s Church, Lübeck / saw 3: Castle of the Teutonic Order in Malbork, Cologne Cathedral, King''s College Chapel, Palace of Westminster, Roskilde Cathedral, Salisbury Cathedral, St. Mary''s Church, Lübeck');
SELECT t_cls(t_cur_work(:w1497), 'P149', 'Q176483') AS w1497_style \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-090 a P149 on a work is held and feeds nothing: the architecture map reads it for places only, and asks nothing',
  (SELECT status FROM claim_versions WHERE id = :w1497_style) || '/' || pairs(NULL, :w1497) || '/' || (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE item = 'Q176483'),
  'accepted/Early Renaissance:value/0');

-- ---------------------------------------------------------------- 9: a whole and its parts: Pisa, then the Vall de Boí
INSERT INTO visits (user_id, place_id) VALUES (:mu3, :m_tower);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-091 the Piazza''s three buildings are its leaves', (SELECT string_agg(p.name, ', ' ORDER BY p.name COLLATE "C") FROM whole_leaves wl JOIN places p ON p.id = wl.leaf_id WHERE wl.whole_id = :piazza),
  'Leaning Tower of Pisa, Pisa Baptistery, Pisa Cathedral');
SELECT expect('maps-092 Romanesque, for the traveller who climbed the Leaning Tower: saw 1, the Piazza counted by its buildings and never beside them',
  saw(:mu3, nd('architecture', 'Q46261')) || ' / ' || counted(nd('architecture', 'Q46261')), 'saw 1 / Leaning Tower of Pisa, Pisa Baptistery, Pisa Cathedral');
SELECT t_place() AS boi \gset
SELECT t_record(1, '988', :boi) AS boi_whc \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q1091515', :boi);
SELECT t_say(:boi_whc, 'name', 'Catalan Romanesque Churches of the Vall de Boí'), t_say(:boi_whc, 'location', pt(0.80361111, 42.50472222)),
       t_say(:boi_whc, 'listed', NULL, 1, '2000-11');
CREATE TEMP TABLE boi (qid text, ref text, name text, lon float, lat float, place_id int, rec int);
INSERT INTO boi (qid, ref, name, lon, lat) VALUES ('Q2117586', '988-004', 'Sant Climent de Taüll', 0.848333333, 42.517222222),
  ('Q1278218', '988-003', 'Santa Maria de Taüll', 0.848329, 42.520421);
UPDATE boi SET place_id = t_place();
UPDATE boi SET rec = t_record(4, qid, place_id);
SELECT count(t_say(rec, 'name', name)) + count(t_say(rec, 'location', pt(lon, lat)))
       + count(t_say(rec, 'admission', 'admitted', 4, rsn => 'admitted-by-readers')) FROM boi;
-- the World Heritage components' records place the churches in their whole (source 10, ADR-0198)
SELECT count(t_say(t_record(10, ref || '#1', place_id), 'part_of', :boi::text, skey => '988', rl => 'component')) FROM boi;
SELECT count(t_cls(t_record(12, q), 'P149', 'Q46261')) FROM unnest(ARRAY['Q1091515', 'Q2117586', 'Q1278218']) q;
SELECT settle_now(), t_open_due() >= 0;
SELECT count(t_arrive(rec, 'accepted')) FROM boi;
SELECT settle_now(), t_open_due() >= 0;
SELECT place_id AS climent FROM boi WHERE qid = 'Q2117586' \gset
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO visits (user_id, place_id) VALUES (:mu3, :climent);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-093 with the Vall de Boí and a visit to Sant Climent de Taüll: saw 2, each church once, the site through them',
  saw(:mu3, nd('architecture', 'Q46261')) || ' / ' || counted(nd('architecture', 'Q46261')),
  'saw 2 / Leaning Tower of Pisa, Pisa Baptistery, Pisa Cathedral, Sant Climent de Taüll, Santa Maria de Taüll');
SELECT count(t_rank(t_record(12, q), 'classified_as', 'deprecated', skey => t_clskey(t_record(12, q), 'P149', 'Q46261'))) FROM unnest(ARRAY['Q2117586', 'Q1278218']) q;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-094 with the churches'' styles deprecated: saw 2, the site counted as one and seen through Sant Climent',
  saw(:mu3, nd('architecture', 'Q46261')) || ' / ' || counted(nd('architecture', 'Q46261')),
  'saw 2 / Catalan Romanesque Churches of the Vall de Boí, Leaning Tower of Pisa, Pisa Baptistery, Pisa Cathedral');
SELECT expect('maps-095 the one "seen" rule, as the architecture map reads it (map_seen(), over seen_subjects()): the site, both its seen parts and the Piazza''s through the Tower',
  (SELECT string_agg(p.name, ', ' ORDER BY p.name COLLATE "C") FROM map_seen(:mu3, ARRAY[mp('architecture')]) s JOIN places p ON p.id = s.place_id),
  'Catalan Romanesque Churches of the Vall de Boí, Leaning Tower of Pisa, Piazza del Duomo, Pisa, Sant Climent de Taüll');

-- ---------------------------------------------------------------- 10: a cast group is one work (ADR-0206 d6)
INSERT INTO visits (user_id, place_id) VALUES (:mu2, :cast_london);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-096 three casts of the Burghers of Calais at Impressionism count as one sculpture, seen through the London cast',
  saw(:mu2, nd('movements', 'Impressionism')) || ' / ' || counted(nd('movements', 'Impressionism')),
  'saw 1 / The Burghers of Calais (the casts, fixture)');

-- ---------------------------------------------------------------- 11: a node's own item is mapped once
SELECT expect_error('maps-097 the mapping refuses a node''s own item: Brick Gothic is Q695863', format('INSERT INTO map_values (map_id, feed, item, refused) VALUES (%s, %L, %L, %L)', mp('architecture'), 'P149', 'Q695863', 'too_local'), '23514');
SELECT expect_error('maps-098 and a node takes no item the map answers already: Q72553961, which it answers with High Gothic', format('UPDATE map_nodes SET item = %L WHERE id = %s', 'Q72553961', nd('architecture', 'x:kerma_architecture')), '23514');

-- ---------------------------------------------------------------- 12: a node with no item, named by a person
SELECT t_cls(t_cur(:deffufa), 'P149', nd('architecture', 'x:kerma_architecture')::text) AS deffufa_cur \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-099 a curator places the Western Deffufa at Kerma architecture, which has no item, by naming the node',
  (SELECT status FROM claim_versions WHERE id = :deffufa_cur) || ' / ' || card(:deffufa), 'accepted / Nubian architecture > Kerma architecture:value by a curator');
SELECT expect_error('maps-100 a node with an item is named by its item, never by the node', format('SELECT t_cls(t_cur(%s), %L, %L)', :deffufa, 'P149', nd('architecture', 'Q695863')::text), '23514');
SELECT expect_error('maps-101 a source names items only', format('SELECT t_cls(t_record(12, %L, %s), %L, %L)', 'Q71551737', :deffufa, 'P149', nd('architecture', 'x:kerma_architecture')::text), '23514');

-- ---------------------------------------------------------------- 13: also_in counts, a bound limits (the prototype's STATUS)
SELECT expect('maps-102 architecture of Iran counts the Safavid mosques through Safavid architecture''s also_in, wherever they stand: Isfahan and Najaf',
  counted(nd('architecture', 'Q1501585')), 'Imam Ali Mosque, Shah Mosque');
SELECT expect('maps-103 and Islamic architecture, their container, counts them beside Djenné and Little Hagia Sophia',
  counted(nd('architecture', 'Q212940')), 'Great Mosque of Djenné, Imam Ali Mosque, Little Hagia Sophia, Shah Mosque');
SELECT expect('maps-104 Soviet architecture, bounded by the Soviet Union, counts Kotelnicheskaya and not the Palace of Culture in Warsaw; Stalinist architecture counts both',
  counted(nd('architecture', 'Q10674187')) || ' / ' || counted(nd('architecture', 'Q1134824')),
  'Kotelnicheskaya Embankment Building / Kotelnicheskaya Embankment Building, Palace of Culture and Science');
SELECT expect('maps-105 a label resolved to a view''s region reads its countries through the region''s canon: Soviet architecture in Russia (this fixture''s Soviet Union), Mesopotamia''s chronology in Iraq',
  (SELECT string_agg(c.key, ',') FROM node_countries(nd('architecture', 'Q10674187')) x JOIN countries c ON c.id = x.country_id) || '/'
  || (SELECT string_agg(c.key, ',') FROM node_countries(nd('archaeology', 'Mesopotamian chronology')) x JOIN countries c ON c.id = x.country_id), 'RU/IQ');
SELECT expect('maps-106 the Palace''s socialist realism is a further item onto Stalinist architecture; its card shows the tree''s path',
  card(:pkin), 'Soviet architecture > Stalinist architecture:value');

-- ---------------------------------------------------------------- 14: a revival is shown, never summed
SELECT expect('maps-107 Gothic Revival counts Malbork, Westminster and Tower Bridge; Tower Bridge, a revival only, is not counted under Gothic architecture',
  counted(nd('architecture', 'Q186363')) || ' / ' || (SELECT count(*) FROM node_lists(ARRAY[nd('architecture', 'Q176483')]) WHERE place_id = :towerbridge),
  'Castle of the Teutonic Order in Malbork, Palace of Westminster, Tower Bridge / 0');

-- ---------------------------------------------------------------- 15: one item under two properties (resisting point 2)
SELECT expect('maps-108 the Igreja de São Domingos carries Baroque as P149 and as P135: two statements, each shown, each feeding its map',
  (SELECT string_agg(role, ',' ORDER BY role) FROM shown_claims WHERE place_id = :domingos AND field = 'classified_as') || ' / ' || card(:domingos),
  'P135,P149 / Baroque:value | baroque architecture:value');
SELECT t_cls(t_cur(:domingos), 'P135', 'Q37853');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-109 a curator''s P135 Baroque takes its own property''s place and leaves Wikidata''s P149 shown',
  (SELECT string_agg(role || CASE WHEN curator THEN ':curator' ELSE '' END, ',' ORDER BY role) FROM shown_claims WHERE place_id = :domingos AND field = 'classified_as'),
  'P135:curator,P149');

SELECT expect('maps-110 each classification is its own statement, keyed as Wikidata keys it: Hagia Sophia''s Byzantine architecture as a style and as a culture is two',
  (SELECT count(*) || ':' || count(DISTINCT c.statement_key) || ':' || bool_and(c.statement_key ~ '^Q12506\$[0-9A-F]{32}$') FROM claims c
    WHERE c.record_id = t_record(12, 'Q12506') AND c.field = 'classified_as' AND c.statement_key IN (t_clskey(c.record_id, 'P149', 'Q47591'), t_clskey(c.record_id, 'P2596', 'Q47591'))),
  '2:2:true');

-- ---------------------------------------------------------------- 16: the fifth map, animal species, from rows alone
SELECT expect('maps-111 the humpback whale, a class object, sits at its own item under Mysticeti, under Cetacea, with no mapping row; named by its items'' labels in either language',
  card(:whale) || ' / ' || (SELECT path FROM subject_nodes(:whale, NULL, '{ru}', 1)) || ' / ' || (SELECT count(*) FROM map_values WHERE map_id = mp('species')),
  'Cetacea > Mysticeti > humpback whale:item / китообразные > усатые киты > Горбатый кит / 0');
SELECT expect('maps-112 before a sighting', saw(:mu2, nd('species', 'Q160')), 'saw 0');
INSERT INTO visits (user_id, place_id) VALUES (:mu2, :whale);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-113 a sighting of the class object counts: saw 1, and the map asks nothing', saw(:mu2, nd('species', 'Q160')) || ' / ' || (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE map_id = mp('species')),
  'saw 1 / 0');
SELECT expect('maps-114 drawn in Russian from the items'' labels',
  (SELECT string_agg(name, ',' ORDER BY key COLLATE "C") FROM map_draw(mp('species'), '{ru}')), 'Горбатый кит,зубатые киты,китообразные,усатые киты');

-- ---------------------------------------------------------------- 17: a feed reads the subjects it names
SELECT expect('maps-115 the species map reads the wildlife kind''s class objects: the khachkar, a class object of Monuments & memorials, asks it nothing; the archaeology map asks nothing of the Grand Canyon''s periods, nor the geology map of Himeji''s',
  (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE map_id = mp('species')) || '/' || EXISTS (SELECT 1 FROM feed_read_kinds(mp('species'), 'own_item', :khachkar, NULL))::text || ':' || EXISTS (SELECT 1 FROM feed_read_kinds(mp('species'), 'own_item', :whale, NULL))::text || '/'
  || (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') a WHERE a.map_id = mp('archaeology') AND a.item IN ('Q79064', 'Q65955', 'Q133738', 'Q76402', 'Q104162', 'Q76274')) || '/'
  || (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE map_id = mp('geology')),
  '0/false:true/0/0');
SELECT expect('maps-116 the khachkar, a class object, sits at Armenian architecture by a curator''s P149; Noratus, one of the class, carries none',
  card(:khachkar) || ' / ' || card(:noratus), (SELECT node_path(nd('architecture', 'Q2860299'), '{en}')) || ':value by a curator / none');
SELECT t_work() AS edo_print \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT t_say(t_cur_work(:edo_print), 'name', 'An Edo print at no venue (fixture)'), t_cls(t_cur_work(:edo_print), 'P2348', 'Q184963');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-117 a work at no venue is offered nowhere and asks nothing: the Edo period is still asked for one subject',
  (SELECT subjects FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE map_id = mp('archaeology') AND item = 'Q184963')::text, '1');
SELECT expect_error('maps-118 a curator names a node only under a property its map reads: Kerma architecture is no P135 value', format('SELECT t_cls(t_cur(%s), %L, %L)', :deffufa, 'P135', nd('architecture', 'x:kerma_architecture')::text), '23514');
SELECT expect_error('maps-119 nor of a subject it does not read: the architecture map reads no work', format('SELECT t_cls(t_cur_work(%s), %L, %L)', :w1497, 'P149', nd('architecture', 'x:kerma_architecture')::text), '23514');

-- ---------------------------------------------------------------- 18: "seen" is the model's one rule
INSERT INTO visits (user_id, place_id) VALUES (:mu4, :noratus);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-120 a traveller at Noratus has seen khachkars: Armenian architecture counts the class, seen (''s class_sightings)',
  saw(:mu4, nd('architecture', 'Q2860299')) || ' / ' || counted(nd('architecture', 'Q2860299')), 'saw 1 / Khachkar');
INSERT INTO visits (user_id, place_id) VALUES (:mu4, :zone);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-121 a traveller who walked the Archäologische Zone has seen the Praetorium, which is seen only inside it (''s only_inside arm)',
  saw(:mu4, nd('architecture', 'Q223750')) || ' / ' || counted(nd('architecture', 'Q223750')), 'saw 1 / Praetorium of Cologne');
SELECT expect('maps-122 before standing at Mather Point, the Grand Canyon is unseen on the geological map', saw(:mu4, nd('geology', 'Geologic time scale (ICS)')), 'saw 0');
INSERT INTO visits (user_id, place_id) VALUES (:mu4, :mather);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-123 a traveller at Mather Point has been to the Grand Canyon: it is seen on the scale and at its periods (''s container arm), the Burgess Shale and the Messel Pit not',
  saw(:mu4, nd('geology', 'Geologic time scale (ICS)')) || ': ' || counted(nd('geology', 'Geologic time scale (ICS)')) || ' / ' || saw(:mu4, nd('geology', 'Proterozoic')), 'saw 1: Burgess Shale, Grand Canyon National Park, Messel Pit Fossil Site / saw 1');
SELECT expect('maps-124 the one rule''s answer, read whole: what a map with no sighting scope counts as seen (map_seen(), every node reader''s one read) is, stated here from the visits themselves, the places the traveller visited, the class objects ticked or met through a member, and the works ticked',
  (SELECT string_agg(coalesce(p.name, w.name), ', ' ORDER BY coalesce(p.name, w.name) COLLATE "C") FROM map_seen(:mu4, ARRAY[mp('geology')]) s LEFT JOIN places p ON p.id = s.place_id LEFT JOIN works w ON w.id = s.work_id)
  || ' / ' || (SELECT string_agg(x.n, ', ' ORDER BY x.n COLLATE "C") FROM (
       SELECT p.name FROM visited_places vp JOIN places p ON p.id = vp.place_id WHERE vp.user_id = :mu4
       UNION
       SELECT c.name FROM live_visits lv JOIN shown_claims s ON s.place_id = lv.place_id AND s.work_id IS NULL AND s.field = 'part_of' AND s.role = 'member'
         JOIN places c ON c.id = s.value_place_id AND c.is_class WHERE lv.user_id = :mu4
       UNION
       SELECT w.name FROM live_visits lv JOIN works w ON w.id IN (lv.work_id, lv.seen_work_id) WHERE lv.user_id = :mu4) x (n)),
  'Archäologische Zone Köln, Grand Canyon National Park, Khachkar, Mather Point (fixture), Noratus cemetery, Praetorium of Cologne / Archäologische Zone Köln, Grand Canyon National Park, Khachkar, Mather Point (fixture), Noratus cemetery, Praetorium of Cologne');

-- ---------------------------------------------------------------- 19: a node's statement is a new version, never an edit
SELECT t_node('architecture', 'Predynastic architecture of Egypt (a curator''s draft, fixture)', NULL, NULL, NULL) AS draft1 \gset
SELECT t_node('architecture', 'Early Egyptian architecture (a curator''s second draft, fixture)', NULL, NULL, NULL) AS draft2 \gset
SELECT t_cls(t_cur(:nekhen), 'P149', :draft1::text, k => 'nekhen-style') AS nekhen_v1 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-125 a curator places Nekhen at a node of their own', card(:nekhen), 'Predynastic architecture of Egypt (a curator''s draft, fixture):value by a curator');
SELECT expect_error('maps-126 and never edits the version to another node', format('UPDATE claim_versions SET value_node_id = %s WHERE id = %s', :draft2, :nekhen_v1), '23514');
SELECT t_cls(t_cur(:nekhen), 'P149', :draft2::text, k => 'nekhen-style') AS nekhen_v2 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-127 the same statement naming another node is a new version, which the gate writes and the shown claim reads',
  (SELECT count(*) FROM claim_versions WHERE claim_id = (SELECT claim_id FROM claim_versions WHERE id = :nekhen_v1)) || '/' || (:nekhen_v2 IS NOT NULL)::text || '/' || card(:nekhen),
  '2/true/Early Egyptian architecture (a curator''s second draft, fixture):value by a curator');
SELECT t_cls(t_cur(:nekhen), 'P149', :draft2::text, k => 'nekhen-style');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-128 and the same node again writes nothing', (SELECT count(*) FROM claim_versions WHERE claim_id = (SELECT claim_id FROM claim_versions WHERE id = :nekhen_v1))::text, '2');

-- ---------------------------------------------------------------- 20: a merge is resolved once, the model's way, and no subject is lost
-- the Eastern Deffufa, Kerma's funerary chapel (fixture point), placed by a curator at a duplicate of Kerma
-- architecture; the duplicate is merged into a second duplicate, and that one into Kerma architecture
SELECT t_place() AS edeff \gset
SELECT t_say(t_cur(:edeff), 'name', 'Eastern Deffufa (fixture point)'), t_say(t_cur(:edeff), 'location', pt(30.4129, 19.6035)),
       t_say(t_cur(:edeff), 'admission', 'admitted', 5, rsn => 'curator-word');
SELECT t_node('architecture', 'Kerma architecture (a duplicate, fixture)', NULL, NULL, NULL) AS kdup1 \gset
SELECT t_node('architecture', 'Kerma architecture (a second duplicate, fixture)', NULL, NULL, NULL) AS kdup2 \gset
SELECT t_cls(t_cur(:edeff), 'P149', :kdup1::text);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-129 the Eastern Deffufa at the first duplicate', card(:edeff), 'Kerma architecture (a duplicate, fixture):value by a curator');
UPDATE map_nodes SET merged_into_id = :kdup2 WHERE id = :kdup1;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-130 merged into the second, which has no item: the statement stays and is read as naming the survivor (eligible_versions, one step)',
  card(:edeff), 'Kerma architecture (a second duplicate, fixture):value by a curator');
UPDATE map_nodes SET merged_into_id = nd('architecture', 'x:kerma_architecture') WHERE id = :kdup2;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-131 merged on into Kerma architecture: the first merge is repointed to the last survivor, so one step still reaches it, and the Deffufa is not lost',
  nm((SELECT merged_into_id FROM map_nodes WHERE id = :kdup1)) || ' / ' || card(:edeff) || ' / ' || counted(nd('architecture', 'x:kerma_architecture')),
  'Kerma architecture / Nubian architecture > Kerma architecture:value by a curator / Eastern Deffufa (fixture point), Western Deffufa');
SELECT t_node('architecture', 'Kerma architecture (a bare duplicate, fixture)', NULL, NULL, NULL) AS kdup0 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect_error('maps-132 nothing is merged into a merged node: a bare duplicate into the first, merged on', format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s', :kdup1, :kdup0), '23514');
DELETE FROM map_nodes WHERE id = :kdup0;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect_error('maps-133 a node is merged bare: Nubian architecture holds its tree edges and its children', format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s', nd('architecture', 'x:kerma_architecture'), up_of(nd('architecture', 'x:kerma_architecture'))), '23514');
SELECT t_node('architecture', 'Kerma architecture (a third duplicate, fixture)', NULL, NULL, NULL) AS kdup3 \gset
INSERT INTO map_values (map_id, feed, item, node_id, decided_by) VALUES (mp('architecture'), 'P149', 'Q8190297', :kdup3, 1);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect_error('maps-134 nor while the map''s answers name it: a third duplicate holds the answer to a fixture item, and no edge', format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s', nd('architecture', 'x:kerma_architecture'), :kdup3), '23514');
SELECT expect_error('maps-135 an edge joins standing nodes', format('INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (%s, %s, %L, %s)', mp('architecture'), nd('architecture', 'x:kerma_architecture'), 'influenced_by', :kdup1), '23514');
SELECT expect_error('maps-136 an answer names a standing node', format('INSERT INTO map_values (map_id, feed, item, node_id) VALUES (%s, %L, %L, %s)', mp('architecture'), 'P149', 'Q8190298', :kdup2), '23514');
SELECT expect_error('maps-137 a node named by id takes no item: the Deffufas name Kerma architecture, so its statements are restated first', format('UPDATE map_nodes SET item = %L WHERE id = %s', 'Q8190299', nd('architecture', 'x:kerma_architecture')), '23514');
-- St. Mary's, Lübeck, placed by a curator at a duplicate of Brick Gothic, which has an item
SELECT t_node('architecture', 'Brick Gothic (a duplicate, fixture)', NULL, NULL, NULL) AS bdup \gset
SELECT t_cls(t_cur(:lubeck), 'P149', :bdup::text, k => 'lubeck-style');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-138 St. Mary''s, Lübeck, at the duplicate beside Wikidata''s Brick Gothic', card(:lubeck),
  'Brick Gothic (a duplicate, fixture):value by a curator | medieval architecture > Gothic architecture > Brick Gothic:value');
SELECT expect_error('maps-139 a merge into a node with an item waits for the statement naming the duplicate to be restated by the item', format('UPDATE map_nodes SET merged_into_id = %s WHERE id = %s', nd('architecture', 'Q695863'), :bdup), '23514');
SELECT t_cls(t_cur(:lubeck), 'P149', 'Q695863', k => 'lubeck-style');
SELECT settle_now(), t_open_due() >= 0;
UPDATE map_nodes SET merged_into_id = nd('architecture', 'Q695863') WHERE id = :bdup;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-140 restated, then merged: St. Mary''s at Brick Gothic by a curator and by Wikidata, one pair',
  card(:lubeck) || ' / ' || pairs(:lubeck), 'medieval architecture > Gothic architecture > Brick Gothic:value by a curator / Brick Gothic:value');

-- ---------------------------------------------------------------- 21: every edit a pair reads marks what it moves
-- each edit is undone in the next statement, so each pair is read both ways
SELECT expect('maps-141 the pairs these cases move, as they stand', pairs(NULL, :lisa) || ' | ' || pairs(NULL, :nfind) || ' | ' || pairs(NULL, :warka),
  'High Renaissance:value | Predynastic Period of Egypt:date | Uruk period:date');
DELETE FROM map_feeds WHERE map_id = mp('movements') AND feed = 'P135';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-142 a feed deleted: the movements map reads no P135, the Mona Lisa sits nowhere on it', pairs(NULL, :lisa), 'none');
INSERT INTO map_feeds (map_id, feed, subjects) VALUES (mp('movements'), 'P135', '{work,place}');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-143 and written again', pairs(NULL, :lisa), 'High Renaissance:value');
DELETE FROM map_node_terms WHERE node_id = nd('archaeology', 'Egyptian chronology') AND vocab = 'region';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-144 Egypt''s scale without its region label: the Nekhen find, placed by where it was found, is on no scale', pairs(NULL, :nfind), 'none');
INSERT INTO map_node_terms (map_id, node_id, vocab, term) VALUES (mp('archaeology'), nd('archaeology', 'Egyptian chronology'), 'region', 'Egypt');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-145 and with it again', pairs(NULL, :nfind), 'Predynastic Period of Egypt:date');
UPDATE map_terms SET region_key_id = NULL, decided_by = NULL, decided_at = NULL WHERE map_id = mp('archaeology') AND vocab = 'region' AND term = 'Egypt';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-146 the label''s region taken back: the same', pairs(NULL, :nfind), 'none');
UPDATE map_terms SET region_key_id = t_canon_key('mirror:EGY'), decided_by = 1, decided_at = now() WHERE map_id = mp('archaeology') AND vocab = 'region' AND term = 'Egypt';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-147 and resolved again', pairs(NULL, :nfind), 'Predynastic Period of Egypt:date');
DELETE FROM map_edges WHERE node_id = nd('archaeology', 'Uruk period') AND kind = 'broader';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-148 the Uruk period taken out of its scale: the Warka Vase, placed on the scale by its year, is nowhere', pairs(NULL, :warka), 'none');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('archaeology'), nd('archaeology', 'Uruk period'), 'broader', nd('archaeology', 'Mesopotamian chronology'));
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-149 and put back', pairs(NULL, :warka), 'Uruk period:date');
DELETE FROM region_members WHERE region_id = :mesopotamia AND canon_external_id = 'mirror:IRQ.x-south';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-150 Mesopotamia redrawn without southern Iraq: Uruk is outside it, so the vase found there is on no Mesopotamian scale',
  (SELECT count(*) FROM place_view_regions WHERE region_id = :mesopotamia AND place_id = :uruk) || '/' || pairs(NULL, :warka), '0/none');
INSERT INTO region_members (region_id, canon_external_id) VALUES (:mesopotamia, 'mirror:IRQ.x-south');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-151 and drawn again', (SELECT count(*) FROM place_view_regions WHERE region_id = :mesopotamia AND place_id = :uruk) || '/' || pairs(NULL, :warka), '1/Uruk period:date');

-- ---------------------------------------------------------------- 22: a map's questions are the queue's
SELECT open_asks('architecture', 'map_reason') AS m_reasons0, open_asks('architecture', 'map_flag') AS m_flags0 \gset
SELECT v.id AS offv, v.item AS offitem FROM map_values v WHERE v.map_id = mp('architecture') AND v.refused = 'off_field' ORDER BY v.item COLLATE "C" LIMIT 1 \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT v.id AS offv2 FROM map_values v WHERE v.map_id = mp('architecture') AND v.refused = 'off_field' ORDER BY v.item COLLATE "C" OFFSET 1 LIMIT 1 \gset
SELECT settle_now(), t_open_due() >= 0;
UPDATE questions SET answer = 'kept', answered_by = 1, answered_at = now(), closed_at = now() WHERE map_value_id = :offv AND closed_at IS NULL;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-152 a curator confirms a provisional refusal: the answer stands, its question is closed, one fewer is left',
  (SELECT refused FROM map_values WHERE id = :offv) || '/' || (SELECT answer FROM questions WHERE map_value_id = :offv) || '/' || open_asks('architecture', 'map_reason'), 'off_field/kept/' || (:m_reasons0 - 1));
UPDATE map_values SET refused = NULL, node_id = nd('architecture', 'Q176483'), decided_by = 1, decided_at = now() WHERE id = :offv2;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-153 another is answered with a node instead: its question is moot, closed with no answer', (SELECT coalesce(answer, 'none') || ':' || (closed_at IS NOT NULL) FROM questions WHERE map_value_id = :offv2) || '/' || open_asks('architecture', 'map_reason'), 'none:true/' || (:m_reasons0 - 2));
UPDATE map_values SET refused = 'off_field', node_id = NULL WHERE id = :offv2;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-154 undone, it is asked again', open_asks('architecture', 'map_reason')::text, (:m_reasons0 - 1)::text);
UPDATE questions SET answer = 'resolved', answered_by = 1, answered_at = now(), closed_at = now()
 WHERE id = (SELECT q.id FROM questions q JOIN map_node_terms t ON t.id = q.map_node_term_id WHERE t.map_id = mp('architecture') AND q.closed_at IS NULL ORDER BY q.id LIMIT 1);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-155 an editor''s flag resolved: one fewer open', open_asks('architecture', 'map_flag')::text, (:m_flags0 - 1)::text);
SELECT expect_error('maps-156 a feed with answers is deleted only once they are', format('DELETE FROM map_feeds WHERE map_id = %s AND feed = %L', mp('architecture'), 'P149'), '23001');
-- ---------------------------------------------------------------- the mechanism
SELECT expect('maps-157 each map asks of the items its feeds bring for the subjects they read and it has not answered, keyed by property: archaeology of the Edo period on a print and of cultures on buildings, and of no geological period; the queue holds them with the map''s questions',
  (SELECT string_agg(m.slug || ':' || a.feed || ':' || a.item || CASE WHEN a.subjects > 1 THEN '*' || a.subjects ELSE '' END, ',' ORDER BY m.slug, a.feed, a.item COLLATE "C")
     FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') a JOIN maps m ON m.id = a.map_id) || ' / '
  || ((SELECT count(*) FROM queue WHERE map_id IS NOT NULL) = (SELECT count(*) FROM map_asks()) + (SELECT count(*) FROM questions WHERE ask IN ('map_reason', 'map_flag') AND closed_at IS NULL))::text,
  'archaeology:P2348:Q184963,archaeology:P2596:Q12544*2,archaeology:P2596:Q47591,archaeology:P2596:Q527449 / true');
SELECT t_cls(t_cur_work(:m_wave), 'P2348', 'Q184963', true);
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-158 a curator''s no-value for the Great Wave''s Edo period ends the ask: no subject the map reads carries it', (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE item = 'Q184963')::text, '0');
INSERT INTO map_values (map_id, feed, item, refused, decided_by) VALUES (mp('archaeology'), 'P2596', 'Q12544', 'off_field', 1);
SELECT expect('maps-159 an answer marks only the subjects carrying its property and item, and no map',
  (SELECT string_agg(p.name, ', ' ORDER BY p.name COLLATE "C") FROM dirty_places d JOIN places p ON p.id = d.place_id WHERE d.txid = pg_current_xact_id()) || ' / '
  || (SELECT count(*) FROM dirty_maps WHERE txid = pg_current_xact_id()), 'Hagia Sophia, Trabzon, Little Hagia Sophia / 0');
UPDATE map_nodes SET valid_from = '-3100' WHERE id = nd('archaeology', 'Jemdet Nasr period');
SELECT expect('maps-160 a node''s dates mark its whole map', (SELECT string_agg(m.slug, ',') FROM dirty_maps d JOIN maps m ON m.id = d.map_id WHERE d.txid = pg_current_xact_id()), 'archaeology');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-161 the refused culture is asked no more', (SELECT count(*) FROM (SELECT map_id, about AS feed, value AS item, subjects FROM map_asks() WHERE ask = 'map_value') mva WHERE item = 'Q12544')::text, '0');
SELECT expect('maps-162 the Jemdet Nasr period moved to begin in -3100: the Warka Vase is in it and in the Uruk period', card(NULL, :warka),
  'Mesopotamian chronology > Jemdet Nasr period:date | Mesopotamian chronology > Uruk period:date');
UPDATE map_nodes SET valid_from = '-3099' WHERE id = nd('archaeology', 'Jemdet Nasr period');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-163 and back', card(NULL, :warka), 'Mesopotamian chronology > Uruk period:date');
SELECT t_cls(:m_cologne_pow, 'P149', 'Q695863') AS cologne_gated \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-164 a gated source''s style waits for a curator, and places nothing meanwhile',
  (SELECT status FROM claim_versions WHERE id = :cologne_gated) || '/' || (SELECT ask FROM queue WHERE version_id = :cologne_gated) || '/' || card(:m_cologne),
  'proposed/proposal/medieval architecture > Gothic architecture:value');
SELECT format('INSERT INTO node_subjects (node_id, place_id, basis) VALUES (%s, %s, %L)', nd('architecture', 'Q695863'), :m_cologne, 'value') AS node_insert_sql \gset
SET ROLE tyr_app;
SELECT expect_error('maps-165 node_subjects is derived: the application''s role is not granted it', :'node_insert_sql', '42501');
RESET ROLE;
SELECT count(*) AS pairs_before FROM node_subjects \gset
SELECT settle_now(), t_open_due() >= 0;
SELECT why AS brick_why FROM map_tree WHERE node_id = nd('architecture', 'Q695863') \gset
SELECT settle_now(), t_open_due() >= 0;
DELETE FROM map_edges WHERE node_id = nd('architecture', 'Q695863') AND kind = 'variant_of';
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-166 a reparent moves no pair: a pair names its node only', (SELECT count(*) FROM node_subjects)::text, :'pairs_before');
SELECT expect('maps-167 Gothic architecture without Brick Gothic: Cologne, Salisbury, King''s College Chapel, Malbork and Westminster, 2 of them seen',
  saw(:mu2, nd('architecture', 'Q176483')) || ': ' || counted(nd('architecture', 'Q176483')),
  'saw 2: Castle of the Teutonic Order in Malbork, Cologne Cathedral, King''s College Chapel, Palace of Westminster, Salisbury Cathedral');
INSERT INTO map_edges (map_id, node_id, kind, target_id, why) VALUES (mp('architecture'), nd('architecture', 'Q695863'), 'variant_of', nd('architecture', 'Q176483'), :'brick_why');
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-168 and back under it: its 7 places again, 3 of them seen', saw(:mu2, nd('architecture', 'Q176483')) || ': ' || counted(nd('architecture', 'Q176483')),
  'saw 3: Castle of the Teutonic Order in Malbork, Cologne Cathedral, King''s College Chapel, Palace of Westminster, Roskilde Cathedral, Salisbury Cathedral, St. Mary''s Church, Lübeck');
SELECT expect('maps-169 the architecture map''s coverage, kind by kind, of the ten place kinds it reads, as this block adds to it: 4 of 8 World Heritage Sites and Cologne Cathedral, one already, 0 of 3 museums and of the 3 casts, 14 of the 15 places of worship besides Cologne''s (the Boí churches, their styles deprecated), 4 of 7 archaeological places, the khachkar and not Noratus, every tower and bridge; no species is read',
  (SELECT string_agg(kind_id || ':' || placed || '/' || subjects, ',' ORDER BY kind_id) FROM m_cov('architecture') WHERE placed <> 0 OR subjects <> 0),
  '1:5/8,2:0/3,3:0/3,4:14/15,5:4/7,6:1/2,7:3/3,8:1/1');
SELECT expect('maps-170 the movements map''s coverage counts works by their venue''s kind: under Art Museums the three museums and the five works they hold, two of them placed (the Mona Lisa and the work of 1497); under Archaeology its seven places and the Warka Vase, held at the National Museum of Iraq',
  (SELECT string_agg(kind_id || ':' || placed || '/' || subjects, ',' ORDER BY kind_id) FROM m_cov('movements') WHERE kind_id IN (2, 5)), '2:2/8,5:0/8');
SELECT expect('maps-171 the archaeology map''s uncovered subjects that carry something it reads, with its answer: the cultures of Istanbul''s and Trabzon''s churches; the Great Wave''s Edo period is withdrawn, and the Grand Canyon''s and the Messel Pit''s geological periods are no question of it',
  (SELECT string_agg(coalesce(p.name, w.name) || ' ' || u.carries, '; ' ORDER BY coalesce(p.name, w.name) COLLATE "C")
     FROM map_uncovered(mp('archaeology')) u LEFT JOIN places p ON p.id = u.place_id LEFT JOIN works w ON w.id = u.work_id WHERE u.carries IS NOT NULL),
  'Hagia Sophia P2596:Q47591:unanswered,P2596:Q527449:unanswered; Hagia Sophia, Trabzon P2596:Q12544:off_field; Little Hagia Sophia P2596:Q12544:off_field');

SELECT expect_error('maps-172 a walk is bounded: a chain 40 deep is refused', format($q$DO $d$
DECLARE p int := %s;
DECLARE c int;
BEGIN
  FOR i IN 1..40 LOOP
    INSERT INTO map_nodes (map_id, key) VALUES (%s, 'x:chain_' || i) RETURNING id INTO c;
    INSERT INTO map_edges (map_id, node_id, kind, target_id, why) VALUES (%s, c, 'broader', p, 'a fixture');
    p := c;
  END LOOP;
END $d$$q$, nd('movements', 'Impressionism'), mp('movements'), mp('movements')), '23514');
SELECT expect('maps-173 nothing of the chain stays', (SELECT count(*) FROM map_nodes WHERE key LIKE 'x:chain_%')::text, '0');

-- ---------------------------------------------------------------- a region label through its region's change
-- The Soviet Union merged into the Eastern Bloc (fixture: Russia's and Poland's ground). The architecture map's label
-- follows it, as a tick does (move_key_holders()), so Soviet architecture, bounded by its label, counts what stands in
-- the Eastern Bloc: the Palace of Culture and Science, Warsaw's gift of the Soviet Union, with it.
INSERT INTO regions (world_view_id, name) VALUES (:hv, 'Eastern Bloc') RETURNING id AS m_bloc \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:m_bloc, 'mirror:RUS'), (:m_bloc, 'mirror:POL');
SELECT settle_now(), t_open_due() >= 0;
SELECT t_view_key(:ussr) AS m_ussr_key \gset
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id) VALUES (:hv, :ussr, 'Soviet Union', 'redrawn', 'merged', :m_bloc);
DELETE FROM regions WHERE id = :ussr;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-174 a grouping merged into another: the label follows to the successor''s key and the old key goes; Soviet architecture, bounded by the label, now counts the Palace of Culture and Science in Warsaw beside Kotelnicheskaya, in Poland and Russia',
  ((SELECT region_key_id FROM map_terms WHERE map_id = mp('architecture') AND vocab = 'region' AND term = 'Soviet Union') = t_view_key(:m_bloc))::text
  || '/' || (SELECT count(*) FROM region_keys WHERE id = :m_ussr_key)
  || '/' || counted(nd('architecture', 'Q10674187'))
  || '/' || (SELECT string_agg(c.key, ',' ORDER BY c.key) FROM node_countries(nd('architecture', 'Q10674187')) x JOIN countries c ON c.id = x.country_id),
  'true/0/Kotelnicheskaya Embankment Building, Palace of Culture and Science/PL,RU');
-- Mesopotamia divided into Sumer and Akkad (fixture: southern Iraq's and Baghdad's units). Its key holds its region
-- while a map's label names it, as while a tick does (region_keys_held()), so the delete waits for the map's writer
-- to re-point each label to a result.
INSERT INTO regions (world_view_id, name) VALUES (:hv, 'Sumer') RETURNING id AS m_sumer \gset
INSERT INTO regions (world_view_id, name) VALUES (:hv, 'Akkad') RETURNING id AS m_akkad \gset
INSERT INTO region_members (region_id, canon_external_id) VALUES (:m_sumer, 'mirror:IRQ.x-south'), (:m_akkad, 'mirror:IRQ.x-baghdad');
SELECT settle_now(), t_open_due() >= 0;
INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act) VALUES (:hv, :mesopotamia, 'Mesopotamia', 'redrawn', 'split') RETURNING id AS m_split \gset
INSERT INTO region_change_results (change_id, region_id) VALUES (:m_split, :m_sumer), (:m_split, :m_akkad);
SELECT expect_error('maps-175 a grouping split in two while two maps'' labels name it: its delete waits for them to be moved', format('DELETE FROM regions WHERE id = %s', :mesopotamia), '23503');
UPDATE map_terms SET region_key_id = t_view_key(:m_sumer), decided_by = 1, decided_at = now()
 WHERE vocab = 'region' AND term = 'Mesopotamia' AND region_key_id = t_view_key(:mesopotamia);
DELETE FROM regions WHERE id = :mesopotamia;
SELECT settle_now(), t_open_due() >= 0;
SELECT expect('maps-176 re-pointed by the maps'' writer to Sumer, where Uruk stands, each label reads Sumer: the Warka Vase, found at Uruk, stays in the Uruk period, and the chronology is in Iraq',
  (SELECT string_agg(m.slug, ',' ORDER BY m.slug) FROM map_terms t JOIN maps m ON m.id = t.map_id WHERE t.vocab = 'region' AND t.term = 'Mesopotamia' AND t.region_key_id = t_view_key(:m_sumer))
  || '/' || card(NULL, :warka)
  || '/' || (SELECT string_agg(c.key, ',') FROM node_countries(nd('archaeology', 'Mesopotamian chronology')) x JOIN countries c ON c.id = x.country_id),
  'archaeology,architecture/Mesopotamian chronology > Uruk period:date/IQ');
ROLLBACK;
