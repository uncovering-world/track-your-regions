-- A place's ground (#2652, ADR-0218, ADR-0232, ADR-0227): what a place is on the ground, the
-- coordinate it holds, and the pin, box and zoom every reader of where it is reads. The Uffizi is a
-- point a traveller goes to; Naqsh-e Jahan Square an area a traveller is inside; the Øresund Bridge
-- a line a traveller is on, 8 km of it; the Struve Geodetic Arc none, a record met at its 34
-- stations. The coordinate is a claim (a source's, or a curator's); the pin is derived from what the
-- place holds and is never claimed. One trigger, place_ground(), settles the shape, the coordinate,
-- the pin, the box and the zoom on every write of any of them, and nothing else writes the last
-- three. The columns live on experiences, which every area shares; no table is created here.

-- What the record is on the ground (ADR-0218 decision 1): point, area, line or none. Having parts is
-- a second fact (experience_parts): Seville's World Heritage site is none and is its cathedral, its
-- Alcázar and its Archivo de Indias.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS shape varchar(5) NOT NULL DEFAULT 'point'
    CHECK (shape IN ('point', 'area', 'line', 'none'));
COMMENT ON COLUMN experiences.shape IS 'What the record is on the ground (ADR-0218): point, area, line or none (met at its parts: a serial World Heritage site, a work cast more than once). Settled by place_ground() on every write, by default_shape() unless a curator pinned it (shape_pinned_at); a serial World Heritage site and a work cast more than once are none whatever is pinned.';

-- The shape holds the coordinate: a point has one, a record of shape none has none, and an area or
-- a line has one or the outline or line that stands for it. ELSE false: a shape this does not name
-- holds nothing.
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_shape_holds;
ALTER TABLE experiences ADD CONSTRAINT experiences_shape_holds
    CHECK (CASE shape
        WHEN 'point' THEN location IS NOT NULL
        WHEN 'area'  THEN location IS NOT NULL OR boundary IS NOT NULL
        WHEN 'line'  THEN location IS NOT NULL OR path IS NOT NULL
        WHEN 'none'  THEN location IS NULL
        ELSE false
    END);

-- Who pinned the shape, and when (ADR-0218 decision 3): a curator's shape stands over every default
-- but a serial World Heritage site's. shape_pinned_at says that one did, NULL that the default rule
-- decides; shape_pinned_by says only who, and is NULL once their account is deleted.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS shape_pinned_at timestamp with time zone;
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS shape_pinned_by integer;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_shape_pin_is_a_pair;
ALTER TABLE experiences ADD CONSTRAINT experiences_shape_pin_is_a_pair
    CHECK (shape_pinned_by IS NULL OR shape_pinned_at IS NOT NULL);
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_shape_pinned_by_fkey;
ALTER TABLE experiences ADD CONSTRAINT experiences_shape_pinned_by_fkey
    FOREIGN KEY (shape_pinned_by) REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_experiences_shape_pinned_by ON experiences USING btree (shape_pinned_by)
    WHERE (shape_pinned_by IS NOT NULL);

-- A class object (the khachkar, ADR-0218 decision 9) is a record of shape none.
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_class_item_ok;
ALTER TABLE experiences ADD CONSTRAINT experiences_class_item_ok
    CHECK (class_item IS NULL OR (class_item ~ '^Q[1-9][0-9]*$' AND shape = 'none'));

-- Where a marker, the heat map, crowding, a distance and a fly-to stand (ADR-0218 decision 5): the
-- coordinate where the place holds one; else a point on the surface of an area's own outline, or the
-- point of a line's own line nearest its middle (the Øresund Bridge's deck, mid-strait); none on a
-- record of shape none. Written by place_ground() alone, on every write of what it is read from.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS pin geometry(Point,4326);
COMMENT ON COLUMN experiences.pin IS 'Where the place is for a reader (ADR-0218 decision 5): its coordinate, else a point on its own outline or line; NULL on a record of shape none. Derived by place_ground() and never claimed; read through hasPinSql (backend/src/db/readerPredicates.ts).';
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_pin_follows_shape;
ALTER TABLE experiences ADD CONSTRAINT experiences_pin_follows_shape CHECK ((shape = 'none') = (pin IS NULL));
-- No place stands at 0°, 0° (#2766). Null Island, in the Gulf of Guinea, is where a coordinate read
-- from nothing lands, a missing value taken for the number 0, and no place a traveller goes to. The
-- pin is the coordinate wherever the place holds one, so this refuses both; a writer that sends one
-- fails its write rather than drawing the place there. Its names carry their schema for a restore
-- under an empty search_path.
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_pin_off_null_island;
ALTER TABLE experiences ADD CONSTRAINT experiences_pin_off_null_island
    CHECK (pin IS NULL OR public.ST_X(pin) <> 0 OR public.ST_Y(pin) <> 0);
CREATE INDEX IF NOT EXISTS idx_experiences_pin ON experiences USING gist (pin) WHERE (pin IS NOT NULL);

-- The box an area or a line is framed by, [west, south, east, north] with west > east across the
-- antimeridian (geometry_focus()), and the zoom from which it reads on screen: set exactly where the
-- place traded its coordinate for its own outline or line, NULL everywhere else. A serial object holds
-- neither: it has no ground of its own, and each of its parts is drawn as its own (ADR-0242).
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS extent double precision[];
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS shape_min_zoom smallint;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_extent_ok;
ALTER TABLE experiences ADD CONSTRAINT experiences_extent_ok CHECK (extent IS NULL OR array_length(extent, 1) = 4);
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_min_zoom_ok;
ALTER TABLE experiences ADD CONSTRAINT experiences_min_zoom_ok
    CHECK ((shape_min_zoom IS NULL OR shape_min_zoom BETWEEN 0 AND 22)
           AND (extent IS NOT NULL OR shape_min_zoom IS NULL));

-- A curator's coordinate the place gave up (ADR-0218 decision 5), to an outline or a line of its own
-- or as a record of shape none: kept here while the claim stays in curated_fields, and the first
-- point the place takes back when that goes. A curator who moved the Øresund Bridge's point onto its
-- deck gets that point back. So is the point no source gives, where a curator's outline replaces it
-- (ADR-0354 decision 5): that of The Burghers of Calais at Stanford University is held nowhere else.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS claimed_location geometry(Point,4326);
COMMENT ON COLUMN experiences.claimed_location IS 'A coordinate the place gave up that no source would give back: a curator''s (ADR-0218 decision 5), given up to its own outline or line, or as a record of shape none, or one no source holds, given up to a curator''s outline (ADR-0354 decision 5). Taken back first when that goes, and dropped once no curator claims it and a source gives a point. Written by place_ground() alone.';
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_claimed_location_held;
ALTER TABLE experiences ADD CONSTRAINT experiences_claimed_location_held CHECK (claimed_location IS NULL OR location IS NULL);

CREATE INDEX IF NOT EXISTS idx_experiences_shown_by_parts ON experiences USING btree (id) WHERE ((shape)::text = 'none'::text);
CREATE INDEX IF NOT EXISTS idx_experiences_area_outline ON experiences USING gist (boundary)
    WHERE (((shape)::text = 'area'::text) AND (boundary IS NOT NULL) AND (merged_into_id IS NULL));

-- Class (c): geometry. Whether a line is the place's own: it passes within 5 km of the place's point
-- (ADR-0218 decision 6), the reach writeLines gathers a bridge's line in (db/pathWriter.ts,
-- ADR-0212). The Øresund Bridge's deck passes 4 m from its point; a namesake canal in another
-- country does not. outline_reaches_place() in 01-schema.sql is the outline's test, at 1 km.
CREATE OR REPLACE FUNCTION line_reaches_place(line geometry, point geometry) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT ST_DWithin(line::geography, point::geography, 5000)
$$;

-- Class (c): geometry. The first zoom at which a box's longer side reaches 16 CSS pixels on 512-pixel
-- tiles, in Web Mercator: Naqsh-e Jahan Square, 560 m long, reads from zoom 11 and is a pin below
-- it. A west > east box crosses the antimeridian. NULL with no box.
CREATE OR REPLACE FUNCTION extent_min_zoom(box double precision[]) RETURNS smallint
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  dlon double precision;
  dy   double precision;
  side double precision;
BEGIN
  IF box IS NULL THEN
    RETURN NULL;
  END IF;
  dlon := CASE WHEN box[1] > box[3] THEN box[3] + 360 - box[1] ELSE box[3] - box[1] END;
  dy := ln(tan(pi() / 4 + radians(LEAST(GREATEST(box[4], -85.05112878), 85.05112878)) / 2))
      - ln(tan(pi() / 4 + radians(LEAST(GREATEST(box[2], -85.05112878), 85.05112878)) / 2));
  -- the longer side, as a share of the world's width
  side := GREATEST(dlon / 360, dy / (2 * pi()));
  IF side <= 0 THEN
    RETURN 22::smallint;
  END IF;
  -- 512 * 2^z * side >= 16, so z >= log2(1 / (32 * side))
  RETURN LEAST(22, GREATEST(0, ceil(ln(1 / (32 * side)) / ln(2))))::smallint;
END;
$$;

