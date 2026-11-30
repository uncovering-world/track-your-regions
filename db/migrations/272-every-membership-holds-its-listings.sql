-- 272-every-membership-holds-its-listings.sql
--
-- A membership's listing periods move to the time domain file and reach every
-- kind (#2649, ADR-0217 decision 4, ADR-0227): record_listings leaves
-- db/init/10-world-heritage.sql for db/init/05-time.sql, and the derivation of
-- source_records.source_membership from it, with the refusal of any other
-- value, now holds on every membership and every part's record in its whole,
-- not only on a kind whose list is kept outside the catalogue.
--
-- The table keeps its rows. Liverpool's, Dresden's and the Arabian Oryx
-- Sanctuary's listings came from UNESCO's delisted intake, and a held former
-- site whose inscription is already written is skipped by the run, so a drop
-- would bring Liverpool back with no listing at all. What changes here:
--
-- * the outer days become generated columns, as place_periods' are: dropped
--   and added again, which drops and re-adds the period CHECK that reads them;
-- * every former record with no listing gets one ended listing whose start is
--   not known, from what source_membership says today: the same fact the
--   column held, restated in the shape that now derives it, which ADR-0217
--   decision 4 writes for a curator's former on a record with none. This is
--   a structural backfill of a fact the database already holds, not a copy of
--   one area into another (docs/tech/model-transition.md rule 3). It is
--   'delisted' on a kind whose list is kept outside the catalogue, 'dropped'
--   elsewhere, and stated by the record's own source;
-- * the old refusal, read only on a kept-outside kind, is replaced by the
--   re-apply of 05-time.sql after this file, which creates the functions and
--   triggers again for every record.
-- * idx_source_records_reader carries source_membership beside id and
--   stands_today: a list, a count and the map now ask whether a membership is
--   listed (membershipShownSql), and without the column each probe fetched
--   the membership from the heap. Rebuilt first, before the backfill: a
--   CREATE INDEX may not meet the deferred triggers' pending events
--   (db/migrations/README.md). The partial predicate stays, since a section
--   reads a former membership through the same index.
--
-- The two past-position tables (place_past_positions,
-- place_past_position_regions) are dropped: no writer and no reader ever held
-- them. The past-trip map that reads a past position (#2653, ADR-0217
-- decision 11) creates them again with its reader.

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes
                    WHERE tablename = 'source_records' AND indexname = 'idx_source_records_reader'
                      AND indexdef LIKE '%INCLUDE (id, stands_today, source_membership)%') THEN
        DROP INDEX IF EXISTS idx_source_records_reader;
        CREATE INDEX idx_source_records_reader
            ON source_records(experience_id, kind_id) INCLUDE (id, stands_today, source_membership)
            WHERE admission <> 'refused' AND curation_state <> 'pending';
    END IF;
END $$;

DROP TRIGGER IF EXISTS trg_membership_listing_is_derived ON source_records;

ALTER TABLE record_listings DROP CONSTRAINT IF EXISTS record_listings_period;
ALTER TABLE record_listings DROP COLUMN IF EXISTS from_first, DROP COLUMN IF EXISTS until_last;
ALTER TABLE record_listings
    ADD COLUMN from_first integer GENERATED ALWAYS AS (public.date_first(from_year, from_month, from_day, from_span)) STORED,
    ADD COLUMN until_last integer GENERATED ALWAYS AS (public.date_last(until_year, until_month, until_day, until_span)) STORED;
ALTER TABLE record_listings ADD CONSTRAINT record_listings_period CHECK (period_ok(
    from_year, from_month, from_day, from_span, from_circa, ended,
    until_year, until_month, until_day, until_span, until_circa, from_first, until_last));

INSERT INTO record_listings (record_id, ordinal, ended, ending, source_id)
SELECT r.id, 1, true,
       CASE WHEN k.list_kept_outside THEN 'delisted' ELSE 'dropped' END,
       r.source_id
  FROM source_records r
  LEFT JOIN experience_kinds k ON k.id = r.kind_id
 WHERE r.source_membership = 'former'
   AND NOT EXISTS (SELECT 1 FROM record_listings l WHERE l.record_id = r.id);

DROP TABLE IF EXISTS place_past_position_regions;
DROP TABLE IF EXISTS place_past_positions;

COMMIT;
