-- A kind of place has no colour on a traveller's map (ADR-0314), so the comment on its table no longer says it
-- has one. Only the comment changes; no row is read or written.
BEGIN;
SET LOCAL lock_timeout = '10s';
COMMENT ON TABLE experience_kinds IS 'A kind of place a traveller browses by (ADR-0045 decision 1): its own list and count. Filled by one or more sources (experience_sources); a place''s membership in it is a row of source_records.';
COMMIT;
