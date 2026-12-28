-- The name a place goes by in its English Wikipedia article (#3476): "Sagrada Família" for the Basilica and
-- Expiatory Church of the Holy Family. A second name, for the search and for a curator who chooses a name; the
-- shown name is never taken from it.

-- The article's title, percent-decoded, without the bracket Wikipedia tells two articles of one title apart by:
-- "St John's Cathedral" of St_John%27s_Cathedral_(Limerick). The bracket stays where only words any place could
-- carry are left without it: "Old Town (Prague)". Null for another language's article and for any other address.
-- Class (e): the search reads it through the column and the trigram index below, which need the value inside the
-- database. A change of the rule here does not reach the values already stored: drop the column in a migration.
CREATE OR REPLACE FUNCTION english_article_name(url text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  WITH address AS (
    SELECT substring(url FROM '^https?://en\.wikipedia\.org/wiki/([^?#]+)') AS path
  ), readable AS (
    -- Only well-formed UTF-8 is decoded: a broken address names nothing, and must not fail the row's write.
    SELECT path FROM address
     WHERE path ~* ('^([^%]|%(0[1-9a-f]|[1-7][0-9a-f])|%(c[2-9a-f]|d[0-9a-f])%[89ab][0-9a-f]'
                 || '|%(e0%[ab]|e[1-9a-cef]%[89ab]|ed%[89])[0-9a-f]%[89ab][0-9a-f]'
                 || '|%(f0%[9ab]|f[1-3]%[89ab]|f4%8)[0-9a-f](%[89ab][0-9a-f]){2})+$')
  ), whole AS (
    SELECT (SELECT btrim(replace(convert_from(string_agg(
                     CASE WHEN piece[1] ~ '^%[0-9A-Fa-f]{2}$' THEN decode(substr(piece[1], 2), 'hex')
                          ELSE convert_to(piece[1], 'UTF8') END, ''::bytea ORDER BY n), 'UTF8'), '_', ' '))
              FROM regexp_matches(path, '%[0-9A-Fa-f]{2}|[^%]+', 'g') WITH ORDINALITY AS pieces(piece, n)) AS title
      FROM readable
  ), cut AS (
    SELECT title, regexp_replace(title, '\s*\([^()]*\)$', '') AS bare FROM whole
  )
  SELECT CASE WHEN EXISTS (
                SELECT 1 FROM regexp_split_to_table(lower(bare), '[^[:alnum:]]+') AS word
                 WHERE word <> '' AND word <> ALL (ARRAY[
                   'the', 'of', 'and', 'a', 'in', 'on', 'at',
                   'church', 'cathedral', 'basilica', 'mosque', 'temple', 'museum', 'monument', 'memorial', 'statue',
                   'palace', 'castle', 'tower', 'bridge', 'square', 'park', 'garden', 'gardens', 'house', 'monastery',
                   'abbey', 'convent', 'synagogue', 'shrine', 'fort', 'fortress', 'building', 'street', 'avenue', 'road',
                   'hall', 'chapel', 'gate', 'arch', 'theatre', 'theater', 'fountain', 'wall', 'walls', 'pagoda', 'plaza',
                   'city', 'town', 'village', 'citadel', 'market', 'library', 'station', 'lighthouse', 'clock',
                   'old', 'new', 'grand', 'great', 'big', 'little', 'central', 'main', 'upper', 'lower', 'middle',
                   'north', 'south', 'east', 'west', 'white', 'black', 'red', 'green', 'blue', 'stone',
                   'roman', 'greek', 'ancient', 'royal', 'national', 'state', 'war']))
              THEN bare ELSE title END
    FROM cut;
$$;

-- Stored, since the search reads it several times for each row that matches: worked out there, "castle" took 41 ms
-- over 16,000 places against 3.5 ms.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS article_name text
  GENERATED ALWAYS AS (english_article_name(metadata ->> 'wikipediaUrl')) STORED;

-- What the search matches a second name by, beside idx_experiences_name_trgm.
CREATE INDEX IF NOT EXISTS idx_experiences_article_name_trgm ON experiences USING GIN (article_name gin_trgm_ops);
