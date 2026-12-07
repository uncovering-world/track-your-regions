-- 296-what-lies-within-what.sql
--
-- What lies within what (#2125, #2652, ADR-0232 decision 6, ADR-0225 decisions 20 and 22): the
-- Alexander Column stands on Palace Square, the Altes Museum within Museum Island, derived from
-- geometry into experience_lies_within by refresh_lies_within() (db/init/08-ground.sql), which the
-- near-places drain calls; and the Roland is a part of the Town Hall and Roland on the Marketplace
-- of Bremen, on the record of the Wikidata statement that says so.
--
-- So, for a database made before it:
-- - a near pair may be found by one outline (outline), and a curator's answer that a place does not
--   lie within another is a pair answered two (within);
-- - the source of Wikidata part-of statements (12) is seeded, the source of the records the
--   near-places pass writes when it answers a pair part of from Wikidata.
--
-- db/init/01-schema.sql declares what this file declares. The re-apply of the domain files after
-- it gives experience_lies_within its basis line and creates the functions of 08-ground.sql. The
-- table is filled by the first drain after the deploy, which pairs the whole catalogue under the
-- pairing rule's new version (PAIRING_RULE_VERSION 7, mergeProposalFinder.ts).

BEGIN;

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_found_by_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_found_by_check
    CHECK (found_by IN ('similar', 'words', 'outline', 'within'));

INSERT INTO experience_sources (id, name, description, api_endpoint, api_config, display_priority, requires_curation, kind_id, id_scheme)
VALUES (
    12,
    'Wikidata part-of statements',
    'A Wikidata statement that one place is a part of another, read by the near-places pass',
    NULL,
    '{}'::jsonb,
    12,
    false,
    NULL,
    'wikidata-statement'
)
ON CONFLICT (name) DO NOTHING;
SELECT setval('experience_sources_id_seq', GREATEST((SELECT MAX(id) FROM experience_sources), 1));

COMMIT;
