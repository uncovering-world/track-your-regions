-- smoke/fixtures/import-architecture.sql: the architecture map written by rows into the generic tables from the files of
-- the export's format (map.csv, the map's description, and nine CSV-quoted TSV files) in the directory smoke.dir names, as
-- smoke/19-maps-load.sql includes it: once over the whole export, which the cases that compare the database with the export's
-- own files read, and once over the fixture export beside it (smoke/fixtures/architecture), which every other case reads.
-- It needs the temporary tables x_map and x_nodes to x_values, the function x_hist and the variables :hv, :ussr and
-- :mesopotamia of its includer.
DO $$
DECLARE
  f text;
BEGIN
  INSERT INTO x_map SELECT pg_read_file(current_setting('smoke.dir') || 'map.csv')::jsonb;
  FOREACH f IN ARRAY ARRAY['nodes', 'tree', 'links', 'names', 'articles', 'gloss', 'regions', 'related', 'values'] LOOP
    EXECUTE format('COPY x_%s FROM %L WITH (FORMAT csv, DELIMITER E''\t'', HEADER true)', f, current_setting('smoke.dir') || f || '.csv');
  END LOOP;
END $$;
-- the map, with the snapshot it was imported from and its credit (map.json's source and credit)
INSERT INTO maps (slug, lang, drawn_as, source_credit, source_licence, imported_from, imported_on)
SELECT j->>'slug', 'en', j->>'shape', 'Wikidata', 'CC0-1.0', split_part(j->>'source', ', built ', 1), (split_part(j->>'source', ', built ', 2))::date FROM x_map;
INSERT INTO map_texts (map_id, lang, name) SELECT mp('architecture'), 'en', j->>'name' FROM x_map;
-- the map's vocabularies, each its own data: the export's classes, families, date sources and confidences, canon
-- reasons and region labels (one term per label whatever its case: "Worldwide" and "worldwide" are one); its edge
-- kinds with how each behaves, variant_of the tree; its refusal reasons (off_field is provisional, so a refusal under
-- it is asked again); the AAT identifier and grouping (the grouping carries the ODC-By credit map.json names); the
-- editor's open flags (asked); related items (shown, not asked)
INSERT INTO map_terms (map_id, vocab, term)
SELECT DISTINCT mp('architecture'), x.v, x.t FROM (
  SELECT 'class' AS v, nullif(class, '') AS t FROM x_nodes UNION ALL SELECT 'family', nullif(family, '') FROM x_nodes
  UNION ALL SELECT 'date_src', nullif(date_src, '') FROM x_nodes UNION ALL SELECT 'date_conf', nullif(date_conf, '') FROM x_nodes
  UNION ALL SELECT 'canon', nullif(canon, '') FROM x_nodes) x
 WHERE x.t IS NOT NULL;
INSERT INTO map_terms (map_id, vocab, term)
SELECT mp('architecture'), 'region', min(region_label COLLATE "C") FROM x_regions GROUP BY lower(region_label);
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree) VALUES
  (mp('architecture'), 'link', 'variant_of', false, true, true, true, true),
  (mp('architecture'), 'link', 'descends_from', false, false, true, true, false),
  (mp('architecture'), 'link', 'revival_of', false, false, false, true, false),
  (mp('architecture'), 'link', 'influenced_by', false, false, false, false, false),
  (mp('architecture'), 'link', 'also_in', false, true, false, true, false);
INSERT INTO map_terms (map_id, vocab, term, asks) VALUES
  (mp('architecture'), 'refusal', 'type', false), (mp('architecture'), 'refusal', 'element', false),
  (mp('architecture'), 'refusal', 'technique', false), (mp('architecture'), 'refusal', 'too_local', false),
  (mp('architecture'), 'refusal', 'off_field', true), (mp('architecture'), 'identifier', 'aat', false),
  (mp('architecture'), 'review', 'flag', true), (mp('architecture'), 'related', 'item', false);
INSERT INTO map_terms (map_id, vocab, term, credit, licence) VALUES
  (mp('architecture'), 'grouping', 'aat', 'Getty Art & Architecture Thesaurus', 'ODC-By-1.0');
-- the words a reader is shown, per language: the cases' wording of the export's slugs (fixture), English for every
-- family and class, Russian for the classes; a date source, a confidence and a canon reason are the editor's and
-- carry none, so a traveller is drawn none of them
INSERT INTO map_texts (map_id, vocab, term, lang, name) VALUES
  (mp('architecture'), 'link', 'variant_of', 'en', 'a variant of'), (mp('architecture'), 'link', 'descends_from', 'en', 'descends from'),
  (mp('architecture'), 'link', 'revival_of', 'en', 'a revival of'), (mp('architecture'), 'link', 'influenced_by', 'en', 'influenced by'),
  (mp('architecture'), 'link', 'also_in', 'en', 'also counted in'),
  (mp('architecture'), 'refusal', 'type', 'en', 'a building type, not a style'), (mp('architecture'), 'refusal', 'element', 'en', 'a building element, not a style'),
  (mp('architecture'), 'refusal', 'technique', 'en', 'a technique, not a style'), (mp('architecture'), 'refusal', 'too_local', 'en', 'too local for this map'),
  (mp('architecture'), 'refusal', 'off_field', 'en', 'not a style of architecture (provisional)'),
  (mp('architecture'), 'identifier', 'aat', 'en', 'Getty AAT'), (mp('architecture'), 'grouping', 'aat', 'en', 'Getty AAT hierarchy'),
  (mp('architecture'), 'review', 'flag', 'en', 'a note the editor left open'), (mp('architecture'), 'related', 'item', 'en', 'related');
