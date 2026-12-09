-- 304-a-part-chain-has-one-rule.sql
--
-- Whether a new part relation would make a loop or a chain of wholes deeper than the limit is one
-- rule in the database (#2126): part_chain_refusal(), with the limit stated once in
-- part_chain_most_levels(). A curator's word and a Wikidata statement's record both ask it before
-- they write, and the Catalogue Check parts-in-a-loop-or-too-deep reads the same limit.
--
-- db/init/01-schema.sql declares both functions beside place_ancestors(), and db:migrate does not
-- re-apply that file, so a database that holds data gets them here. No row is written: the rule
-- only refuses what a writer would write next.

BEGIN;

-- Class (a): the most places a chain of wholes may hold, as db/init/01-schema.sql declares it,
-- which says why.
CREATE OR REPLACE FUNCTION part_chain_most_levels() RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 4 $$;

-- Class (a): whether a new part relation may stand, a walk of the part graph no CHECK or key can
-- state, as db/init/01-schema.sql declares it, which says why.
CREATE OR REPLACE FUNCTION part_chain_refusal(p_whole integer, p_part integer, OUT refusal text, OUT chain integer[])
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE above (id, path) AS (
    SELECT p_whole, ARRAY[p_whole]
    UNION ALL
    SELECT prt.whole_id, prt.whole_id || a.path FROM experience_parts prt JOIN above a ON prt.part_id = a.id
     WHERE NOT prt.whole_id = ANY(a.path) AND cardinality(a.path) <= part_chain_most_levels()
  ), below (id, path) AS (
    SELECT p_part, ARRAY[p_part]
    UNION ALL
    SELECT prt.part_id, b.path || prt.part_id FROM experience_parts prt JOIN below b ON prt.whole_id = b.id
     WHERE NOT prt.part_id = ANY(b.path) AND cardinality(b.path) <= part_chain_most_levels()
  ), joined AS (
    SELECT (SELECT path FROM above ORDER BY cardinality(path) DESC LIMIT 1)
        || (SELECT path FROM below ORDER BY cardinality(path) DESC LIMIT 1) AS path
  )
  SELECT CASE WHEN EXISTS (SELECT 1 FROM below WHERE id = p_whole) THEN 'loop'
              WHEN cardinality(joined.path) > part_chain_most_levels() THEN 'too-deep' END,
         joined.path
    FROM joined
$$;

COMMIT;
