-- 355-a-work-holds-the-range-it-is-dated-to.sql
--
-- A work holds the range of dates its source gives (#3354, ADR-0306): the Last Supper from 1494 to
-- 1498. The last date takes five columns beside the first, as db/init/06-works.sql declares them.
-- They are empty until the next run of the works kinds reads each work again, and until then a work
-- reads the one date it holds.
--
-- Re-runnable: the columns and the checks are added where they are missing.

BEGIN;

ALTER TABLE treasures
    ADD COLUMN IF NOT EXISTS made_until_year integer,
    ADD COLUMN IF NOT EXISTS made_until_month smallint,
    ADD COLUMN IF NOT EXISTS made_until_day smallint,
    ADD COLUMN IF NOT EXISTS made_until_span varchar(10)
        CONSTRAINT treasures_made_until_span_check CHECK (made_until_span IN ('decade', 'century', 'millennium')),
    ADD COLUMN IF NOT EXISTS made_until_circa boolean NOT NULL DEFAULT false;

ALTER TABLE treasures DROP CONSTRAINT IF EXISTS treasures_made_until_ok;
ALTER TABLE treasures ADD CONSTRAINT treasures_made_until_ok CHECK (
    approx_date_ok(made_until_year, made_until_month, made_until_day, made_until_span::text, made_until_circa)
    AND (made_until_year IS NULL OR (made_year IS NOT NULL
        AND date_first(made_year, made_month, made_day, made_span::text)
            <= date_last(made_until_year, made_until_month, made_until_day, made_until_span::text))));

COMMIT;
