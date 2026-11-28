-- smoke/fixtures/import-seeds.sql: the maps whose files the export's format holds (map.csv and six CSV-quoted TSV files each),
-- written by rows into the generic tables: the maps smoke.maps names (a comma list) from the directory smoke.dir names,
-- as smoke/19-maps-committed.sql includes it, once over the whole export and once over the fixture export beside it
-- (smoke/fixtures). It needs the temporary tables seed_map and seed_nodes to seed_values, the function t_seed_hist, the
-- fixture kind 12 and the fixture mirror of its includer.
DO $$
DECLARE
  m text;
  f text;
BEGIN
  FOREACH m IN ARRAY string_to_array(current_setting('smoke.maps'), ',') LOOP
    INSERT INTO seed_map VALUES (m, pg_read_file(current_setting('smoke.dir') || m || '/map.csv')::jsonb);
    FOREACH f IN ARRAY ARRAY['nodes', 'terms', 'node_terms', 'edges', 'texts', 'values'] LOOP
      EXECUTE format('COPY seed_%s (%s) FROM %L WITH (FORMAT csv, DELIMITER E''\t'', HEADER true)', f,
        (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) FROM pg_attribute a
          WHERE a.attrelid = ('seed_' || f)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname <> 'map'),
        current_setting('smoke.dir') || m || '/' || f || '.csv');
      EXECUTE format('UPDATE seed_%s SET map = %L WHERE map IS NULL', f, m);
    END LOOP;
  END LOOP;
END $$;
-- each map with its axis, and what feeds it, of which subjects, and the kinds it reads by their slugs, one row a kind
-- (a feed that names none reads every kind)
INSERT INTO maps (slug, lang, drawn_as, axis, grouped_by, source_credit, source_licence, source_adapted, imported_from, imported_on)
SELECT j->>'slug', j->>'lang', j->>'drawn_as', j->>'axis', j->>'grouped_by', j->>'source_credit', j->>'source_licence',
       (j->>'source_adapted')::boolean, j->>'imported_from', (j->>'imported_on')::date FROM seed_map;
INSERT INTO map_feeds (map_id, feed, subjects, asks)
SELECT mp(m.map), f->>'feed', ARRAY(SELECT jsonb_array_elements_text(f->'subjects')), (f->>'asks')::boolean
  FROM seed_map m CROSS JOIN LATERAL jsonb_array_elements(m.j->'feeds') f;
INSERT INTO map_feed_kinds (map_id, feed, kind_id)
SELECT mp(m.map), f->>'feed', k.id
  FROM seed_map m CROSS JOIN LATERAL jsonb_array_elements(m.j->'feeds') f
  CROSS JOIN LATERAL jsonb_array_elements_text(f->'kinds') x(slug) JOIN kinds k ON k.slug = x.slug;
INSERT INTO map_terms (map_id, vocab, term, asks, counts, single, acyclic, tree, credit, licence)
SELECT mp(map), vocab, term, asks, counts, single, acyclic, tree, credit, licence FROM seed_terms;
-- a node's dates, of its map's axis (the node takes it from its map): years as the subset numbers them, an open end
-- ('..') kept only after a start; on a map of the year its window in a season's pattern, a ~ on either end of the
-- seed's marking the window as one that shifts
INSERT INTO map_nodes (map_id, key, item, valid_from, valid_until, season, date_note, is_scale, bounded)
SELECT mp(n.map), n.key, n.item, t_seed_hist(nullif(n.valid_from, '..')),
       CASE WHEN nullif(n.valid_from, '..') IS NULL AND n.valid_until = '..' THEN NULL ELSE t_seed_hist(n.valid_until) END,
       rtrim(n.season_from, '~') || '/' || rtrim(n.season_until, '~') || CASE WHEN n.season_from || n.season_until LIKE '%~%' THEN '~' ELSE '' END,
       n.date_note, n.is_scale, n.bounded
  FROM seed_nodes n;
INSERT INTO map_texts (map_id, node_id, vocab, term, lang, name, gloss, gloss_status, article)
SELECT mp(x.map), n.id, x.vocab, x.term, x.lang, x.name, x.gloss, x.gloss_status, x.article
  FROM seed_texts x LEFT JOIN map_nodes n ON n.map_id = mp(x.map) AND n.key = x.key
 WHERE x.key IS NULL OR n.id IS NOT NULL;
INSERT INTO map_node_terms (map_id, node_id, vocab, term, value)
SELECT mp(x.map), n.id, x.vocab, x.term, x.value FROM seed_node_terms x JOIN map_nodes n ON n.map_id = mp(x.map) AND n.key = x.key;
INSERT INTO map_edges (map_id, node_id, kind, target_id, why)
SELECT mp(e.map), a.id, e.kind, b.id, e.why FROM seed_edges e
  JOIN map_nodes a ON a.map_id = mp(e.map) AND a.key = e.from_key JOIN map_nodes b ON b.map_id = mp(e.map) AND b.key = e.to_key;
-- each answer with the scale it is for (none: every scale); its note is the editor's and stays in the seed. An answer
-- the seed restates for every scale on the node whose own item it is lands there by rule: the map holds no row of it
INSERT INTO map_values (map_id, feed, item, scale_id, node_id, refused)
SELECT mp(v.map), v.feed, v.item, k.id, n.id, v.refused
  FROM seed_values v LEFT JOIN map_nodes n ON n.map_id = mp(v.map) AND n.key = v.node_key
  LEFT JOIN map_nodes k ON k.map_id = mp(v.map) AND k.key = v.scale
 WHERE v.scale IS NOT NULL OR n.item IS DISTINCT FROM v.item;
