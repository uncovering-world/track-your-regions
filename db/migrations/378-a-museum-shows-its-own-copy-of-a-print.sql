-- 378-a-museum-shows-its-own-copy-of-a-print.sql
--
-- A print or a cast is one work held by several museums, and each may show the picture of its own copy (#1733):
-- the Rijksmuseum its own Great Wave, the MAK the one every museum shares. So a museum's link to a work says
-- whether it holds one copy of several, that copy's item and its picture, as db/init/06-works.sql declares it.
-- Every link starts with none, and the next Art Museums run fills them.
--
-- Re-runnable: each column is added only where it is missing, and the check is made anew.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE experience_treasures
    ADD COLUMN IF NOT EXISTS holds_copy boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS copy_item varchar(20),
    ADD COLUMN IF NOT EXISTS copy_image_url varchar(1000),
    ADD COLUMN IF NOT EXISTS copy_image_credit jsonb;
ALTER TABLE experience_treasures DROP CONSTRAINT IF EXISTS experience_treasures_copy_check;
ALTER TABLE experience_treasures ADD CONSTRAINT experience_treasures_copy_check CHECK (
    (holds_copy OR (copy_item IS NULL AND copy_image_url IS NULL))
    AND (copy_image_url IS NOT NULL OR copy_image_credit IS NULL)
    AND copy_item ~ '^Q[1-9][0-9]*$');

COMMIT;
