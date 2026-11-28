-- model.sql § 15, the outline question's measure: which two outlines make a pair, how far they agree, and its one
--   writer.

-- The outline question's pairs (ADR-0146 d3, #2583), its one statement: two sources' accepted outlines of one of the
-- places given, from two records, while no curator's outline of the place answers them, the lower version first, and
-- how far the two agree: the land they share over the land either holds, on the spheroid (geo_area_km2()), 0 where
-- they share none. Read by settle(), which marks a pair no opener has measured (outline_agreements), and by
-- record_outline_measure(), which records the measure of the pair a mark names for the opener, who asks it under its
-- own line: the Nazca Lines' World Heritage protected area against OpenStreetMap's outline of the lines alone. Inlined where it is read, so a
-- caller that reads the pair alone measures nothing.
CREATE OR REPLACE FUNCTION outline_pairs(places int[])
RETURNS TABLE (place_id int, version_id int, other_version_id int, agreement double precision)
LANGUAGE sql STABLE AS $$
  SELECT a.place_id, least(a.version_id, b.version_id), greatest(a.version_id, b.version_id),
         coalesce(geo_area_km2(ST_Intersection(a.value_geom, b.value_geom))
                  / nullif(geo_area_km2(ST_Union(a.value_geom, b.value_geom)), 0), 0)
    FROM eligible_versions a JOIN eligible_versions b ON b.place_id = a.place_id AND b.record_id > a.record_id
   WHERE a.place_id = ANY (places) AND a.work_id IS NULL AND a.field = 'outline' AND NOT a.withdrawn AND NOT a.curator
     AND b.work_id IS NULL AND b.field = 'outline' AND NOT b.withdrawn AND NOT b.curator
     AND NOT EXISTS (SELECT 1 FROM eligible_versions c WHERE c.place_id = a.place_id AND c.field = 'outline' AND c.curator)
$$;

-- The outline measures' one writer (outline_agreements, ADR-0146 d3, #2583): the opener
-- (services/questions/dueOpener.ts) hands it the pair a due mark names, and it records the pair's agreement as
-- outline_pairs() states it, once in the pair's lifetime, and answers it; the opener asks the pair where the answer is
-- under its own line. Two versions the reader states as no pair (an outline superseded since the mark, a name against
-- an outline, two places' outlines) are recorded nowhere and answer NULL, so nothing is asked of them. A definer that
-- runs as tyr_settle, open to tyr_app, which holds no write on the measures.
CREATE OR REPLACE FUNCTION record_outline_measure(p_place int, p_version int, p_other int)
RETURNS double precision LANGUAGE sql AS $$
  WITH pair AS (SELECT p.version_id, p.other_version_id, p.agreement FROM outline_pairs(ARRAY[p_place]) p
                 WHERE p.version_id = p_version AND p.other_version_id = p_other),
       recorded AS (INSERT INTO outline_agreements (version_id, other_version_id, agreement)
                    SELECT version_id, other_version_id, agreement FROM pair ON CONFLICT DO NOTHING)
  SELECT agreement FROM pair
$$;