-- a class or a family is worded where the map holds the term
INSERT INTO map_texts (map_id, vocab, term, lang, name)
SELECT mp('architecture'), 'class', v.t, v.l, v.n FROM (VALUES
  ('style', 'en', 'style'), ('variant', 'en', 'variant'), ('tradition', 'en', 'tradition'), ('movement', 'en', 'movement'),
  ('style', 'ru', 'стиль'), ('variant', 'ru', 'вариант'), ('tradition', 'ru', 'традиция'), ('movement', 'ru', 'течение')) v(t, l, n)
  JOIN map_terms m ON m.map_id = mp('architecture') AND m.vocab = 'class' AND m.term = v.t;
INSERT INTO map_texts (map_id, vocab, term, lang, name)
SELECT mp('architecture'), 'family', f, 'en', l FROM (VALUES
  ('african', 'African'), ('americas_indigenous', 'Indigenous Americas'), ('ancient_near_east', 'Ancient Near East'),
  ('art_nouveau', 'Art Nouveau'), ('baroque', 'Baroque'), ('byzantine_east', 'Byzantine and the Christian East'),
  ('classical', 'Classical antiquity'), ('classicism', 'Classicism'), ('colonial', 'Colonial'), ('contemporary', 'Contemporary'),
  ('east_asian', 'East Asian'), ('historicism', 'Historicism'), ('interwar_deco', 'Interwar and Art Deco'), ('islamic', 'Islamic'),
  ('medieval_west', 'Medieval Western Europe'), ('modernism', 'Modernism'), ('prehistoric', 'Prehistoric'), ('renaissance', 'Renaissance'),
  ('south_asian', 'South Asian'), ('southeast_asian', 'Southeast Asian'), ('vernacular', 'Vernacular')) v(f, l)
  JOIN map_terms m ON m.map_id = mp('architecture') AND m.vocab = 'family' AND m.term = v.f;
INSERT INTO map_nodes (map_id, key, item, valid_from, valid_until, date_note)
SELECT mp('architecture'), key, nullif(item, ''), x_hist(nullif(edtf_from, '')), x_hist(nullif(edtf_until, '')), nullif(date_fix, '') FROM x_nodes;
-- the tree is the edges of its kind, each with its reason
INSERT INTO map_edges (map_id, node_id, kind, target_id, why)
SELECT mp('architecture'), n.id, 'variant_of', p.id, nullif(t.why, '')
  FROM x_tree t JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = t.key
  JOIN map_nodes p ON p.map_id = mp('architecture') AND p.key = t.parent_key;
INSERT INTO map_edges (map_id, node_id, kind, target_id, why)
SELECT mp('architecture'), a.id, l.kind, b.id, nullif(l.why, '') FROM x_links l
  JOIN map_nodes a ON a.map_id = mp('architecture') AND a.key = l.from_key
  JOIN map_nodes b ON b.map_id = mp('architecture') AND b.key = l.to_key;
-- the editor's names, every language; the gloss as the curator's draft; the "learn more" article per language
INSERT INTO map_texts (map_id, node_id, lang, name)
SELECT mp('architecture'), n.id, x.lang, x.name FROM x_names x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key;
INSERT INTO map_texts AS t (map_id, node_id, lang, gloss, gloss_status)
SELECT mp('architecture'), n.id, x.lang, x.text, 'draft' FROM x_gloss x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key
ON CONFLICT (map_id, node_id, vocab, term, lang) DO UPDATE SET gloss = EXCLUDED.gloss, gloss_status = EXCLUDED.gloss_status;
INSERT INTO map_texts AS t (map_id, node_id, lang, article)
SELECT mp('architecture'), n.id, x.lang, x.title FROM x_articles x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key
ON CONFLICT (map_id, node_id, vocab, term, lang) DO UPDATE SET article = EXCLUDED.article;
INSERT INTO map_node_terms (map_id, node_id, vocab, term, value)
SELECT mp('architecture'), n.id, v.vocab, v.term, v.value FROM x_nodes x JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = x.key
 CROSS JOIN LATERAL (VALUES ('class', nullif(x.class, ''), NULL), ('family', nullif(x.family, ''), NULL),
                            ('date_src', nullif(x.date_src, ''), NULL), ('date_conf', nullif(x.date_conf, ''), NULL),
                            ('canon', nullif(x.canon, ''), NULL),
                            ('identifier', CASE WHEN nullif(x.aat, '') IS NOT NULL THEN 'aat' END, nullif(x.aat, '')),
                            ('grouping', CASE WHEN nullif(x.aat_group_path, '') IS NOT NULL THEN 'aat' END, nullif(x.aat_group_path, '')),
                            ('review', CASE WHEN nullif(x.flag, '') IS NOT NULL THEN 'flag' END, nullif(x.flag, ''))) v(vocab, term, value)
 WHERE v.term IS NOT NULL;
