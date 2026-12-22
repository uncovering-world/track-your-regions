-- 347-catalogue-answers-near-pairs-on-a-reading.sql
--
-- After a run, the catalogue answers two places to an open near pair Jev is sure of, whose two
-- places stand apart (#3370, ADR-0291). The checks of experience_merge_proposals admit such an
-- answer as they stand: two places, no curator, no statement. Only comments change:
-- answered_by_catalogue's, which named Wikidata and the World Heritage list as the two things a
-- catalogue answer rests on, the readings' table's, which said a reading is never applied, and its
-- asked column's, which listed fewer facts than the question's key holds.
-- db/init/01-schema.sql declares the same.
--
-- Re-runnable: a comment is replaced.

BEGIN;

COMMENT ON COLUMN experience_merge_proposals.answered_by_catalogue IS 'Whether the catalogue answered this pair rather than a curator: part_of from Wikidata, from the statement in answer_statement (#1991, ADR-0150), or two, from the World Heritage list, two components of one site under distinct references (#3162, ADR-0272), or two on a reading Jev is sure of, the two standing apart (#3370, ADR-0291). answered_by is null then, as it is for a curator since deleted.';

COMMENT ON TABLE experience_merge_suggestions IS 'Jev''s judgement of two near places with similar names (#1249, ADR-0087): one, the two are one place; two, two places; part_of, one lies within the other; null, an answer the client refused. One row per question, keyed on the two places and kept when a pass drops the proposal, each for the pair as recorded in asked and stale once the pass or a rename changes it. A suggestion to the curator, save a sure two standing apart, which the catalogue answers with (#3370, ADR-0291).';

COMMENT ON COLUMN experience_merge_suggestions.asked IS 'The pair as the question was built from it, every fact the question prints of the two places and of how they stand to each other; a judgement answers for that pair only.';

COMMIT;
