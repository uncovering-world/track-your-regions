-- smoke/27-maps-lists.sql: The maps' lists and what composes them, each rule with a case.
-- It runs under the canon's releases.
-- It holds ADR-0198 (a serial site's parts).
-- Cases maps-600 to maps-604: what a subject's settle composes again: every node above a node an entry names it at, up
-- to the top; the nodes whose stored compositions hold it, once its item no longer names it; a whole's leaves with the
-- whole; the entries naming a record folded into it; and the trees of the nodes an entry names it at are locked before
-- they are written.
-- It needs from earlier files nothing but smoke.sql's helpers (mp, nd, t_place, t_cur, t_say, t_cls, t_admitted_place,
-- t_reps, t_name, pt) and the base layer (smoke/01-base.sql): its kind, maps and places are its own, rolled back.

-- ---------------------------------------------------------------- a map of Buddhist art, its Gandhara node
-- A tree of two nodes: Buddhist art at the top, Gandhara art under it, listing three of its sites
BEGIN;
INSERT INTO kinds (id, name, slug) VALUES (9640, 'Buddhist sites (lists fixture)', 'buddhist-sites-lists-fixture');
INSERT INTO source_kinds (source_id, kind_id) VALUES (11, 9640);
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('buddhist-sites-lists', 'en', 'tree', 'years', true);
INSERT INTO map_feeds (map_id, feed, subjects, asks) VALUES (mp('buddhist-sites-lists'), 'P149', ARRAY['place'], false);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES (mp('buddhist-sites-lists'), 'link', 'part_of', false, true, true, true, true);
INSERT INTO map_nodes (map_id, key) VALUES (mp('buddhist-sites-lists'), 'x:buddhist'), (mp('buddhist-sites-lists'), 'x:gandhara');
INSERT INTO map_texts (map_id, node_id, lang, name) VALUES (mp('buddhist-sites-lists'), nd('buddhist-sites-lists', 'x:buddhist'), 'en', 'Buddhist art (lists fixture)'),
  (mp('buddhist-sites-lists'), nd('buddhist-sites-lists', 'x:gandhara'), 'en', 'Gandhara art (lists fixture)');
INSERT INTO map_edges (map_id, node_id, kind, target_id) VALUES (mp('buddhist-sites-lists'), nd('buddhist-sites-lists', 'x:gandhara'), 'part_of', nd('buddhist-sites-lists', 'x:buddhist'));
UPDATE map_nodes SET leads = 2 WHERE id = nd('buddhist-sites-lists', 'x:gandhara');
SELECT settle_now();
SELECT nd('buddhist-sites-lists', 'x:gandhara') AS bl_g, nd('buddhist-sites-lists', 'x:buddhist') AS bl_b \gset

-- Butkara Stupa, named by its item on Gandhara's list before the catalogue admits it: admitted and classified under
-- Gandhara, its settle composes Gandhara again, and the top above it, whose page lists Gandhara's entries
SELECT t_place() AS bl_butkara \gset
INSERT INTO identifiers (scheme, value, place_id) VALUES ('wikidata', 'Q96400101', :bl_butkara);
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (mp('buddhist-sites-lists'), :bl_g, 1, 'Q96400101', 'the node''s article (fixture)');
SELECT settle_now();
SELECT t_say(t_cur(:bl_butkara), 'name', 'Butkara Stupa'), t_say(t_cur(:bl_butkara), 'location', pt(72.3667, 34.7750)),
       t_say(t_cur(:bl_butkara), 'admission', 'admitted', 9640, rsn => 'curator-word');
SELECT t_cls(t_cur(:bl_butkara), 'P149', :'bl_g');
SELECT settle_now();
SELECT expect('maps-600 a subject''s settle composes again every node above a node an entry names it at, up to the top: Butkara Stupa, admitted after Gandhara''s entry named it, is on Gandhara''s page and on the page of Buddhist art above it, and no list is out of step',
  (position('Butkara Stupa' IN t_reps(:bl_g)) > 0) || '/' || (position('Butkara Stupa' IN t_reps(:bl_b)) > 0) || '/' || (SELECT count(*) FROM node_lists_out_of_step()),
  'true/true/0');

