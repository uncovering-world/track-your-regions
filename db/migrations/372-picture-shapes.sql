-- 372-picture-shapes.sql
--
-- How wide and how high the catalogue's pictures are (#3700), so that a list lays out its rows before a picture has
-- loaded and cuts none. db/init/26-picture-shapes.sql declares the same table. This fills it once from our copy of
-- the Commons files; a picture the copy does not hold gets its shape when a run next asks who took it.
--
-- Re-runnable: the table is created where it is missing, and a shape it holds is kept. A database without the copy,
-- or with an empty one, gets an empty table.

BEGIN;

SET LOCAL lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS picture_shapes (
    image_url text NOT NULL CONSTRAINT picture_shapes_pkey PRIMARY KEY,
    width     integer NOT NULL CONSTRAINT picture_shapes_width_check CHECK (width > 0),
    height    integer NOT NULL CONSTRAINT picture_shapes_height_check CHECK (height > 0)
);

-- Class (c): a set read over every picture of the catalogue at once, gone with the session.
-- A file's name as an address spells it, read the way commonsFileName and canonicalFileName do
-- (backend/src/services/sync/imageCredit.ts): Hotel%20Ambos_Mundos.jpg is "Hotel Ambos Mundos.jpg".
CREATE FUNCTION pg_temp.file_title(spelled text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(left(title, 1)) || substr(title, 2)
    FROM (SELECT replace(convert_from(string_agg(
                   CASE WHEN piece[1] IS NOT NULL THEN decode(piece[1], 'hex') ELSE convert_to(piece[2], 'UTF8') END,
                   ''::bytea ORDER BY at), 'UTF8'), '_', ' ') AS title
            FROM regexp_matches(spelled, '%([0-9A-Fa-f]{2})|([^%]+)', 'g') WITH ORDINALITY AS pieces(piece, at)) read
$$;

DO $$
BEGIN
  IF to_regclass('workbench.commons_files') IS NULL THEN RETURN; END IF;
  INSERT INTO picture_shapes (image_url, width, height)
  SELECT shown.image_url, file.width, file.height
    FROM (SELECT image_url FROM experiences UNION SELECT image_url FROM treasures) shown
    JOIN workbench.commons_files file
      ON file.title = pg_temp.file_title(split_part(split_part(shown.image_url, '/Special:FilePath/', 2), '?', 1))
   WHERE shown.image_url ~ '^https?://commons\.wikimedia\.org/wiki/Special:FilePath/.'
     AND file.width > 0 AND file.height > 0
  ON CONFLICT (image_url) DO NOTHING;
END $$;

COMMIT;