INSERT INTO map_node_terms (map_id, node_id, vocab, term)
SELECT DISTINCT mp('architecture'), n.id, 'region', t.term FROM x_regions r JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = r.key
  JOIN map_terms t ON t.map_id = mp('architecture') AND t.vocab = 'region' AND lower(t.term) = lower(r.region_label);
INSERT INTO map_node_terms (map_id, node_id, vocab, term, value)
SELECT mp('architecture'), n.id, 'related', 'item', r.item FROM x_related r JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = r.key;
-- Wikidata's English labels as the export read them, the related items' and the values' alike: item_labels with the
-- snapshot's date, where every other label the catalogue reads is held
INSERT INTO item_labels (item, lang, label, read_at)
SELECT item, 'en', label_en, '2026-10-08'::timestamptz FROM x_values WHERE nullif(label_en, '') IS NOT NULL
UNION
SELECT item, 'en', label, '2026-10-08'::timestamptz FROM x_related WHERE nullif(label, '') IS NOT NULL
ON CONFLICT DO NOTHING;
-- the feed and the mapping: P149, read for places and class objects of the ten place kinds (a species has no style); a
-- value that is a node's own item lands there by rule, so the mapping holds the further items and the refusals only
INSERT INTO map_feeds (map_id, feed, subjects) SELECT DISTINCT mp('architecture'), property, ARRAY['place', 'class'] FROM x_values;
INSERT INTO map_feed_kinds (map_id, feed, kind_id) SELECT DISTINCT mp('architecture'), x.property, k FROM x_values x CROSS JOIN generate_series(1, 10) k;
INSERT INTO map_values (map_id, feed, item, node_id, refused)
SELECT mp('architecture'), x.property, x.item, n.id, nullif(x.refused, '') FROM x_values x
  LEFT JOIN map_nodes n ON n.map_id = mp('architecture') AND n.key = nullif(x.node_key, '')
 WHERE n.item IS DISTINCT FROM x.item;
-- the curator's lookup of the labels this fixture has ground for, each its one key; "Scandinavia" is Denmark's ground
-- alone and "Northern Germany" Schleswig-Holstein's (fixture). Every other label stays unresolved and is asked
UPDATE map_terms t SET region_key_id = t_canon_key(v.ext), decided_by = 1, decided_at = now() FROM (VALUES
  ('Mali', 'mirror:MLI'), ('Egypt', 'mirror:EGY'), ('Iraq', 'mirror:IRQ'), ('Poland', 'mirror:POL'), ('Germany', 'mirror:DEU'),
  ('Northern Germany', 'mirror:DEU.x-sh'), ('Denmark', 'mirror:DNK'), ('Scandinavia', 'mirror:DNK'), ('United Kingdom', 'mirror:GBR'),
  ('Britain', 'mirror:GBR'), ('England', 'mirror:GBR.x'), ('France', 'mirror:FRA'), ('Italy', 'mirror:ITA'), ('Tuscany', 'mirror:ITA.x'),
  ('Canada', 'mirror:CAN'), ('Turkey', 'mirror:TUR'), ('Spain', 'mirror:ESP'), ('Catalonia', 'mirror:ESP.x'), ('Iran', 'mirror:IRN'),
  ('Russia', 'mirror:RUS'), ('United States', 'mirror:USA'), ('Portugal', 'mirror:PRT'), ('Sudan', 'mirror:SDN')) v(l, ext)
 WHERE t.map_id = mp('architecture') AND t.vocab = 'region' AND t.term = v.l;
UPDATE map_terms SET region_key_id = t_view_key(:ussr), decided_by = 1, decided_at = now()
 WHERE map_id = mp('architecture') AND vocab = 'region' AND term = 'Soviet Union';
UPDATE map_terms SET region_key_id = t_view_key(:mesopotamia), decided_by = 1, decided_at = now()
 WHERE map_id = mp('architecture') AND vocab = 'region' AND term = 'Mesopotamia';
-- the editor's bound, which the export does not carry: Soviet architecture counts what stands in the Soviet Union, so
-- socialist realism in Poland, under its Stalinist child, does not count under it (the prototype's STATUS)
UPDATE map_nodes SET bounded = true WHERE map_id = mp('architecture') AND key = 'Q10674187';
-- drawn grouped by its families, a vocabulary it has
UPDATE maps SET grouped_by = 'family' WHERE id = mp('architecture');
SELECT settle_now();
