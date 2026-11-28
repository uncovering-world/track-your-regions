-- model.sql § 15, places told apart by name: the key a name matches by and the names that are the same place's or
--   apart.

-- A name as names are compared (today's name_match_key): markup dropped, lower case, accents folded, every run of
-- what is no letter or digit one space. "Bialowieza Forest" and "Białowieża Forest" fold alike. Qualified, since an index on
-- it (places_name_key) is built under the safe search_path.
CREATE OR REPLACE FUNCTION name_match_key(name text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(lower(public.immutable_unaccent(regexp_replace(name, '<[^>]*>', '', 'g'))), '[^[:alnum:]]+', ' ', 'g'))
$$;

-- The canon region a part's name reads in parentheses beside its whole's other parts (part_name_apart()): the most
-- general that holds no namesake and not every other leaf, else, for the only leaf named like the whole, the most local;
-- NULL where none tells it apart. A region whose name the part's name or the whole's holds is passed over.
CREATE OR REPLACE FUNCTION part_region_apart(part int, whole int) RETURNS text
LANGUAGE sql STABLE AS $$
  WITH site AS (SELECT name_match_key(w.name) AS k FROM places w WHERE w.id = part_region_apart.whole),
  leaves AS (
    SELECT wl.leaf_id, name_match_key(p.name) AS k
      FROM whole_leaves wl JOIN places p ON p.id = wl.leaf_id
     WHERE wl.whole_id = part_region_apart.whole AND wl.leaf_days @> (SELECT today_day())),
  me AS (
    SELECT name_match_key(p.name) AS k, name_match_key(p.name) = site.k AS like_whole
      FROM places p CROSS JOIN site WHERE p.id = part_region_apart.part),
  others AS (SELECT l.leaf_id, l.k = me.k AS namesake FROM leaves l CROSS JOIN me WHERE l.leaf_id <> part_region_apart.part),
  held AS (
    SELECT DISTINCT l.leaf_id, x.region_id, x.general, crr.name
      FROM leaves l
      JOIN place_canon pc ON pc.place_id = l.leaf_id AND pc.release_id = current_release() AND pc.listing = 'offered'
                         AND pc.by_ground AND pc.cause <> 'part'
      JOIN canon_region_releases lr ON lr.release_id = pc.release_id AND lr.region_id = pc.region_id
     CROSS JOIN LATERAL (VALUES (lr.region_id, 0), (lr.parent_region_id, 1)) x(region_id, general)
      JOIN canon_region_releases crr ON crr.release_id = pc.release_id AND crr.region_id = x.region_id),
  own AS (
    SELECT h.region_id, h.general, h.name FROM held h CROSS JOIN site CROSS JOIN me
     WHERE h.leaf_id = part_region_apart.part
       AND position(' ' || name_match_key(h.name) || ' ' IN ' ' || site.k || ' ') = 0
       AND position(' ' || name_match_key(h.name) || ' ' IN ' ' || me.k || ' ') = 0)
  SELECT coalesce(
    -- the most general region that tells it apart: no namesake in it (nor one in no region), and some other
    -- leaf outside it
    (SELECT o.name FROM own o
      WHERE NOT EXISTS (SELECT 1 FROM others n
                         WHERE n.namesake
                           AND (NOT EXISTS (SELECT 1 FROM held h WHERE h.leaf_id = n.leaf_id)
                                OR EXISTS (SELECT 1 FROM held h WHERE h.leaf_id = n.leaf_id AND h.region_id = o.region_id)))
        AND EXISTS (SELECT 1 FROM others x
                     WHERE NOT EXISTS (SELECT 1 FROM held h WHERE h.leaf_id = x.leaf_id AND h.region_id = o.region_id))
      ORDER BY o.general DESC, o.region_id LIMIT 1),
    -- the only leaf named like the whole: where it is, as locally as the canon says
    (SELECT o.name FROM own o WHERE me.like_whole AND NOT EXISTS (SELECT 1 FROM others n WHERE n.namesake)
      ORDER BY o.general, o.region_id LIMIT 1))
    FROM me
$$;

-- What a part reads as beside its whole's other parts (ADR-0210 d4, #2122, #2548): "1 of 2" over two places of one
-- name tells a traveller nothing. A part named like its whole, or like another leaf of the whole (a namesake), is told
-- apart: by its own Wikidata item's label where that reads unlike the name, the whole's and every namesake's (the
-- Belfries of Belgium and France's Flemish parts, each "Stadhuis met Belfort", read "Stadhuis van Dendermonde"), else
-- by its name (the whole's spelling where it is named like the whole) and in parentheses where it stands among the
-- canon regions its offered ground lies in, in the release readers read (place_canon: its leaves and the Stage 1 regions
-- above them): the most general that holds no namesake and not every other leaf, so a site across countries reads by
-- country ("Białowieża Forest (Poland)" beside "Białowieża Forest (Belarus)"); a part named like its whole with no
-- namesake, where every region holds the other leaves too, by the most local ("Kakadu National Park (West Arnhem)"
-- beside its two islands); else its name alone. A region whose name the part's name or the whole's holds tells
-- nothing and is passed over; no reference or other id is ever a name. A part named like no other reads as its own
-- name. Read where the part is shown with its whole, in the reader's languages (langs, as item_label() reads them).
CREATE OR REPLACE FUNCTION part_name_apart(part int, whole int, langs text[] DEFAULT '{en}') RETURNS text
LANGUAGE sql STABLE AS $$
  WITH site AS (SELECT w.name, name_match_key(w.name) AS k FROM places w WHERE w.id = part_name_apart.whole),
  leaves AS (
    SELECT wl.leaf_id, name_match_key(p.name) AS k,
           (SELECT item_label(i.value, part_name_apart.langs) FROM identifiers i
             WHERE i.place_id = wl.leaf_id AND i.scheme = 'wikidata' AND i.role = 'identifies' ORDER BY i.id LIMIT 1) AS label
      FROM whole_leaves wl JOIN places p ON p.id = wl.leaf_id
     WHERE wl.whole_id = part_name_apart.whole AND wl.leaf_days @> (SELECT today_day())),
  me AS (
    SELECT p.name, name_match_key(p.name) AS k, name_match_key(p.name) = site.k AS like_whole,
           (SELECT item_label(i.value, part_name_apart.langs) FROM identifiers i
             WHERE i.place_id = p.id AND i.scheme = 'wikidata' AND i.role = 'identifies' ORDER BY i.id LIMIT 1) AS label
      FROM places p CROSS JOIN site WHERE p.id = part_name_apart.part),
  others AS (SELECT l.leaf_id, l.label, l.k = me.k AS namesake FROM leaves l CROSS JOIN me WHERE l.leaf_id <> part_name_apart.part)
  SELECT CASE WHEN NOT me.like_whole AND NOT EXISTS (SELECT 1 FROM others n WHERE n.namesake) THEN me.name
              -- its item's label, where no namesake's reads alike
              WHEN name_match_key(me.label) NOT IN (me.k, site.k)
                   AND NOT EXISTS (SELECT 1 FROM others n WHERE n.namesake AND name_match_key(n.label) = name_match_key(me.label))
              THEN me.label
              ELSE CASE WHEN me.like_whole THEN site.name ELSE me.name END
                   || coalesce(' (' || part_region_apart(part_name_apart.part, part_name_apart.whole) || ')', '') END
    FROM me CROSS JOIN site
$$;

-- What a place reads as beside another place of the catalogue named alike (ADR-0160 d2, #1967: "place de la
-- République" in Lyon and "Place de la République" in Paris, two squares of Squares & streets): its name, and in
-- parentheses the place its subtitle says it stands in ("square in Lyon" gives Lyon), where another place standing in
-- the catalogue (offered today in a kind, or waiting, so an arrival is told apart before it is published) folds to
-- the same name, which reads the two capitalized forms alike (name_match_key()), and where the name does not say it
-- already. A name is a claim and holds no suffix: the label a source sent is the name it states, so no copy of it is
-- kept beside it. Read where a place is listed by its name.
CREATE OR REPLACE FUNCTION name_apart(place int) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN h.hint IS NOT NULL AND position(lower(h.hint) IN lower(p.name)) = 0
               AND EXISTS (SELECT 1 FROM places o JOIN memberships m ON m.place_id = o.id
                            WHERE name_match_key(o.name) = name_match_key(p.name) AND o.merged_into_id IS NULL AND o.id <> p.id
                              AND (m.offered_days @> (SELECT today_day()) OR m.state = 'waiting'))
              THEN p.name || ' (' || h.hint || ')' ELSE p.name END
    FROM places p
   CROSS JOIN LATERAL (SELECT nullif(btrim(substring(p.subtitle FROM '(?i)\min\s+([^,;()\n]+)'), ' .'), '') AS hint) h
   WHERE p.id = name_apart.place
$$;
-- the namesakes name_apart() reads, by the name as names are compared
CREATE INDEX IF NOT EXISTS places_name_key ON places (name_match_key(name)) WHERE merged_into_id IS NULL;