-- Takht-i-Bahi, classified under Gandhara and named by its item on Gandhara's list, made a serial site of two parts (the monastery and Sahr-i-Bahlol)
-- with no shape of its own: its item now refers to the whole rather than naming it, so the entry names nothing, and
-- Gandhara, which only its stored composition still ties to the place, is composed again without it
SAVEPOINT bl_serial;
SELECT t_admitted_place('Takht-i-Bahi', 9640, 71.9464, 34.2867, 'Q96400102') AS bl_takht \gset
SELECT t_cls(t_cur(:bl_takht), 'P149', :'bl_g');
INSERT INTO map_representatives (map_id, node_id, ord, item, source) VALUES (mp('buddhist-sites-lists'), :bl_g, 2, 'Q96400102', 'the node''s article (fixture)');
SELECT settle_now();
SELECT position('Takht-i-Bahi' IN t_reps(:bl_g)) > 0 AS bl_takht_before \gset
SELECT t_admitted_place('Takht-i-Bahi monastery', 9640, 71.9464, 34.2867) AS bl_mon \gset
SELECT t_admitted_place('Sahr-i-Bahlol', 9640, 71.9636, 34.2581) AS bl_sahr \gset
SELECT t_say(t_cur(:bl_mon), 'part_of', :'bl_takht', skey => 'p361', rl => 'component'), t_say(t_cur(:bl_sahr), 'part_of', :'bl_takht', skey => 'p361', rl => 'component');
SELECT t_say(t_cur(:bl_takht), 'shape', 'none');
SELECT settle_now();
SELECT expect('maps-601 a subject''s settle composes again the nodes its stored compositions hold, once its item no longer names it: Takht-i-Bahi, made a serial site, its item referring to the whole, leaves Gandhara''s page, and no list is out of step',
  :'bl_takht_before' || '/' || (SELECT role FROM identifiers WHERE scheme = 'wikidata' AND value = 'Q96400102') || '/'
  || (SELECT is_serial FROM places WHERE id = :bl_takht) || '/' || (position('Takht-i-Bahi' IN t_reps(:bl_g)) > 0) || '/' || (SELECT count(*) FROM node_lists_out_of_step()),
  't/refers/true/false/0');
ROLLBACK TO SAVEPOINT bl_serial;

-- The Buddhist Ruins of Takht-i-Bahi and Sahr-i-Bahlol, a whole of two leaves, each classified under Gandhara: the whole
-- is counted by its leaves. The whole renamed, its leaves are settled with it, and Gandhara's units stay its two leaves
SAVEPOINT bl_whole;
SELECT t_admitted_place('Buddhist Ruins of Takht-i-Bahi and Sahr-i-Bahlol', 9640, 71.9550, 34.2720) AS bl_whole \gset
SELECT t_admitted_place('Takht-i-Bahi monastery', 9640, 71.9464, 34.2867) AS bl_mon \gset
SELECT t_admitted_place('Sahr-i-Bahlol', 9640, 71.9636, 34.2581) AS bl_sahr \gset
SELECT t_say(t_cur(:bl_mon), 'part_of', :'bl_whole', skey => 'p361', rl => 'component'), t_say(t_cur(:bl_sahr), 'part_of', :'bl_whole', skey => 'p361', rl => 'component');
SELECT count(t_cls(t_cur(p), 'P149', :'bl_g')) FROM unnest(ARRAY[:bl_whole, :bl_mon, :bl_sahr]) p;
SELECT settle_now();
SELECT coalesce(string_agg(u.nm, ', ' ORDER BY u.nm COLLATE "C"), 'none') AS bl_units_before
  FROM (SELECT DISTINCT t_name(l.unit_place_id, l.unit_work_id) AS nm FROM node_lists(ARRAY[:bl_g]) l
         WHERE l.place_id IN (:bl_whole, :bl_mon, :bl_sahr) AND l.unit_place_id IS NOT NULL) u \gset
SELECT t_say(t_cur(:bl_whole), 'name', 'Takht-i-Bahi and Sahr-i-Bahlol');
SELECT settle_now();
SELECT expect('maps-602 a whole''s settle settles its leaves with it: the Buddhist Ruins of Takht-i-Bahi and Sahr-i-Bahlol renamed, Gandhara still counts the whole by its two leaves, and no list is out of step',
  :'bl_units_before' || '/'
  || (SELECT coalesce(string_agg(u.nm, ', ' ORDER BY u.nm COLLATE "C"), 'none')
        FROM (SELECT DISTINCT t_name(l.unit_place_id, l.unit_work_id) AS nm FROM node_lists(ARRAY[:bl_g]) l
               WHERE l.place_id IN (:bl_whole, :bl_mon, :bl_sahr) AND l.unit_place_id IS NOT NULL) u)
  || '/' || (SELECT count(*) FROM node_lists_out_of_step()),
  'Sahr-i-Bahlol, Takht-i-Bahi monastery/Sahr-i-Bahlol, Takht-i-Bahi monastery/0');
ROLLBACK TO SAVEPOINT bl_whole;

