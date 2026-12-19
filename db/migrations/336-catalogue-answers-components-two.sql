-- 336-catalogue-answers-components-two.sql
--
-- The near-places pass answers two places, from the World Heritage list, to an open pair whose two
-- places are components of one site under distinct references and share no Wikidata item and no
-- part statement (#3162, ADR-0272): the sixteen rock shelters of Barranc de l'Infern, 120 pairs at
-- one rough point. Such an answer names no curator and rests on no Wikidata statement, so the check
-- that held every catalogue answer to part of with a statement admits it too. The answers
-- themselves are the next drain's: PAIRING_RULE_VERSION moves to 13. db/init/01-schema.sql
-- declares the same.
--
-- Re-runnable: the check is dropped and added again, and the comment replaced.

BEGIN;

ALTER TABLE experience_merge_proposals DROP CONSTRAINT IF EXISTS experience_merge_proposals_catalogue_check;
ALTER TABLE experience_merge_proposals ADD CONSTRAINT experience_merge_proposals_catalogue_check
    CHECK (NOT answered_by_catalogue
           OR (answered_by IS NULL AND ((answer = 'part_of' AND answer_statement IS NOT NULL)
                                        OR (answer = 'two' AND answer_statement IS NULL))));

COMMENT ON COLUMN experience_merge_proposals.answered_by_catalogue IS 'Whether the pairing pass answered this pair rather than a curator: part_of from Wikidata, from the statement in answer_statement (#1991, ADR-0150), or two, from the World Heritage list, two components of one site under distinct references (#3162, ADR-0272). answered_by is null then, as it is for a curator since deleted.';

COMMIT;
