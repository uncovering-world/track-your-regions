-- 327-skyscrapers.sql
--
-- Skyscrapers, the tenth kind (#1857): a skyscraper a traveller looks at from the
-- street or goes up for the view, filled from the place pass's one gather by
-- source 13, Wikidata, gated on arrival (ADR-0025). The kind shows ten places of
-- a type within 10 km, as the other place kinds do (ADR-0172).
-- db/init/01-schema.sql seeds the same rows.
--
-- Re-runnable: each row is inserted only where it is not there yet.

BEGIN;

-- The tenth kind: a skyscraper a traveller looks at from the street or goes up
-- for the view (#1857, ADR-0131), filled from the same gather.
INSERT INTO experience_kinds (id, name, display_priority) VALUES
    (10, 'Skyscrapers', 10)
ON CONFLICT (name) DO NOTHING;
SELECT setval('experience_kinds_id_seq', GREATEST((SELECT MAX(id) FROM experience_kinds), 1));

UPDATE experience_kinds SET crowding_limit = 10, crowding_radius_km = 10
 WHERE id = 10 AND crowding_limit IS NULL;

-- Skyscrapers' one source: Wikidata, read in the same pass (#1857). It admits
-- by the shared levels of the place kinds' frame (ADR-0175), in code
-- (`skyscrapers/kind.ts`). Gated on arrival (ADR-0025). It reads the copy of
-- Wikidata the pass's sources read, Squares & streets' among them: a pass whose
-- members read different copies is refused a start (syncController.ts), so a
-- database whose pass reads the local subset would otherwise start no pass.
INSERT INTO experience_sources (id, name, description, api_endpoint, api_config, display_priority, requires_curation, kind_id, id_scheme, wikidata_reader)
VALUES (
    13,
    'Skyscrapers',
    'Skyscrapers a traveller looks at from the street or goes up for the view, worldwide, sourced from Wikidata',
    'https://query.wikidata.org/sparql',
    '{}'::jsonb,
    13,
    true,
    (SELECT id FROM experience_kinds WHERE name = 'Skyscrapers'),
    'wikidata',
    COALESCE((SELECT wikidata_reader FROM experience_sources WHERE id = 9), 'live')
)
ON CONFLICT (name) DO NOTHING;
SELECT setval('experience_sources_id_seq', GREATEST((SELECT MAX(id) FROM experience_sources), 1));

COMMIT;