-- Jamal Garhi: Gandhara's entry names a curator's record of it, which a curator then folds into the place the catalogue
-- holds, classified under Gandhara and not yet admitted. The survivor admitted later, alone, reaches the entry naming
-- the record folded into it, and Gandhara is composed again with it
SAVEPOINT bl_fold;
SELECT t_place() AS bl_jg_rec \gset
SELECT t_say(t_cur(:bl_jg_rec), 'name', 'Jamal Garhi (a curator''s record)');
INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES (mp('buddhist-sites-lists'), :bl_g, 3, :bl_jg_rec, 'the node''s article (fixture)');
SELECT t_place() AS bl_jg \gset
SELECT t_say(t_cur(:bl_jg), 'name', 'Jamal Garhi'), t_say(t_cur(:bl_jg), 'location', pt(72.0167, 34.3833)), t_cls(t_cur(:bl_jg), 'P149', :'bl_g');
SELECT settle_now();
INSERT INTO questions (ask, place_id, other_place_id, basis, opener, opened_by, answer, answered_by, answered_at, closed_at)
VALUES ('pair', :bl_jg, :bl_jg_rec, 'similar', 'curator', 1, 'same', 1, now(), now());
UPDATE places SET merged_into_id = :bl_jg WHERE id = :bl_jg_rec;
SELECT settle_now();
SELECT position('Jamal Garhi' IN t_reps(:bl_g)) > 0 AS bl_jg_before \gset
SELECT t_say(t_cur(:bl_jg), 'admission', 'admitted', 9640, rsn => 'curator-word');
SELECT settle_now();
SELECT expect('maps-603 a subject''s settle composes again the nodes whose entries name a record folded into it: Jamal Garhi, admitted after a curator folded the record Gandhara''s entry names into it, comes onto Gandhara''s page, and no list is out of step',
  :'bl_jg_before' || '/' || (position('Jamal Garhi' IN t_reps(:bl_g)) > 0) || '/' || (SELECT count(*) FROM node_lists_out_of_step()),
  'f/true/0');
ROLLBACK TO SAVEPOINT bl_fold;
ROLLBACK;

-- ---------------------------------------------------------------- the lock on a tree an entry names a place in
-- Shingardar Stupa, a curator's record that a map of Swat's stupas names on its Swat node, the map and its entry
-- written while no settle has composed them yet (as between an editor's write and its settle): the record renamed, its
-- settle composes the Swat node and the top above it, and takes the tree's lock before it writes them, as every
-- writer of a tree does
BEGIN;
SELECT t_place() AS bl_shin \gset
SELECT t_say(t_cur(:bl_shin), 'name', 'Shingardar Stupa (a curator''s record)');
SELECT settle_now();
-- the map as it stands before its settle: written with the marks its triggers would take left out
SET LOCAL session_replication_role = replica;
INSERT INTO maps (slug, lang, drawn_as, axis, is_public) VALUES ('swat-stupas-lists', 'en', 'tree', 'years', true);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES (mp('swat-stupas-lists'), 'link', 'part_of', false, true, true, true, true);
INSERT INTO map_nodes (map_id, axis, key) VALUES (mp('swat-stupas-lists'), 'years', 'x:buddhist'), (mp('swat-stupas-lists'), 'years', 'x:swat');
INSERT INTO map_edges (map_id, node_id, kind, tree, target_id) VALUES (mp('swat-stupas-lists'), nd('swat-stupas-lists', 'x:swat'), 'part_of', true, nd('swat-stupas-lists', 'x:buddhist'));
INSERT INTO map_representatives (map_id, node_id, ord, place_id, source) VALUES (mp('swat-stupas-lists'), nd('swat-stupas-lists', 'x:swat'), 1, :bl_shin, 'the node''s article (fixture)');
SET LOCAL session_replication_role = origin;
SELECT count(*) AS bl_lock_before FROM pg_locks l
 WHERE l.pid = pg_backend_pid() AND l.locktype = 'advisory' AND l.classid = lock_space('map_tree')::oid
   AND l.objid = nd('swat-stupas-lists', 'x:buddhist')::oid AND l.objsubid = 2 \gset
SELECT t_say(t_cur(:bl_shin), 'name', 'Shingardar Stupa');
SELECT settle_now();
SELECT expect('maps-604 a subject''s settle locks the tree of every node an entry names it at before it writes the tree: Shingardar Stupa renamed, its settle holds the lock of the tree of Swat''s stupas, whose Swat node''s entry it composes',
  :bl_lock_before || '/' || (SELECT count(*) FROM pg_locks l
                              WHERE l.pid = pg_backend_pid() AND l.locktype = 'advisory' AND l.classid = lock_space('map_tree')::oid
                                AND l.objid = nd('swat-stupas-lists', 'x:buddhist')::oid AND l.objsubid = 2 AND l.granted),
  '0/1');
ROLLBACK;