-- Class (c): geometry. Whether the parts of a place stand more than 1 km apart (ADR-0218 decision 3,
-- ADR-0210 decision 1), measured on the parts' pins, a part merged away or gone left out.
--
-- Exact without measuring every two pins: each pin's reach is its distance from one of them, the
-- origin. Two pins are never farther apart than their reaches added up, so only a pair whose reaches
-- add up to 1 km is measured, and of every such pair at least one pin reaches half of it. The origin
-- is the pin nearest the pins' centre (ties by the part's id), so an outlier is never the origin: a
-- gatehouse 700 m from 757 parcels would put every parcel past half the rule from it, and every pair
-- would be measured. The bounds keep a millimetre to spare, so a pair the rounding of a reach could
-- hide is measured.
CREATE OR REPLACE FUNCTION parts_lie_apart(place integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  WITH standing AS MATERIALIZED (
    SELECT pe.id, pe.pin::geography AS point
      FROM experience_parts p JOIN experiences pe ON pe.id = p.part_id
     WHERE p.whole_id = place AND pe.pin IS NOT NULL AND pe.merged_into_id IS NULL AND NOT pe.gone
  ),
  centre AS MATERIALIZED (
    SELECT ST_Centroid(ST_Collect(point::geometry)::geography) AS point FROM standing
  ),
  origin AS MATERIALIZED (
    SELECT s.point FROM standing s, centre c ORDER BY ST_Distance(s.point, c.point), s.id LIMIT 1
  ),
  measured AS MATERIALIZED (
    SELECT s.point, ST_Distance(s.point, origin.point) AS reach FROM standing s, origin
  )
  SELECT EXISTS (
    SELECT 1 FROM measured a JOIN measured b ON a.reach + b.reach >= 999.999
     WHERE a.reach >= 499.9995 AND NOT ST_DWithin(a.point, b.point, 1000))
$$;

-- Class (c): geometry. Whether an outline covers more than three times the area its property was
-- inscribed with: then it is most likely a protected area, an island or the grounds around the property,
-- which is never the place's outline (ADR-0218 decision 6). Lumbini's outline holds 761 ha of a 2 ha
-- property. False where no area was inscribed. The one statement of the test: the check
-- outline-over-the-inscribed-area and the area rule (outline_over_its_property()) both ask it.
CREATE OR REPLACE FUNCTION outline_over_the_property(outline geometry, inscribed_ha numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT inscribed_ha IS NOT NULL AND ST_Area(outline::geography) / 10000 > 3 * inscribed_ha
$$;

-- Class (b): the input the area rule reads of a World Heritage site (ADR-0239): whether an outline
-- of the place covers more than three times what one of its World Heritage records was inscribed
-- with, as the check outline-over-the-inscribed-area asks of every view. PL/pgSQL, so the
-- inscriptions of 10-world-heritage.sql, loaded after this file, are read when it runs.
CREATE OR REPLACE FUNCTION outline_over_its_property(place integer, outline geometry) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM source_records r JOIN record_heritage_inscriptions i ON i.record_id = r.id
     WHERE r.experience_id = place AND r.source_id = 1 AND r.kind_id IS NOT NULL
       AND outline_over_the_property(outline, i.area_ha));
END;
$$;

-- One outline_makes_an_area(), not a second beside it with the arguments it had.
DROP FUNCTION IF EXISTS outline_makes_an_area(integer, geometry, geometry);

-- Class (b): whether the outline a place holds makes it an area by default (ADR-0239): its own
-- outline, holding its point or within 1 km of it (outline_reaches_place(), as the check
-- outline-away-from-its-place asks), of 1 ha or more, and not a buffer zone or a park around a World
-- Heritage property (outline_over_its_property()). The Palaces and Parks of Potsdam hold 644 ha; a
-- parish church's 0.1 ha footprint, Cologne Cathedral's 0.8 ha and Skara Brae's 0.2 ha stay drawings
-- on a pin. `point` is the place's coordinate, else its reference point; with none to test by, or
-- under a curator's claim on the outline (`claimed`, ADR-0354), the outline is its own at any distance,
-- as ground_is_own() has it.
CREATE OR REPLACE FUNCTION outline_makes_an_area(place integer, outline geometry, point geometry, claimed boolean) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF outline IS NULL OR ST_Area(outline::geography) < 10000 THEN
    RETURN false;
  END IF;
  IF NOT claimed AND point IS NOT NULL AND NOT outline_reaches_place(outline, point) THEN
    RETURN false;
  END IF;
  RETURN NOT outline_over_its_property(place, outline);
END;
$$;

-- One default_shape() and one shape_rule(): CREATE OR REPLACE with other arguments would leave a second beside it.
DROP FUNCTION IF EXISTS default_shape(integer, geometry, text, boolean);
DROP FUNCTION IF EXISTS default_shape(integer, geometry, geometry, geometry, text, boolean);
DROP FUNCTION IF EXISTS shape_rule(integer, geometry, geometry, geometry, text, boolean);

-- Class (b): what the place's kinds say of its type, a line over an area over a point (ADR-0218
-- decision 3, ADR-0232 decision 1): a street or a promenade is a line (Nevsky Prospect); a bridge, a
-- tunnel, a dam or an aqueduct is a line where its own line spans 1 km or more end to end, never its
-- summed length (the Øresund Bridge spans 8,335 m; Charles Bridge, 503 m, is a point drawn with its
-- line); a square is an area (Palace Square). NULL where no type decides.
CREATE OR REPLACE FUNCTION kinds_shape(place integer, line geometry) RETURNS text
LANGUAGE sql STABLE AS $$
  WITH said AS (
    SELECT coalesce(array_agg(r.type) FILTER (WHERE r.type IS NOT NULL), '{}')::text[] AS types
      FROM source_records r WHERE r.experience_id = place AND r.kind_id IS NOT NULL
  )
  SELECT CASE
    WHEN said.types && ARRAY['street', 'promenade'] THEN 'line'
    WHEN said.types && ARRAY['bridge', 'tunnel', 'dam', 'aqueduct'] AND line IS NOT NULL
         AND ST_Length(ST_LongestLine(line, line)::geography) >= 1000 THEN 'line'
    WHEN said.types && ARRAY['square'] THEN 'area' END
    FROM said
$$;

