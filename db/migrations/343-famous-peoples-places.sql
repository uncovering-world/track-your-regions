-- 343-famous-peoples-places.sql
--
-- Famous people's places, the eleventh kind (#3333, ADR-0281): the markers of
-- famous people's lives (source 14) leave Monuments & memorials for it. A run
-- writes a record's kind on insert alone, so the records already held are moved
-- here, in place: each keeps its id, its place and so every visit, its admission
-- and a curator's refusal. What curators answered while a record was in
-- Monuments & memorials stays logged under that kind.
--
-- The type becomes the first thing the person did there, in the order of a life,
-- and none where nothing is known, as the run writes it (typesOfActs,
-- @tyr/shared/placeTypes). A curator's claim on the type is let go with the kind it
-- was a type of. The names are the next run's: it makes them of the
-- same acts.
--
-- db/init/15-life-markers.sql seeds the same kind and source on a new database.
-- Re-runnable: the kind is inserted once, and only what still stands in kind 6 moves.

BEGIN;

INSERT INTO experience_kinds (id, name, display_priority)
SELECT 11, 'Famous people''s places', 11
 WHERE NOT EXISTS (SELECT 1 FROM experience_kinds k WHERE k.id = 11);
SELECT setval('experience_kinds_id_seq', GREATEST((SELECT MAX(id) FROM experience_kinds), 1));

UPDATE experience_sources SET kind_id = 11 WHERE id = 14 AND kind_id = 6;

UPDATE source_records m
   SET kind_id = 11,
       curated_fields = array_remove(m.curated_fields, 'type'),
       type = (
         SELECT CASE
                  WHEN bool_or('born' = ANY(s.acts)) THEN 'birthplace'
                  WHEN bool_or('lived' = ANY(s.acts)) THEN 'residence'
                  WHEN bool_or('studied' = ANY(s.acts)) THEN 'place-of-study'
                  WHEN bool_or('worked' = ANY(s.acts)) THEN 'workplace'
                  WHEN bool_or('died' = ANY(s.acts)) THEN 'place-of-death'
                END
           FROM experience_subjects s
          WHERE s.experience_id = m.experience_id AND s.line = 'commemorates')
 WHERE m.source_id = 14 AND m.kind_id = 6;

COMMIT;
