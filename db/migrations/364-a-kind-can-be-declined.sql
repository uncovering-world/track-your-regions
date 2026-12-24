-- A kind of the survey register can be one the product decided not to have
-- (ADR-0319): ordinary restaurants and ordinary shopping centres stay on the
-- regions' lists, and no reader of the planned kinds is offered them.
BEGIN;

ALTER TABLE coverage_kinds DROP CONSTRAINT IF EXISTS coverage_kinds_status_check;
ALTER TABLE coverage_kinds
    ADD CONSTRAINT coverage_kinds_status_check CHECK (status IN ('live', 'proposed', 'declined'));

COMMIT;
