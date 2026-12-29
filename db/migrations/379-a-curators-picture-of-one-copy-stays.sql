-- 379-a-curators-picture-of-one-copy-stays.sql
--
-- A curator may choose the picture of one museum's own copy of a print, or say that it has none (#3823): the
-- MAK's *Great Wave*, for which Wikidata has no picture. The museum's link says that a curator chose, and a run
-- of Art Museums leaves such a link as it is. No link starts so.
--
-- Re-runnable: the column is added only where it is missing, and the check is made anew.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS copy_curated boolean NOT NULL DEFAULT false;
ALTER TABLE experience_treasures DROP CONSTRAINT IF EXISTS experience_treasures_copy_check;
ALTER TABLE experience_treasures ADD CONSTRAINT experience_treasures_copy_check CHECK (
    (holds_copy OR (copy_item IS NULL AND copy_image_url IS NULL AND NOT copy_curated))
    AND (copy_image_url IS NOT NULL OR copy_image_credit IS NULL)
    AND copy_item ~ '^Q[1-9][0-9]*$');

COMMIT;