-- Class (c): the shape a rule of shape_rule() gives on its own: none for listed components and
-- casts, the curator's stated shape, the kinds' shape, a line, an area, a point where no rule
-- decided. Not asked of the parts, whose shape is where they lie (parts_shape()).
CREATE OR REPLACE FUNCTION ruled_shape(rule text, stated text, by_type text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE rule
    WHEN 'components' THEN 'none' WHEN 'casts' THEN 'none' WHEN 'curator' THEN stated
    WHEN 'kinds' THEN by_type WHEN 'line' THEN 'line' WHEN 'outline' THEN 'area'
    ELSE 'point' END
$$;

-- Class (c): geometry. The shape a place's parts give it: none where they lie more than 1 km apart
-- (parts_lie_apart()), an area otherwise.
CREATE OR REPLACE FUNCTION parts_shape(place integer) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN parts_lie_apart(place) THEN 'none' ELSE 'area' END
$$;

-- Class (b): the shape place_ground() keeps and the rule that gave it (ADR-0218 decision 3, ADR-0232
-- decision 1, ADR-0239, ADR-0255), a function of what the place holds as it stands and never of what
-- it held before: its records, parts, outline and line give the same shape in whatever order they
-- arrived. In this order. A place with components and a World Heritage record is none, whatever a curator
-- pinned: a serial site is its components (Würzburg's two, 159 m apart). A part a Wikidata statement
-- or a curator claims does not make it one: the Town Hall and Roland on the Marketplace of Bremen,
-- which holds the Roland as a part, is still the marketplace (#2125). Its components are its own
-- parts by its own list's lines, never a component of another site at the foot of a part it claims,
-- which whole_counted_expected() (09-placement.sql) walks from any site in a whole's line for its count,
-- as Oshino Hakkai inside Fujisan counts Fujisan's ponds: the list inscribed the Old Town of
-- Regensburg with Stadtamhof as one property, and a part claimed in it that is the Danube Limes'
-- legionary fortress there does not make the old town that fortress. So is a work cast more than once, a
-- whole of its casts (parts of the reason copy, ADR-0232 decision 4), however few and however near:
-- the Gates of Hell, whose one cast the catalogue holds stands at Heimplatz, is no area around it. A
-- pinned shape stands over every other rule. Otherwise what the place's kinds say of its type, a line over an area over a point: a street
-- or a promenade is a line (Nevsky Prospect); a bridge, a tunnel, a dam or an aqueduct is a line where
-- its own line spans 1 km or more end to end, never its summed length (the Øresund Bridge spans
-- 8,335 m; Charles Bridge, 503 m, is a point drawn with its line); a square is an area (Palace
-- Square). Then a place with parts that holds a line of its own, passing within 5 km of its point or
-- held where it has none (line_reaches_place()), is a line: the Canal du Midi with its sections,
-- whichever arrived first. Then the outline: a place holding an outline of its own of 1 ha or more is
-- an area (outline_makes_an_area(): the Palaces and Parks of Potsdam, Pompeii's amphitheatre, Museum
-- Island with its museums). Then the parts: a place with parts is none where they lie more than 1 km
-- apart and an area otherwise, so a whole of points that gains a part 44 km off is none and an area
-- again once the part goes. Every other place is a point. `decided_by` names the rule, as the card
-- reads it: components, casts, curator, kinds, line, outline or parts, and kinds where no rule
-- decided. The type words are the type vocabularies of @tyr/shared/placeTypes. `outline` and `line`
-- are what the write holds, which may be new; `point` is the place's coordinate, else its reference
-- point; `claims` are the place's claims, whose 'boundary' makes the outline its own at any distance.
CREATE OR REPLACE FUNCTION shape_rule(place integer, outline geometry, line geometry, point geometry,
                                      stated text, pinned boolean, claims varchar[],
                                      OUT shape text, OUT decided_by text)
LANGUAGE sql STABLE AS $$
  WITH made AS MATERIALIZED (
    SELECT count(*) > 0 AS of_parts, coalesce(bool_or(p.reason = 'copy'), false) AS copies,
           coalesce(bool_or(p.reason = 'component'), false)
             AND EXISTS (SELECT 1 FROM source_records r
                          WHERE r.experience_id = place AND r.kind_id IS NOT NULL AND r.source_id = 1) AS listed
      FROM experience_parts p WHERE p.whole_id = place
  ),
  typed AS MATERIALIZED (SELECT kinds_shape(place, line) AS by_type),
  ruled AS (
    SELECT CASE
      WHEN made.listed THEN 'components'
      WHEN made.copies THEN 'casts'
      WHEN pinned THEN 'curator'
      WHEN typed.by_type IS NOT NULL THEN 'kinds'
      WHEN made.of_parts AND line_reaches_place(line, coalesce(point, ST_StartPoint(ST_GeometryN(line, 1)))) THEN 'line'
      WHEN outline_makes_an_area(place, outline, point, 'boundary' = ANY (claims)) THEN 'outline'
      WHEN made.of_parts THEN 'parts' END AS rule
      FROM made, typed
  )
  SELECT CASE WHEN ruled.rule = 'parts' THEN parts_shape(place) ELSE ruled_shape(ruled.rule, stated, typed.by_type) END,
         coalesce(ruled.rule, 'kinds')
    FROM ruled, typed
$$;

-- Class (b): the shape shape_rule() gives, which place_ground(), settle_place_shapes() and the
-- catalogue check whole-shape-drift compare a place's shape with.
CREATE OR REPLACE FUNCTION default_shape(place integer, outline geometry, line geometry, point geometry,
                                         stated text, pinned boolean, claims varchar[]) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT r.shape FROM shape_rule(place, outline, line, point, stated, pinned, claims) r
$$;

-- Class (b): the outline a part of a serial site holds of its own (ADR-0242 decision 2), read on its
-- record in its whole, the objects it was read from, and whether those name the part by two ids, its
-- component's reference or its site's number and its own Wikidata item (tier 1, named; ADR-0286). A
-- named outline comes first, then the first whole's, where the part is a part of two. NULL where none
-- is held, or where the one held is a curator's kept outline the layer no longer reads (missing_since):
-- it names the part no longer; or where a curator removed or replaced the part's outline (ADR-0354):
-- the part does not stand on ground a curator said is not its own.
-- PL/pgSQL, so record_geometries, made further down this file, is read at call time.
CREATE OR REPLACE FUNCTION part_own_outline(place integer, OUT outline geometry, OUT named boolean,
                                            OUT objects text[])
LANGUAGE plpgsql STABLE AS $$
BEGIN
  SELECT g.geom, coalesce(g.tag_read LIKE 'ref:whc=% wikidata=%', false), g.object_refs
    INTO outline, named, objects
    FROM source_records r JOIN record_geometries g ON g.record_id = r.id AND g.role = 'outline'
   WHERE r.experience_id = place AND r.source_id = 10 AND r.whole_id <> place AND g.missing_since IS NULL
     AND NOT EXISTS (SELECT 1 FROM experiences e WHERE e.id = place AND 'boundary' = ANY (e.curated_fields)
                        AND e.boundary_view_id IS DISTINCT FROM g.id)
   ORDER BY coalesce(g.tag_read LIKE 'ref:whc=% wikidata=%', false) DESC, r.whole_id
   LIMIT 1;
END;
$$;

-- Class (b): where a part of a serial site stands (ADR-0242 decision 3, ADR-0244), the one rule both
-- writers of its coordinate read: the follower of the site's list (partFollowsSql) and the derivation
-- of a part in a kind (shown_reading(), db/init/17-shown-values.sql). here is the point it stands at
-- otherwise, the list's point or the first of its sources' in their order; seen is the next source's,
-- as a kind's record on a church's walls beside the list's point. A part with no outline of its own stands here. One with
-- an outline stands here where that lies on it, else at seen where that does (within 10 m,
-- LOCATION_UNCHANGED_METERS of @tyr/shared/moves: a nearer point is no move); else on it, at a point on
-- the surface of its piece nearest those points (on_outline), where the object names the part by
-- both ids, at any distance, or where it lies within 500 m of one of those points: Nereditsa's church
-- stands on its walls, 985 m from the list's point and 17 m from its Places of worship record's. Past
-- that only one id names the object, and the part stays here: far, a question for a person (the
-- check part-outline-held), with both points and the distance between them (metres). Susan-ri Tomb,
-- which OpenStreetMap tags with its component's reference alone, lies 981 m from the list's point.
-- A curator's coordinate is asked before this, by each writer.
CREATE OR REPLACE FUNCTION part_stands_at(place integer, here geometry, seen geometry,
                                          OUT point geometry, OUT stands boolean, OUT far boolean,
                                          OUT on_outline geometry, OUT metres double precision,
                                          OUT objects text[])
LANGUAGE sql STABLE AS $$
  WITH own AS (
    SELECT o.outline, o.named, o.objects,
           least(ST_Distance(o.outline::geography, here::geography),
                 ST_Distance(o.outline::geography, seen::geography)) AS nearest,
           ST_DWithin(o.outline::geography, here::geography, 10) AS here_on,
           ST_DWithin(o.outline::geography, seen::geography, 10) AS seen_on,
           (SELECT ST_PointOnSurface(piece.geom) FROM ST_Dump(o.outline) piece
             ORDER BY least(ST_Distance(piece.geom::geography, here::geography),
                            ST_Distance(piece.geom::geography, seen::geography)), piece.path
             LIMIT 1) AS on_piece
      FROM part_own_outline(place) o
     WHERE o.outline IS NOT NULL),
  verdict AS (
    SELECT own.*, CASE WHEN own.here_on THEN 'here' WHEN own.seen_on THEN 'seen'
                       WHEN own.named OR own.nearest <= 500 THEN 'on' END AS stands_by
      FROM own)
  SELECT CASE v.stands_by WHEN 'seen' THEN seen WHEN 'on' THEN v.on_piece ELSE here END,
         coalesce(v.stands_by IS NOT NULL, false),
         coalesce(v.stands_by IS NULL AND v.nearest IS NOT NULL, false),
         v.on_piece, v.nearest, v.objects
    FROM (SELECT 1) one LEFT JOIN verdict v ON true
$$;

-- The bodies are not checked here: 17-shown-values.sql, loaded after this file, makes what the function reads.
SET check_function_bodies = off;

-- Class (b): the point a place that must hold a coordinate again takes back (ADR-0218 decision 5),
-- and the point an outline or a line is tested against while it holds none: the coordinate a curator
-- claimed, where one is kept; else the coordinate the order of its sources shows (shown_reading(),
-- db/init/17-shown-values.sql, ADR-0287), where a record that counts gives one, so the point its
-- outline is tested against is the one it would stand at without it. Where none does, as on a place
-- whose every kind refused it, the point its kind records report, an admitted record's before a
-- refused one's, the kind with the lowest id first; and for a part of a serial site that no kind
-- offers, the point the site's list gives its line, on its record in the whole (source 10, ADR-0198,
-- ADR-0242). Either point is stood by part_stands_at(), as each writer of a part's coordinate asks it
-- (ADR-0244 decision 1), but for one whose source a curator chose, which stays (ADR-0287 decision 3): a place with no outline of its own stands at the point given; a part with one
-- stands on the object naming it by its component's reference or its site's number and its item too, at
-- any distance, or on an outline of its own within 500 m, a point given on it staying where it is. Suyab, whose Archaeology
-- record states a point 5 km from its ruins, stands on them where the list does and stays an area;
-- Weiße Stadt stands at its list point again if OpenStreetMap stops drawing it; Khor Rori, whose list
-- point lies 106 km from its walls, stands on them.
CREATE OR REPLACE FUNCTION place_reference_point(place integer, claimed geometry) RETURNS geometry
LANGUAGE sql STABLE AS $$
  SELECT coalesce(claimed, (
    SELECT shown.location FROM shown_reading(place) shown
     WHERE EXISTS (SELECT 1 FROM counted_views(place) v WHERE v.location IS NOT NULL)), (
    SELECT stood.point
      FROM (SELECT coalesce((
              SELECT r.reported_location FROM source_records r
               WHERE r.experience_id = place AND r.kind_id IS NOT NULL AND r.reported_location IS NOT NULL
               ORDER BY r.admission = 'refused', r.kind_id, r.id
               LIMIT 1), (
              SELECT r.reported_location FROM source_records r
               WHERE r.experience_id = place AND r.source_id = 10 AND r.whole_id <> place AND r.reported_location IS NOT NULL
               ORDER BY r.whole_id, r.id
               LIMIT 1)) AS point) given
     CROSS JOIN LATERAL part_stands_at(place, given.point, NULL) stood
     WHERE given.point IS NOT NULL))
$$;
RESET check_function_bodies;

-- What part_stands_at() and part_own_outline() replaced (#2816).
DROP FUNCTION IF EXISTS part_named_point(integer);
DROP FUNCTION IF EXISTS part_named_outline(integer);

-- Class (b): whether the place's outline or line is its own ground, so its coordinate gives way to it
-- (ADR-0218 decision 6): an area's outline holding its point or lying within 1 km of it
-- (outline_reaches_place), a line's line passing within 5 km of it (line_reaches_place), either one
-- claimed by a curator, or either one where the place has no point to test it by. The Pergamon
-- Altar's outline, the ancient city's in Turkey, is never the altar's in Berlin.
CREATE OR REPLACE FUNCTION ground_is_own(shape text, outline geometry, line geometry, claims varchar[], point geometry)
RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE shape
    WHEN 'area' THEN outline IS NOT NULL
         AND ('boundary' = ANY (claims) OR point IS NULL OR outline_reaches_place(outline, point))
    WHEN 'line' THEN line IS NOT NULL
         AND ('path' = ANY (claims) OR point IS NULL OR line_reaches_place(line, point))
    ELSE false END
$$;

-- Class (b): the shape of a place left with no point to stand at, which no curator pinned (ADR-0218
-- decision 3, the model's default_shape()): the shape it has where it holds that shape's own outline
-- or line, else a line where it holds a line, an area where it holds an outline, and none where it
-- holds neither. The Øresund Bridge merged away, its kind record gone with the merge, stays a line on
-- its deck rather than a point with no point.
CREATE OR REPLACE FUNCTION unlocated_shape(shape text, outline geometry, line geometry) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN shape = 'area' AND outline IS NOT NULL THEN 'area'
    WHEN line IS NOT NULL THEN 'line'
    WHEN outline IS NOT NULL THEN 'area'
    ELSE 'none' END
$$;

-- Class (c): geometry. What an area or a line stands on once it holds no coordinate: an area's
-- outline, a line's line; nothing on a point or a record of shape none.
CREATE OR REPLACE FUNCTION ground_drawn(shape text, outline geometry, line geometry) RETURNS geometry
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE shape WHEN 'area' THEN outline WHEN 'line' THEN line END
$$;

-- Class (c): geometry. The pin of a place that stands on its own outline or line (ADR-0218 decision
-- 5): a point on an area's outline's surface, and the point of a line nearest its middle, so the
-- Øresund Bridge is pinned on its deck mid-strait and not at one end. NULL with nothing drawn.
CREATE OR REPLACE FUNCTION ground_pin(shape text, drawn geometry) RETURNS geometry
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN drawn IS NULL THEN NULL
              WHEN shape = 'area' THEN ST_PointOnSurface(drawn)
              ELSE ST_ClosestPoint(drawn, ST_Centroid(drawn)) END
$$;

-- Class (c): geometry. The box a place standing on its own outline or line is framed by, measured
-- by geometry_focus(), the one measurement of a frame (west > east across the antimeridian). NULL
-- with nothing drawn.
CREATE OR REPLACE FUNCTION ground_extent(drawn geometry) RETURNS double precision[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN drawn IS NOT NULL THEN ARRAY[f.west, f.south, f.east, f.north] END FROM geometry_focus(drawn) f
$$;

-- Class (c): geometry. The ground a region's read sends (ADR-0239 decision 4): drawn, cut by `cut`
-- with its topology kept, and where that leaves more than `budget` vertices, the cut doubles until
-- it fits. A cut that barely thins it, since its pieces hold the vertices, snaps it to a grid of the
-- cut, where a stretch shorter than a cell becomes a point and goes and the stretches it ran between
-- stay: Toronto's PATH is 1,684 stretches of tunnel, 1,613 of them under 56 m, and keeps 334, every
-- metre of the network within 60 m of them. The Okavango Delta keeps
-- some 400 of the 8,884 vertices its frame's cut leaves, its edge up to 1.9 km off: the basemap
-- draws its channels, and the outline only has to say where the site is.
CREATE OR REPLACE FUNCTION ground_within(drawn geometry, cut double precision, budget integer) RETURNS geometry
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  kept geometry := ST_SimplifyPreserveTopology(drawn, cut);
  n integer := ST_NPoints(kept);
  was integer;
BEGIN
  FOR step IN 1..16 LOOP
    EXIT WHEN n <= budget;
    cut := cut * 2;
    was := n;
    kept := ST_SimplifyPreserveTopology(kept, cut);
    n := ST_NPoints(kept);
    IF n > was * 0.9 THEN
      kept := ST_SnapToGrid(kept, cut);
      n := ST_NPoints(kept);
    END IF;
  END LOOP;
  RETURN kept;
END;
$$;

-- Class (c): geometry. The zoom from which an outline reads on screen (ADR-0239): that of the piece
-- that reads first, by extent_min_zoom() of its own box, rather than of the box around every piece.
-- The Palaces and Parks of Potsdam are six parks over 8 km, whose box reads from zoom 7, when each
-- park is 3 to 13 pixels across; Sanssouci, the largest, reads from zoom 9, and so does the place.
-- NULL with no outline.
CREATE OR REPLACE FUNCTION outline_min_zoom(outline geometry) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT min(extent_min_zoom(ground_extent(piece.geom)))::smallint FROM ST_Dump(outline) piece
$$;

-- Class (b): a place's ground follows what it holds, on every insert and every write of its
-- coordinate, outline, line, shape or claims (ADR-0218 decisions 3 to 6), whoever writes: a run, a curator,
-- a part gained or lost. The shape is settled first (default_shape(), which tests the outline against
-- the place's coordinate, else its reference point), and a place no curator pinned that has no point
-- to stand at takes the shape what it holds allows (unlocated_shape()), so no write leaves a point
-- with no point. A record of shape none holds no coordinate; an area or a line whose own outline or
-- line it holds gives its coordinate up for it, to claimed_location where it is a curator's, or where
-- a curator's outline replaces a point no source gives (ADR-0354 decision 5), which goes
-- once no curator claims it and a source gives a point; anything else keeps its coordinate, or takes
-- back its reference point where it holds none. The pin, the box and the zoom are derived last from what stays, and no
-- other writer sets them: an outline's zoom is its first piece's (outline_min_zoom()), a line's its
-- box's. A serial object holds none of them: its parts are drawn, each as its own ground (ADR-0242).
-- The Øresund Bridge holds its line and no coordinate; Palace Square holds its coordinate until its
-- own outline arrives.
CREATE OR REPLACE FUNCTION place_ground() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  point geometry;
  own geometry;
BEGIN
  IF NEW.claimed_location IS NOT NULL AND NOT 'location' = ANY (NEW.curated_fields)
     AND place_reference_point(NEW.id, NULL) IS NOT NULL THEN
    NEW.claimed_location := NULL;
  END IF;
  point := coalesce(NEW.location, place_reference_point(NEW.id, NEW.claimed_location));
  NEW.shape := default_shape(NEW.id, NEW.boundary, NEW.path, point, NEW.shape, NEW.shape_pinned_at IS NOT NULL,
                             NEW.curated_fields);
  IF point IS NULL AND NEW.shape <> 'none' AND NEW.shape_pinned_at IS NULL THEN
    NEW.shape := unlocated_shape(NEW.shape, NEW.boundary, NEW.path);
  END IF;
  IF NEW.shape = 'none' OR ground_is_own(NEW.shape, NEW.boundary, NEW.path, NEW.curated_fields, point) THEN
    IF NEW.location IS NOT NULL AND ('location' = ANY (NEW.curated_fields)
         OR ('boundary' = ANY (NEW.curated_fields) AND place_reference_point(NEW.id, NULL) IS NULL)) THEN
      NEW.claimed_location := NEW.location;
    END IF;
    NEW.location := NULL;
  ELSE
    NEW.location := point;
    NEW.claimed_location := NULL;
  END IF;
  own := CASE WHEN NEW.location IS NULL THEN ground_drawn(NEW.shape, NEW.boundary, NEW.path) END;
  NEW.pin := coalesce(NEW.location, ground_pin(NEW.shape, own));
  NEW.extent := ground_extent(own);
  NEW.shape_min_zoom := CASE NEW.shape WHEN 'area' THEN outline_min_zoom(own) ELSE extent_min_zoom(NEW.extent) END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_ground ON experiences;
CREATE TRIGGER trg_place_ground
    BEFORE INSERT OR UPDATE OF location, boundary, path, shape, shape_pinned_at, curated_fields, pin, extent, shape_min_zoom
    ON experiences
    FOR EACH ROW EXECUTE FUNCTION place_ground();

-- Class (b): the pairing pass's due set follows its inputs, and a place's pin and its standing are
-- two: the near-places pass measures a pair between the places' pins and pairs only a place a reader
-- is shown (candidatePairsSql), so a pin moved, gained or lost, or a place that stops or starts
-- standing, marks the place due, as mark_pairing_due() marks its other inputs. The drain derives
-- what lies within what over the same places (refresh_lies_within(), below), which reads the
-- place's shape, outline and line too, so a change of one of them marks the place as well. It fires on every
-- update and asks its WHEN: place_ground() moves the pin of a write that names only the coordinate,
-- which an UPDATE OF pin would not see.
CREATE OR REPLACE FUNCTION place_pin_marks_pairing() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO experience_pairing_due (experience_id) VALUES (NEW.id)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_pin_marks_pairing ON experiences;
CREATE TRIGGER trg_place_pin_marks_pairing
    AFTER UPDATE ON experiences
    FOR EACH ROW WHEN ((OLD.pin IS NULL) <> (NEW.pin IS NULL) OR NOT ST_OrderingEquals(OLD.pin, NEW.pin)
                       OR OLD.stands_today IS DISTINCT FROM NEW.stands_today
                       OR OLD.shape IS DISTINCT FROM NEW.shape
                       OR (OLD.boundary IS NULL) <> (NEW.boundary IS NULL) OR NOT ST_OrderingEquals(OLD.boundary, NEW.boundary)
                       OR (OLD.path IS NULL) <> (NEW.path IS NULL) OR NOT ST_OrderingEquals(OLD.path, NEW.path))
    EXECUTE FUNCTION place_pin_marks_pairing();

-- The form that took the wholes a component left, whose none it asked again as a point (ADR-0255).
DROP FUNCTION IF EXISTS settle_place_shapes(integer[], integer[]);

-- Class (b): the shape of the places `places` follows what its default reads from other tables, a
-- part gained or lost, a kind record's type and a World Heritage record's inscribed area (ADR-0218
-- decision 3, ADR-0239, ADR-0255): only where the shape place_ground() would settle differs from the
-- one held, rewritten through place_ground(), which settles the shape, the coordinate and the zoom in
-- the same write. A whole that loses its last listed component is shaped by the parts a Wikidata
-- statement or a curator claims as any whole is, and takes its reference point back where it is
-- not none.
CREATE OR REPLACE FUNCTION settle_place_shapes(places integer[])
RETURNS void
LANGUAGE sql AS $$
  UPDATE experiences e
     SET shape = e.shape, updated_at = now()
    FROM (SELECT x.id,
                 CASE WHEN here.point IS NULL AND d.shape <> 'none' AND x.shape_pinned_at IS NULL
                      THEN unlocated_shape(d.shape, x.boundary, x.path) ELSE d.shape END AS settled
            FROM experiences x
           CROSS JOIN LATERAL (SELECT coalesce(x.location, place_reference_point(x.id, x.claimed_location)) AS point) here
           CROSS JOIN LATERAL shape_rule(x.id, x.boundary, x.path, here.point, x.shape, x.shape_pinned_at IS NOT NULL,
                                        x.curated_fields) d
           WHERE x.id = ANY (places)) a
   WHERE e.id = a.id AND e.shape IS DISTINCT FROM a.settled
$$;

-- Class (b): a whole's shape follows its parts (ADR-0218 decision 3, ADR-0255): a place that gains a
-- part takes the shape what it now holds gives it.
CREATE OR REPLACE FUNCTION place_shape_follows_new_parts() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_place_shapes(ARRAY(SELECT DISTINCT n.whole_id FROM new_parts n));
  RETURN NULL;
END;
$$;

-- Class (b): a whole's shape follows its parts (ADR-0218 decision 3, ADR-0255): a place that loses a
-- part takes the shape what it still holds gives it, a point where it holds a coordinate to take back
-- once its last part goes.
CREATE OR REPLACE FUNCTION place_shape_follows_old_parts() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_place_shapes(ARRAY(SELECT DISTINCT o.whole_id FROM old_parts o));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_shape_part_insert ON experience_parts;
CREATE TRIGGER trg_place_shape_part_insert
    AFTER INSERT ON experience_parts
    REFERENCING NEW TABLE AS new_parts
    FOR EACH STATEMENT EXECUTE FUNCTION place_shape_follows_new_parts();
DROP TRIGGER IF EXISTS trg_place_shape_part_delete ON experience_parts;
CREATE TRIGGER trg_place_shape_part_delete
    AFTER DELETE ON experience_parts
    REFERENCING OLD TABLE AS old_parts
    FOR EACH STATEMENT EXECUTE FUNCTION place_shape_follows_old_parts();

-- The identifier registry follows a place folded or unfolded, and a place whose shape turns to none
-- or from it, which makes a place with parts a serial object or an extended one (place_is_whole(),
-- ADR-0218 decision 13): a curator who pins the Catacombs of Rome an area makes its item find it
-- from that write on. Created here, after the shape column, rather than in 01-schema.sql with its
-- function. No column list: place_ground() settles the shape on a write of the coordinate, the
-- outline or the line, and a column list names only what the statement sets.
DROP TRIGGER IF EXISTS trg_place_identifiers_place_change ON experiences;
CREATE TRIGGER trg_place_identifiers_place_change
    AFTER UPDATE ON experiences
    FOR EACH ROW
    WHEN ((OLD.merged_into_id IS NULL) IS DISTINCT FROM (NEW.merged_into_id IS NULL)
          OR (OLD.shape = 'none') IS DISTINCT FROM (NEW.shape = 'none'))
    EXECUTE FUNCTION place_identifiers_follow_place();

-- Class (b): a whole's count follows the shape of a part it walks through (whole_counted_expected(),
-- db/init/09-placement.sql, ADR-0259 decision 5): a component holding components of its own that
-- turns none is walked through to them, and one that takes a shape of its own counts as one, held by a
-- listed whole as its component or by a cast group as a cast (a copy). Its
-- shape settles after its parts change (trg_place_shape_part_*), which is after their leaves were
-- written (trg_place_leaves_part_*, 01-schema.sql), so the count is rewritten here once the shape
-- has moved (refresh_whole_leaves()). A certified group also loses its total when its shape
-- stops being none, or when a direct member loses its pin or is merged (ADR-0269). Check the
-- relations before refreshing so moving an ordinary pin does no work here.
CREATE OR REPLACE FUNCTION whole_leaves_follow_shape() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM experience_parts up WHERE up.part_id = NEW.id)
     OR EXISTS (SELECT 1 FROM experience_parts down WHERE down.whole_id = NEW.id) THEN
    PERFORM refresh_whole_leaves(ARRAY[NEW.id]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_leaves_shape ON experiences;
CREATE TRIGGER trg_place_leaves_shape
    AFTER UPDATE ON experiences
    FOR EACH ROW WHEN ((OLD.shape = 'none') IS DISTINCT FROM (NEW.shape = 'none')
                    OR (OLD.pin IS NULL) IS DISTINCT FROM (NEW.pin IS NULL)
                    OR (OLD.merged_into_id IS NULL) IS DISTINCT FROM (NEW.merged_into_id IS NULL))
    EXECUTE FUNCTION whole_leaves_follow_shape();

-- Class (b): a place's shape follows its kind records (ADR-0218 decision 3): a square's record makes
-- Palace Square an area, a World Heritage record makes a place with parts none. Asked of the place
-- the record leaves and the place it joins.
CREATE OR REPLACE FUNCTION place_shape_follows_records() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM settle_place_shapes(ARRAY[NEW.experience_id]);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM settle_place_shapes(ARRAY[OLD.experience_id]);
  ELSE
    PERFORM settle_place_shapes(ARRAY[OLD.experience_id, NEW.experience_id]);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_shape_record_insert ON source_records;
CREATE TRIGGER trg_place_shape_record_insert
    AFTER INSERT ON source_records
    FOR EACH ROW WHEN (NEW.kind_id IS NOT NULL)
    EXECUTE FUNCTION place_shape_follows_records();
DROP TRIGGER IF EXISTS trg_place_shape_record_update ON source_records;
CREATE TRIGGER trg_place_shape_record_update
    AFTER UPDATE OF type, kind_id, experience_id ON source_records
    FOR EACH ROW WHEN (OLD.type IS DISTINCT FROM NEW.type OR OLD.kind_id IS DISTINCT FROM NEW.kind_id
                       OR OLD.experience_id IS DISTINCT FROM NEW.experience_id)
    EXECUTE FUNCTION place_shape_follows_records();
DROP TRIGGER IF EXISTS trg_place_shape_record_delete ON source_records;
CREATE TRIGGER trg_place_shape_record_delete
    AFTER DELETE ON source_records
    FOR EACH ROW WHEN (OLD.kind_id IS NOT NULL)
    EXECUTE FUNCTION place_shape_follows_records();

-- A cast is a part of its work while its source lists it (ADR-0232 decision 4): part_claim_reason()
-- counts a cast's record only while its listing stands, so the pair follows the listing as it ends
-- and returns, through parts_follow_records(), the one derivation of experience_parts. A work whose
-- source stops naming its last cast loses its last part, and its shape and coordinate settle again
-- (trg_place_shape_part_delete): Maman, read in one place once more, stands there.
DROP TRIGGER IF EXISTS trg_cast_part_follows_listing ON source_records;
CREATE TRIGGER trg_cast_part_follows_listing
    AFTER UPDATE OF missing_since ON source_records
    FOR EACH ROW WHEN (NEW.part_role = 'copy' AND (OLD.missing_since IS NULL) <> (NEW.missing_since IS NULL))
    EXECUTE FUNCTION parts_follow_records();

-- Class (b): the crowding of the places around a place follows its pin (ADR-0172 decision 4): a
-- place moved, given up for its own line, or deleted is recounted where it was and where it is. A
-- place that stops standing, or stands again, reaches the recount through its memberships'
-- stands_today (crowding_follows_membership_change). An update reaches it only when the pin moved:
-- the trigger's condition is the one change test.
CREATE OR REPLACE FUNCTION crowding_follows_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.pin IS NOT NULL THEN
    PERFORM recount_crowding(OLD.pin);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.pin IS NOT NULL THEN
    PERFORM recount_crowding(NEW.pin);
  END IF;
  RETURN NULL;
END;
$$;

-- The change test names its function with its schema, and a pin that appears or goes is a change of
-- its own: pg_dump prints IS DISTINCT FROM without its operator's schema, and pg_restore, which runs
-- under an empty search_path, finds no = for geometry and cannot create the trigger.
-- ST_OrderingEquals is exact: the same coordinates and the same SRID. No column list: place_ground()
-- writes the pin, and a column list names only what the statement sets.
DROP TRIGGER IF EXISTS crowding_follows_place_change ON experiences;
CREATE CONSTRAINT TRIGGER crowding_follows_place_change
    AFTER UPDATE ON experiences
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN ((OLD.pin IS NULL) <> (NEW.pin IS NULL) OR NOT public.ST_OrderingEquals(OLD.pin, NEW.pin))
    EXECUTE FUNCTION crowding_follows_place();

DROP TRIGGER IF EXISTS crowding_follows_place_delete ON experiences;
CREATE CONSTRAINT TRIGGER crowding_follows_place_delete
    AFTER DELETE ON experiences
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION crowding_follows_place();

-- =============================================================================
-- Each source's outline and line is its record's (ADR-0232 decision 2, ADR-0146)
-- =============================================================================
-- A source that draws a place keeps what it drew on its own record, beside every other source's:
-- Archaeology's dig outline of Pompeii, Bridges' deck of the Øresund Bridge, the World Heritage
-- list's property of the Qutb complex read from the OpenStreetMap way tagged with its number, and
-- Squares & streets' surface of Naqsh-e Jahan Square. The place shows one of them in boundary and
-- path, a copy place_ground_views() alone writes; place_ground() then decides whether the shown
-- outline or line is the place's own ground.

-- Class (a): a CHECK cannot read every element of an array without a subquery. Whether every
-- reference names an OpenStreetMap object in the one form the catalogue stores ('way/313659704'),
-- source_id_fits_scheme()'s osm-object arm. Read by a CHECK, so its names carry their schema for a
-- restore under an empty search_path.
CREATE OR REPLACE FUNCTION osm_objects_named(refs text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT cardinality(refs) >= 1
     AND coalesce((SELECT bool_and(coalesce(public.source_id_fits_scheme('osm-object', r), false)) FROM unnest(refs) r), false)
$$;

-- One source's outline or line of a place (ADR-0232 decision 2), or the outline a curator named for it
-- (ADR-0354), which is on no source's record. Writer: db/recordGeometryWriter.ts,
-- for Archaeology's run (its dig outline), the layer build's lines (db/pathWriter.ts), the layer
-- build's site outlines (services/sync/osm/siteOutlines.ts) and its outlines of a serial site's parts
-- on their records in the site (services/sync/osm/partOutlines.ts, ADR-0242), and for a curator's
-- (controllers/experience/outlineController.ts). Read by place_ground_views(), which copies the view a place shows into experiences.boundary or path.
CREATE TABLE IF NOT EXISTS record_geometries (
    id            serial CONSTRAINT record_geometries_pkey PRIMARY KEY,
    -- The source record whose view this is; its source owns it (ADR-0146): Archaeology's (5)
    -- record of Pompeii holds the excavation polygon, Bridges' (8) record of the Øresund Bridge its
    -- line. A separation or a merge moves the record, and the view with it. NULL on the outline a
    -- curator named for the place, which no source owns and no run reads or writes (ADR-0354).
    record_id     integer,
    -- The record's place, carried with the record by the composite key below (ON UPDATE CASCADE),
    -- so a place shows only a view of one of its own records or its curator's.
    experience_id integer NOT NULL,
    -- 'outline' (the thing itself: a property's inscribed area, a square's surface, a dig),
    -- 'buffer' (a World Heritage buffer zone: kept, never shown as the outline, ADR-0218 decision 6;
    -- no source gives one yet), 'line' (a bridge's deck, a tunnel, a canal).
    role          varchar(7) NOT NULL CONSTRAINT record_geometries_role_check CHECK (role IN ('outline', 'buffer', 'line')),
    geom          geometry(Geometry, 4326) NOT NULL,
    -- Whose data it is, for the credit and the separable extract: 'osm', "© OpenStreetMap
    -- contributors", ODbL (ADR-0059 decision 3); 'commons', a map file of Wikimedia Commons a curator
    -- named, credited by its page and its own licence (ADR-0354).
    origin        varchar(8) NOT NULL DEFAULT 'osm' CONSTRAINT record_geometries_origin_check CHECK (origin IN ('osm', 'commons')),
    -- The objects it was read from: {relation/15540548} for Naqsh-e Jahan Square's surface; the one
    -- file of a Commons outline, {Data:Ayutthaya.map}.
    object_refs   text[] NOT NULL,
    -- The tag that made the object count, 'historic=archaeological_site'; NULL where the source read
    -- the object by its item or its number alone. On a part's record in its serial site, the tags it
    -- was taken by (ADR-0242): 'ref:whc=456-007 wikidata=Q1650229' where the object carries both the
    -- component's reference and its item, or 'ref:whc=1053 wikidata=Q11747061' the site's number and the
    -- item (ADR-0286), which moves the part's point onto it.
    tag_read      varchar(100),
    -- The door it was read through (ADR-0134): OpenStreetMap's 'local' (the layer), 'qlever' and
    -- 'overpass'; 'commons' is Wikimedia Commons' own.
    door          varchar(8) NOT NULL CONSTRAINT record_geometries_door_check CHECK (door IN ('local', 'qlever', 'overpass', 'commons')),
    -- The instant the data was current to: the layer's replication timestamp, or the live read.
    read_at       timestamptz NOT NULL,
    -- The source no longer finds the objects, but the place shows this view under a curator's claim
    -- on its outline or line, so it is kept (ADR-0146 decision 4). An unclaimed view its source
    -- lost is deleted.
    missing_since timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    -- The licence a Commons file states for itself, as its code, 'CC-BY-SA-4.0': one whose words and
    -- link OUTLINE_LICENCES (@tyr/shared/outlineCredits) holds, so it can be credited. NULL on
    -- OpenStreetMap's, which is under one licence.
    licence       varchar(20) CONSTRAINT record_geometries_licence_free CHECK (
        licence ~ '^(CC0-1\.0|CC-BY(-SA)?-(1\.0|2\.0|2\.5|3\.0|4\.0)|ODbL-1\.0|dl-de-zero-2\.0|dl-de-by-[12]\.0)\+?$'),
    -- When a curator named it, and who: an act, which outlives the account (ADR-0354).
    curated_at    timestamptz,
    curated_by    integer CONSTRAINT record_geometries_curated_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    -- One view per record and role: no history of lines.
    CONSTRAINT record_geometries_one_per_role UNIQUE (record_id, role),
    CONSTRAINT record_geometries_id_experience UNIQUE (id, experience_id),
    CONSTRAINT record_geometries_of_record FOREIGN KEY (record_id, experience_id)
        REFERENCES source_records (id, experience_id) ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT record_geometries_experience_id_fkey FOREIGN KEY (experience_id) REFERENCES experiences (id) ON DELETE CASCADE,
    -- A view is a source's, on its record, or a curator's outline, on none.
    CONSTRAINT record_geometries_a_source_or_a_curator CHECK (
        (record_id IS NULL) = (curated_at IS NOT NULL) AND (curated_by IS NULL OR curated_at IS NOT NULL)
        AND (record_id IS NOT NULL OR role = 'outline')),
    -- Only a curator names a Commons file, one a place, under the licence it states.
    CONSTRAINT record_geometries_commons_file CHECK (
        (origin = 'commons') = (door = 'commons') AND (origin = 'commons') = (licence IS NOT NULL)
        AND (origin <> 'commons' OR (record_id IS NULL AND cardinality(object_refs) = 1 AND object_refs[1] ~ '^Data:.+\.map$'))),
    CONSTRAINT record_geometries_type_fits_role CHECK (
        CASE role WHEN 'line' THEN public.GeometryType(geom) = 'MULTILINESTRING'
                  ELSE public.GeometryType(geom) = 'MULTIPOLYGON' END),
    CONSTRAINT record_geometries_valid CHECK (public.ST_IsValid(geom) AND NOT public.ST_IsEmpty(geom)),
    CONSTRAINT record_geometries_osm_refs CHECK (origin <> 'osm' OR public.osm_objects_named(object_refs))
);
COMMENT ON TABLE record_geometries IS 'One source''s outline or line of a place, on that source''s record (ADR-0232 decision 2, ADR-0146), or the outline a curator named for the place, on none (ADR-0354). Written by db/recordGeometryWriter.ts for Archaeology''s run, the layer build''s lines, its site outlines and its outlines of a serial site''s parts (ADR-0242); read by place_ground_views(), which copies the view a place shows into experiences.boundary or path.';

-- The views a place holds in a role, on every pick of the view it shows.
CREATE INDEX IF NOT EXISTS idx_record_geometries_experience ON record_geometries (experience_id, role);
-- A place holds one curator's outline at most.
CREATE UNIQUE INDEX IF NOT EXISTS record_geometries_one_curators ON record_geometries (experience_id) WHERE record_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_record_geometries_curated_by ON record_geometries (curated_by) WHERE curated_by IS NOT NULL;
-- The views a source lost while a curator's claim keeps them.
CREATE INDEX IF NOT EXISTS idx_record_geometries_missing ON record_geometries (record_id) WHERE missing_since IS NOT NULL;
-- What lies within a view: the checks that compare two sources' outlines, and lies within (#2125).
CREATE INDEX IF NOT EXISTS idx_record_geometries_geom ON record_geometries USING gist (geom);

-- The views a place shows: its boundary and path are copies of them, and the key is (view, place),
-- so a place shows only a view of its own records or its curator's. Deferred, so place_ground_views() re-points a
-- shown view before commit when its record is deleted, merged or separated away.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS boundary_view_id integer;
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS path_view_id integer;
COMMENT ON COLUMN experiences.boundary_view_id IS 'The outline view the place shows (record_geometries, role outline), copied into boundary and area_km2 by place_ground_views() alone (ADR-0232 decision 2). NULL under a claim on boundary: a curator removed the outline (ADR-0354).';
COMMENT ON COLUMN experiences.path_view_id IS 'The line view the place shows (record_geometries, role line), copied into path by place_ground_views() alone (ADR-0232 decision 2).';
CREATE UNIQUE INDEX IF NOT EXISTS experiences_boundary_view_once ON experiences (boundary_view_id) WHERE boundary_view_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS experiences_path_view_once ON experiences (path_view_id) WHERE path_view_id IS NOT NULL;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_boundary_view_fk;
ALTER TABLE experiences ADD CONSTRAINT experiences_boundary_view_fk FOREIGN KEY (boundary_view_id, id)
    REFERENCES record_geometries (id, experience_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_path_view_fk;
ALTER TABLE experiences ADD CONSTRAINT experiences_path_view_fk FOREIGN KEY (path_view_id, id)
    REFERENCES record_geometries (id, experience_id) DEFERRABLE INITIALLY DEFERRED;
-- An outline and its area are held with the view they copy, and a line with its view: no outline is
-- written by hand.
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_outline_has_view;
ALTER TABLE experiences ADD CONSTRAINT experiences_outline_has_view
    CHECK ((boundary IS NULL) = (boundary_view_id IS NULL) AND (boundary IS NULL) = (area_km2 IS NULL));
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_line_has_view;
ALTER TABLE experiences ADD CONSTRAINT experiences_line_has_view CHECK ((path IS NULL) = (path_view_id IS NULL));

-- Class (b): the view a place shows in a role, 'outline' or 'line' (ADR-0232 decision 2, ADR-0146
-- decisions 3 and 4). Under a curator's claim on the place's outline or line, the outline a curator
-- named (ADR-0354), else the view it shows while that view is still one of its own, even one its
-- source lost, and none once it is gone, or where the curator removed the outline; else
-- the view of the record a curator chose (experience_view_choices); else the view of the source of
-- the lowest display_priority that still finds it, a record in a kind before a record in a whole.
-- The Qutb complex shows the World Heritage list's outline before Archaeology's dig of the same way.
-- NULL: none to show. A buffer zone is never shown.
CREATE OR REPLACE FUNCTION shown_view(place integer, view_role text) RETURNS integer
LANGUAGE sql STABLE AS $$
  WITH held AS MATERIALIZED (
    SELECT CASE view_role WHEN 'outline' THEN e.boundary_view_id ELSE e.path_view_id END AS shown,
           (CASE view_role WHEN 'outline' THEN 'boundary' ELSE 'path' END) = ANY (e.curated_fields) AS claimed
      FROM experiences e WHERE e.id = place
  )
  SELECT CASE WHEN held.claimed THEN coalesce(
           (SELECT g.id FROM record_geometries g
             WHERE g.experience_id = place AND g.role = view_role AND g.record_id IS NULL),
           (SELECT g.id FROM record_geometries g
             WHERE g.id = held.shown AND g.experience_id = place AND g.role = view_role))
         ELSE coalesce(
           (SELECT g.id FROM experience_view_choices c
              JOIN record_geometries g ON g.record_id = c.chosen_membership_id AND g.role = view_role
             WHERE c.experience_id = place AND c.field = view_role AND g.experience_id = place
               AND g.missing_since IS NULL),
           (SELECT g.id FROM record_geometries g
              JOIN source_records r ON r.id = g.record_id
              JOIN experience_sources s ON s.id = r.source_id
             WHERE g.experience_id = place AND g.role = view_role AND g.missing_since IS NULL
             ORDER BY s.display_priority, r.kind_id IS NULL, g.id
             LIMIT 1)) END
    FROM held
$$;

-- One place_ground_views(), not a second beside it with the arguments it had.
DROP FUNCTION IF EXISTS place_ground_views(integer);

-- Class (b): the place shows the views shown_view() names, and boundary, area_km2 and path hold
-- copies of them (ADR-0232 decision 2): written where the view or its geometry changed, so
-- place_ground() settles the place's shape and coordinate in the same write. The only writer of
-- those five columns. `outline_off` takes the outline off whatever the sources draw: the first half
-- of a curator's removal (ADR-0354), as of Al-Hirah's, which was another site's 10 km off. The claim
-- written next in the same transaction keeps it off, since shown_view() keeps under a claim the view
-- shown, here none. A place that no longer exists writes nothing. The place's row is locked
-- before its views are read, so the views are read from the row as committed: a writer that waits
-- on a curator's claim on the outline or line reads the claim once it commits, and never writes
-- the view the claim keeps out. The lock is OBJECT_LOCK's (backend/src/db/locks.ts): it leaves the key
-- share a region edit's new row asks for free, while this write waits for the edit's tree.
CREATE OR REPLACE FUNCTION place_ground_views(place integer, outline_off boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM experiences e WHERE e.id = place FOR NO KEY UPDATE;
  WITH chosen AS MATERIALIZED (
    SELECT CASE WHEN NOT outline_off THEN shown_view(place, 'outline') END AS outline, shown_view(place, 'line') AS line
  ),
  copies AS MATERIALIZED (
    SELECT chosen.outline, chosen.line,
           (SELECT ST_Multi(g.geom) FROM record_geometries g WHERE g.id = chosen.outline) AS boundary,
           (SELECT ST_Multi(g.geom) FROM record_geometries g WHERE g.id = chosen.line) AS path
      FROM chosen
  )
  UPDATE experiences e
     SET boundary_view_id = copies.outline, boundary = copies.boundary,
         area_km2 = ST_Area(copies.boundary::geography) / 1e6,
         path_view_id = copies.line, path = copies.path, updated_at = now()
    FROM copies
   WHERE e.id = place
     AND (e.boundary_view_id IS DISTINCT FROM copies.outline OR e.path_view_id IS DISTINCT FROM copies.line
          OR (e.boundary IS NOT NULL AND NOT ST_OrderingEquals(e.boundary, copies.boundary))
          OR (e.path IS NOT NULL AND NOT ST_OrderingEquals(e.path, copies.path)));
END;
$$;

-- Class (b): a place's copies follow its records' views (ADR-0232 decision 2): a view written,
-- rewritten, lost or deleted, and a view moved with its record to another place by a merge or a
-- separation, which both places then show again.
CREATE OR REPLACE FUNCTION ground_follows_views() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM place_ground_views(OLD.experience_id);
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.experience_id <> OLD.experience_id) THEN
    PERFORM place_ground_views(NEW.experience_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ground_follows_views ON record_geometries;
CREATE TRIGGER trg_ground_follows_views
    AFTER INSERT OR UPDATE OR DELETE ON record_geometries
    FOR EACH ROW EXECUTE FUNCTION ground_follows_views();

-- Class (b): a place's copies follow a curator's choice between its sources' outlines or lines, and
-- a choice moved by a merge (ADR-0232 decision 2).
CREATE OR REPLACE FUNCTION ground_follows_view_choices() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.field IN ('outline', 'line') THEN
    PERFORM place_ground_views(OLD.experience_id);
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.field IN ('outline', 'line') THEN
    PERFORM place_ground_views(NEW.experience_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ground_follows_view_choices ON experience_view_choices;
CREATE TRIGGER trg_ground_follows_view_choices
    AFTER INSERT OR UPDATE OR DELETE ON experience_view_choices
    FOR EACH ROW EXECUTE FUNCTION ground_follows_view_choices();

-- Class (b): a place's copies follow a curator's claim on its outline or line, made or released
-- (ADR-0146 decision 4): a claim keeps the view shown, a release lets the source order choose again.
-- The outline a curator named stands by the claim alone, so it goes with it, whoever releases it (ADR-0354).
CREATE OR REPLACE FUNCTION ground_follows_claims() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT 'boundary' = ANY (NEW.curated_fields) THEN
    DELETE FROM record_geometries g WHERE g.experience_id = NEW.id AND g.record_id IS NULL;
  END IF;
  PERFORM place_ground_views(NEW.id);
  RETURN NULL;
END;
$$;

-- Class (b): a place's copies follow the order of the sources (ADR-0232 decision 2): an admin's
-- reorder moves which source's view a place shows wherever two sources hold one of the same role, as
-- the Qutb complex's list outline and Archaeology's dig of it do. Every writer of the order is caught;
-- the panel writes the whole order in one statement, so this runs once. Places in id order, the
-- order the views' writer locks them in (writeRecordViews), so the two never wait on each other.
CREATE OR REPLACE FUNCTION ground_follows_source_order() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM place_ground_views(twice.place)
     FROM (SELECT DISTINCT g.experience_id AS place
             FROM record_geometries g JOIN source_records r ON r.id = g.record_id
            GROUP BY g.experience_id, g.role
           HAVING count(DISTINCT r.source_id) > 1
            ORDER BY 1) twice;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_ground_follows_source_order ON experience_sources;
CREATE TRIGGER trg_ground_follows_source_order
    AFTER UPDATE OF display_priority ON experience_sources
    FOR EACH STATEMENT EXECUTE FUNCTION ground_follows_source_order();

DROP TRIGGER IF EXISTS trg_ground_follows_claims ON experiences;
CREATE TRIGGER trg_ground_follows_claims
    AFTER UPDATE OF curated_fields ON experiences
    FOR EACH ROW
    WHEN (('boundary' = ANY (OLD.curated_fields)) IS DISTINCT FROM ('boundary' = ANY (NEW.curated_fields))
          OR ('path' = ANY (OLD.curated_fields)) IS DISTINCT FROM ('path' = ANY (NEW.curated_fields)))
    EXECUTE FUNCTION ground_follows_claims();

-- =============================================================================
-- What lies within what (#2125, ADR-0232 decision 6, ADR-0225 decision 22)
-- =============================================================================
-- A place lies within another when it stands on the other's own ground: the Alexander Column on
-- Palace Square, the Altes Museum on Museum Island, the Curia Julia in the Roman Forum. Derived from
-- geometry, unlike "part of", which a record claims (experience_parts): a pair a part relation links
-- is never also within, since the Roland would count twice on Bremen's marketplace. A visit to the
-- inner place counts the outer as visited, read and never stored (db/visits.ts); no "k of N" counts
-- a place that only lies within.
CREATE TABLE IF NOT EXISTS experience_lies_within (
    -- The place inside: the Alexander Column; the Altes Museum; Old Faithful.
    inner_id integer NOT NULL CONSTRAINT experience_lies_within_inner_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- The area it stands in, by an outline of its own: Palace Square; Museum Island.
    outer_id integer NOT NULL CONSTRAINT experience_lies_within_outer_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    -- point: the inner's pin is inside the outer's outline; outline: the inner's own outline lies in it
    -- (99.5 % of its area or more); line: the inner's own line does (99.5 % of its length or more).
    basis    varchar(8) NOT NULL,
    CONSTRAINT experience_lies_within_pkey PRIMARY KEY (inner_id, outer_id),
    CONSTRAINT experience_lies_within_inner_id_outer_id_check CHECK (inner_id <> outer_id)
);
ALTER TABLE experience_lies_within DROP CONSTRAINT IF EXISTS experience_lies_within_basis_check;
ALTER TABLE experience_lies_within ADD CONSTRAINT experience_lies_within_basis_check
    CHECK (basis IN ('point', 'outline', 'line'));
CREATE INDEX IF NOT EXISTS idx_experience_lies_within_outer ON experience_lies_within (outer_id);
COMMENT ON TABLE experience_lies_within IS 'What lies within what (#2125, ADR-0232 decision 6): a place whose pin, outline or line is inside another place''s own outline. Derived, and written by refresh_lies_within() alone, which the near-places drain calls (drainPairing) and, for the two places of a pair a curator answered or took back, the commit (pair_answer_derives()).';

-- Class (c): geometry. How the ground of an inner place lies in an outer place's outline: point,
-- outline or line; mutual, where two outlines hold each other (99.5 % of each, the Roman Forum's
-- outline and the Historic Centre of Rome's component drawn with the same polygon), which is an
-- identity question rather than a pair; NULL where it does not lie within. An outline is never
-- within a smaller one. `by_point` says whether the place may be inner by its point: a place of an
-- area type, a whole or a component is not (lies_within_by_point()). PL/pgSQL, so an intersection
-- GEOS cannot compute (a topology error, raised as internal_error) is no pair rather than a failed
-- drain.
CREATE OR REPLACE FUNCTION lies_within_basis(shape text, pin geometry, outline geometry, line geometry,
                                             by_point boolean, outer_outline geometry) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  overlap double precision;
BEGIN
  IF shape = 'area' AND outline IS NOT NULL THEN
    overlap := ST_Area(ST_Intersection(outline, outer_outline));
    IF overlap >= 0.995 * ST_Area(outline) AND overlap >= 0.995 * ST_Area(outer_outline) THEN
      RETURN 'mutual';
    END IF;
    RETURN CASE WHEN overlap >= 0.995 * ST_Area(outline) AND ST_Area(outline) <= ST_Area(outer_outline)
                THEN 'outline' END;
  END IF;
  IF shape = 'line' AND line IS NOT NULL THEN
    RETURN CASE WHEN ST_Length(ST_Intersection(outer_outline, line)) >= 0.995 * ST_Length(line) THEN 'line' END;
  END IF;
  IF shape = 'point' AND by_point AND pin IS NOT NULL AND ST_Intersects(outer_outline, pin) THEN
    RETURN 'point';
  END IF;
  RETURN NULL;
EXCEPTION WHEN internal_error THEN
  RETURN NULL;
END;
$$;

-- Class (b): whether a place may lie within another by its point alone (ADR-0232 decision 6). Not a
-- place of an area type, which is an area a traveller is inside whether or not its outline is held:
-- a World Heritage site, an archaeological site, a square (Deir el-Bahari's point in Hatshepsut's
-- temple, Pumapunku's in Tiwanaku, Saint Isaac's Square's in the Historic Centre of Saint
-- Petersburg). Not a whole, whose point stands for parts elsewhere, nor a component of a serial
-- site, which is shown on its whole's card.
CREATE OR REPLACE FUNCTION lies_within_by_point(place integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM source_records r
                      WHERE r.experience_id = place AND r.kind_id IS NOT NULL
                        AND (r.source_id = 1 OR (r.kind_id = 5 AND r.type = 'site') OR r.type = 'square'))
     AND NOT EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = place)
     AND NOT EXISTS (SELECT 1 FROM experience_parts p WHERE p.part_id = place AND p.reason = 'component')
$$;

-- Class (b): whether a place's outline may hold others: an area by its own outline (shape area, so
-- never a buffer zone, outline_makes_an_area(); and standing on it, so it gave its coordinate up,
-- place_ground(): the Pergamon Altar keeps its point in Berlin under an outline of Pergamon),
-- folded into no other place, and offered to a reader by a kind (place_offered()) or as a leaf of
-- a whole a reader is shown: shown by that whole (whole_leaves.offered), and the whole offered by a
-- kind, as leafOfferedSql (backend/src/db/readerPredicates.ts) asks it. A leaf's row names every
-- whole above it, so a pond of an Oshino Hakkai no kind holds is shown by Fujisan; a component of a
-- site every kind record of which was refused is shown by none, and holds nothing. PL/pgSQL, so
-- place_offered(), made in 09-placement.sql after this file, is read at call time.
CREATE OR REPLACE FUNCTION lies_within_outer(place integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM experiences o
                  WHERE o.id = place AND o.boundary IS NOT NULL AND o.shape = 'area' AND o.location IS NULL
                    AND o.merged_into_id IS NULL)
     AND (place_offered(place)
          OR EXISTS (SELECT 1 FROM whole_leaves wl
                      WHERE wl.leaf_id = place AND wl.offered AND place_offered(wl.whole_id)));
END;
$$;

-- Class (b): the pairs of the places `places` (NULL for every place) as geometry gives them, from
-- either end, mutual ones among them: the inner's ground tested against every outline that holds a
-- point of it, through the outlines' and the pins' spatial indexes. A place that kept its
-- coordinate stands on it, whatever outline or line it holds, so it is tested by its point.
CREATE OR REPLACE FUNCTION lies_within_candidates(places integer[])
RETURNS TABLE (inner_id integer, outer_id integer, basis text)
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN QUERY
  WITH near AS (
    -- the places as inner places, against every outline that touches their ground
    SELECT i.id AS i_id, o.id AS o_id
      FROM experiences i JOIN experiences o
        ON o.boundary IS NOT NULL AND o.id <> i.id
       AND ST_Intersects(o.boundary, CASE WHEN i.location IS NOT NULL THEN i.pin
                                          WHEN i.shape = 'area' THEN i.boundary WHEN i.shape = 'line' THEN i.path
                                          ELSE i.pin END)
     WHERE (places IS NULL OR i.id = ANY (places)) AND i.merged_into_id IS NULL AND i.shape <> 'none'
    UNION
    -- the places as outer places, against every ground their outline touches
    SELECT i.id, o.id
      FROM experiences o JOIN experiences i
        ON i.id <> o.id AND i.merged_into_id IS NULL AND i.shape <> 'none'
       AND (ST_Intersects(o.boundary, i.pin) OR (i.boundary IS NOT NULL AND ST_Intersects(o.boundary, i.boundary))
            OR (i.path IS NOT NULL AND ST_Intersects(o.boundary, i.path)))
     WHERE places IS NOT NULL AND o.id = ANY (places) AND o.boundary IS NOT NULL
  )
  SELECT n.i_id, n.o_id, b.basis
    FROM near n
    JOIN experiences i ON i.id = n.i_id
    JOIN experiences o ON o.id = n.o_id
   CROSS JOIN LATERAL (SELECT lies_within_basis(CASE WHEN i.location IS NULL THEN i.shape ELSE 'point' END,
                                                i.pin, i.boundary, i.path,
                                                i.location IS NOT NULL AND lies_within_by_point(i.id), o.boundary) AS basis) b
   WHERE b.basis IS NOT NULL AND lies_within_outer(o.id);
END;
$$;

-- Class (b): rewrites the rows of the places `places` (NULL: every place) to what geometry gives,
-- writing only what differs, and answers how many rows it wrote or removed. Left out:
-- - a mutual pair, which the near-places pass asks as one place or two (found_by outline);
-- - a pair a part relation links, either way: the Roland is a part of Bremen's marketplace;
-- - a pair the near-places pass holds open, merged or answered part of, since whether two places
--   are one is asked before either lies within the other;
-- - a pair a curator answered two places on a question of lying within (found_by within, the
--   curator's "Not within it") or of one outline (found_by outline): one store of a pair's
--   answers (ADR-0225 decision 22). A pair two places only because their names are alike still
--   lies within: Saint Basil's Cathedral on Red Square, in the Kremlin and Red Square site.
-- The near-places drain calls it after it has written its proposals (drainPairing), over the
-- places it pairs again, so a change of a pin, an outline, a part, an offer or an answer reaches
-- it the way it reaches the pairing.
CREATE OR REPLACE FUNCTION refresh_lies_within(places integer[]) RETURNS integer
LANGUAGE sql AS $$
  WITH wanted AS MATERIALIZED (
    SELECT c.inner_id, c.outer_id, c.basis
      FROM lies_within_candidates(places) c
     WHERE c.basis <> 'mutual'
       AND NOT EXISTS (SELECT 1 FROM experience_parts p
                        WHERE (p.whole_id, p.part_id) IN ((c.outer_id, c.inner_id), (c.inner_id, c.outer_id)))
       AND NOT EXISTS (SELECT 1 FROM experience_merge_proposals q
                        WHERE q.place_a = LEAST(c.inner_id, c.outer_id) AND q.place_b = GREATEST(c.inner_id, c.outer_id)
                          AND (q.answer IS NULL OR q.answer IN ('one', 'part_of')
                               OR (q.answer = 'two' AND q.found_by IN ('within', 'outline'))))
  ), gone AS (
    DELETE FROM experience_lies_within lw
     WHERE (places IS NULL OR lw.inner_id = ANY (places) OR lw.outer_id = ANY (places))
       AND NOT EXISTS (SELECT 1 FROM wanted w WHERE w.inner_id = lw.inner_id AND w.outer_id = lw.outer_id)
    RETURNING 1
  ), moved AS (
    UPDATE experience_lies_within lw SET basis = w.basis
      FROM wanted w
     WHERE w.inner_id = lw.inner_id AND w.outer_id = lw.outer_id AND w.basis <> lw.basis
    RETURNING 1
  ), added AS (
    INSERT INTO experience_lies_within (inner_id, outer_id, basis)
    SELECT w.inner_id, w.outer_id, w.basis FROM wanted w
     WHERE NOT EXISTS (SELECT 1 FROM experience_lies_within lw WHERE lw.inner_id = w.inner_id AND lw.outer_id = w.outer_id)
    ON CONFLICT (inner_id, outer_id) DO NOTHING
    RETURNING 1
  )
  SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM moved) + (SELECT count(*) FROM added))::integer;
$$;

-- Class (b): what lies within what follows the inputs the pairing does not read, marking the places
-- for the drain that refreshes it (place_pin_marks_pairing() marks the ground): a kind record's
-- type, which says whether a place may lie within another by its point (a square may not), and a
-- pair's answer, which keeps the pair apart or gives it back. One function for each table, since each reads its own table's columns.
CREATE OR REPLACE FUNCTION lies_within_type_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO experience_pairing_due (experience_id) VALUES (NEW.experience_id)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

-- Class (b): the pair's two places, for an answer given or taken back, and for a pair asked on one
-- outline: an open pair lies within nothing, and its answer says whether it may.
CREATE OR REPLACE FUNCTION lies_within_answer_mark() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO experience_pairing_due (experience_id) VALUES (NEW.place_a), (NEW.place_b)
  ON CONFLICT (experience_id) DO UPDATE SET marked_at = now();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_lies_within_type_marks ON source_records;
CREATE TRIGGER trg_lies_within_type_marks
    AFTER UPDATE OF type ON source_records
    FOR EACH ROW WHEN (NEW.kind_id IS NOT NULL AND OLD.type IS DISTINCT FROM NEW.type)
    EXECUTE FUNCTION lies_within_type_mark();

DROP TRIGGER IF EXISTS trg_lies_within_answer_marks ON experience_merge_proposals;
CREATE TRIGGER trg_lies_within_answer_marks
    AFTER INSERT OR UPDATE OF answer ON experience_merge_proposals
    FOR EACH ROW WHEN (NEW.answer IS NOT NULL OR NEW.taken_back_at IS NOT NULL OR NEW.found_by IN ('within', 'outline'))
    EXECUTE FUNCTION lies_within_answer_mark();
