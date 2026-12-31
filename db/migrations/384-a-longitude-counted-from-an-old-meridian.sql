-- 384-a-longitude-counted-from-an-old-meridian.sql
--
-- Twenty-three rock art shelters of Aldeaquemada (874-105 to 874-129) stand in the sea off Alicante: the World
-- Heritage list counts their longitudes from the meridian of Madrid (#3894, ADR-0360). The next World Heritage run
-- reads them from Greenwich and keeps here what the list gives. This file adds the two columns and moves nothing:
-- the run is what writes a source's coordinate.
--
-- Re-runnable: each column is added once, and the check is dropped and made again.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_meridian varchar(16);
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS published_longitude double precision;
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_old_meridian_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_old_meridian_check
    CHECK ((reported_meridian IS NULL) = (published_longitude IS NULL));
COMMENT ON COLUMN source_records.reported_meridian IS 'The old national meridian the list counts this line''s longitude from (ADR-0360), such as Madrid: reported_location is then the run''s reading of it from Greenwich, and published_longitude what the list gives. NULL where the list counts from Greenwich.';
COMMENT ON COLUMN source_records.published_longitude IS 'The longitude the list gives this line, where it counts it from reported_meridian (ADR-0360).';

COMMIT;
