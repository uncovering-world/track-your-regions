-- 283-a-works-article-carries-its-language.sql
--
-- A work's Wikipedia link is the article the works run chose and stored, in the language it is
-- written in (#2717): English where the work has one, else the language of its museum's country,
-- else the article read most. Every screen reads that one stored address, and none falls back to
-- Wikidata's redirect to an English article that may not exist, so whether a run has read the
-- work yet answers nothing any more. This file drops the column that said so.

BEGIN;

ALTER TABLE treasures DROP COLUMN IF EXISTS wikipedia_read_at;

COMMIT;
