-- The settlements English Wikivoyage has an article on and 50 or more Wikipedias and sister projects know, off the
-- local copy of Wikidata (docs/tech/dumps.md), for towns.py: the item, its name, its people, where it stands,
-- and whether it is a quarter of a larger town.
SET statement_timeout = '110s';
WITH known AS MATERIALIZED (
    SELECT s.id
    FROM workbench.wikidata_sitelinks s
    JOIN workbench.wikidata_entities e ON e.id = s.id
    WHERE s.site = 'enwikivoyage' AND e.sitelink_count >= 50
), kinds AS MATERIALIZED (
    SELECT k.id,
           -- a human settlement, a city, a municipality
           bool_or(up.ancestor IN ('Q486972', 'Q515', 'Q15284')) AS is_town,
           -- a city district, a neighbourhood, a quarter
           bool_or(up.ancestor IN ('Q4286337', 'Q123705', 'Q2983893')) AS is_quarter,
           -- a county, or a country's first division that is no city: Kiên Giang
           bool_or(up.ancestor IN ('Q28575', 'Q47168', 'Q180673'))
               OR (bool_or(up.ancestor = 'Q10864048') AND NOT bool_or(up.ancestor = 'Q515')) AS is_province
    FROM known k
    JOIN workbench.wikidata_claims c ON c.subject = k.id AND c.property = 'P31' AND c.rank >= 0
    JOIN workbench.wikidata_class_closure up ON up.class = c.value_item
    GROUP BY k.id
)
SELECT k.id, regexp_replace(l.label, ' Municipality$', ''), people.amount, stands.value->>'longitude', stands.value->>'latitude', k.is_quarter
FROM kinds k
JOIN workbench.wikidata_labels l ON l.id = k.id AND l.language = 'en' AND l.label IS NOT NULL
JOIN LATERAL (
    SELECT (c.value->>'amount')::numeric AS amount FROM workbench.wikidata_claims c
    WHERE c.subject = k.id AND c.property = 'P1082' AND c.rank >= 0 AND c.value IS NOT NULL
    ORDER BY c.rank DESC, 1 DESC LIMIT 1
) people ON true
JOIN LATERAL (
    SELECT c.value FROM workbench.wikidata_claims c
    WHERE c.subject = k.id AND c.property = 'P625' AND c.rank >= 0 AND c.value IS NOT NULL
    ORDER BY c.rank DESC LIMIT 1
) stands ON true
WHERE k.is_town AND NOT k.is_province;
