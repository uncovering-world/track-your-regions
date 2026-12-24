-- 365-a-maker-held-by-attribution-is-marked.sql
--
-- A maker named by attribution alone is marked (#3377, ADR-0320): Francisco Goya for the Prado's
-- Colossus. A place's maker takes a flag, a work the names of its makers that are in doubt, and the
-- gate a reason a mark passes by, as db/init/07-makers.sql, 06-works.sql and 02-gate.sql declare them.
-- Nobody is marked until the next run of each kind reads its makers again.
--
-- Re-runnable: the columns are added where they are missing, and the checks are replaced.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE experience_makers ADD COLUMN IF NOT EXISTS attributed boolean NOT NULL DEFAULT false;

ALTER TABLE treasures ADD COLUMN IF NOT EXISTS attributed_artists varchar(500)[] NOT NULL DEFAULT '{}';
ALTER TABLE treasures DROP CONSTRAINT IF EXISTS treasures_attributed_artists_named;
ALTER TABLE treasures ADD CONSTRAINT treasures_attributed_artists_named CHECK (attributed_artists <@ artists);

ALTER TABLE experience_sync_change_fields DROP CONSTRAINT IF EXISTS experience_sync_change_fields_passed_as_check;
ALTER TABLE experience_sync_change_fields ADD CONSTRAINT experience_sync_change_fields_passed_as_check CHECK (passed_as IN (
    'qualifier', 'same-file-credit', 'remeasured', 'own-item', 'first-subtitle', 'type-outside-vocabulary',
    'type-within-vocabulary', 'unseen', 'typography', 'short-move', 'first-date', 'first-makers', 'named-object',
    'first-name', 'first-article', 'unstated-maker', 'first-commemorates', 'commemorates-checked', 'maker-attribution'));

COMMIT;
