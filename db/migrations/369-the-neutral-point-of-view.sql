-- The unused kind `canon` of a point of view is the neutral view's (#3395, ADR-0292): "canon" names only the
-- travel canon. No row of that kind exists, since the registry holds GADM's reading alone; one that does is
-- carried over. db/init/13-countries.sql, applied after this file, makes the index points_of_view_one_neutral.
BEGIN;
SET LOCAL lock_timeout = '10s';
DROP INDEX IF EXISTS points_of_view_one_canon;
ALTER TABLE points_of_view DROP CONSTRAINT IF EXISTS points_of_view_kind_check;
UPDATE points_of_view SET kind = 'neutral' WHERE kind = 'canon';
ALTER TABLE points_of_view ADD CONSTRAINT points_of_view_kind_check CHECK (kind IN ('neutral', 'party', 'provider'));
COMMIT;
