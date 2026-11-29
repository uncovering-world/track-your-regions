-- 270-a-curator-cites-the-sources-own-page.sql
--
-- A curator who corrects a World Heritage fact from the place's card says why
-- (#2648), and one reason is new: the source's own page says otherwise. Seville's
-- page on the List gives criteria (i)(ii)(iii)(vi), where UNESCO's dataset leaves
-- (vi) out. The code joins the curation log's reason vocabulary
-- (CURATION_REASON_CODES in @tyr/shared/curationLog), which this CHECK states
-- too. db/init/01-schema.sql adds the CHECK only where it is missing, so a
-- database that holds the old one gets the new list here. Nothing is written.

BEGIN;

ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_reason_code_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_reason_code_check
    CHECK ((reason_code IN ('not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'gone', 'source-text', 'missing-from-rule', 'never-gone', 'rebuilt', 'source-page', 'other')));

COMMIT;
