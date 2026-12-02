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
COMMENT ON COLUMN experiences.shape IS 'What the record is on the ground (ADR-0218): point, area, line or none (met at its parts: a serial World Heritage site). Settled by place_ground() on every write, by default_shape() unless a curator pinned it (shape_pinned_by); a serial World Heritage site is none whatever is pinned.';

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
-- but a serial World Heritage site's. NULL: the default rule decides.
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
CREATE INDEX IF NOT EXISTS idx_experiences_pin ON experiences USING gist (pin) WHERE (pin IS NOT NULL);

-- The box an area or a line is framed by, [west, south, east, north] with west > east across the
-- antimeridian (geometry_focus()), and the zoom from which it reads on screen: set exactly where the
-- place traded its coordinate for its own outline or line, NULL everywhere else.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS extent double precision[];
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS shape_min_zoom smallint;
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_extent_ok;
ALTER TABLE experiences ADD CONSTRAINT experiences_extent_ok CHECK (extent IS NULL OR array_length(extent, 1) = 4);
ALTER TABLE experiences DROP CONSTRAINT IF EXISTS experiences_min_zoom_ok;
ALTER TABLE experiences ADD CONSTRAINT experiences_min_zoom_ok
    CHECK ((shape_min_zoom IS NULL OR shape_min_zoom BETWEEN 0 AND 22) AND (extent IS NOT NULL OR shape_min_zoom IS NULL));

-- A curator's coordinate the place gave up (ADR-0218 decision 5), to an outline or a line of its own
-- or as a record of shape none: kept here while the claim stays in curated_fields, and the first
-- point the place takes back when that goes. A curator who moved the Øresund Bridge's point onto its
-- deck gets that point back.
ALTER TABLE experiences ADD COLUMN IF NOT EXISTS claimed_location geometry(Point,4326);
COMMENT ON COLUMN experiences.claimed_location IS 'A curator''s coordinate the place gave up (ADR-0218 decision 5): to its own outline or line, or as a record of shape none. Taken back first when that goes, and dropped when the curator''s claim is released. Written by place_ground() alone.';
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

-- Class (b): the shape place_ground() keeps (ADR-0218 decision 3, ADR-0232 decision 1), in this
-- order. A place with parts and a World Heritage record is none, whatever a curator pinned: a serial
-- site is its components (Würzburg's two, 159 m apart). A pinned shape stands over every other rule.
-- Otherwise what the place's kinds say of its type, a line over an area over a point: a street or a
-- promenade is a line (Nevsky Prospect); a bridge, a tunnel, a dam or an aqueduct is a line where its
-- own line spans 1 km or more end to end, never its summed length (the Øresund Bridge spans 8,335 m;
-- Charles Bridge, 503 m, is a point drawn with its line); a square is an area (Palace Square). Then
-- the parts: a place with parts keeps the area or the none they gave it (an outlier part 44 km off
-- does not take a valley's coordinate away), and a point that gains them is none where they lie more
-- than 1 km apart and an area otherwise. Every other place is a point. The type words are the type
-- vocabularies of @tyr/shared/placeTypes. `line` is the line the write holds, which may be new.
CREATE OR REPLACE FUNCTION default_shape(place integer, line geometry, stated text, pinned boolean) RETURNS text
LANGUAGE sql STABLE AS $$
  WITH said AS MATERIALIZED (
    SELECT coalesce(array_agg(r.type) FILTER (WHERE r.type IS NOT NULL), '{}')::text[] AS types,
           coalesce(bool_or(r.source_id = 1), false) AS heritage
      FROM source_records r WHERE r.experience_id = place AND r.kind_id IS NOT NULL
  ),
  made AS MATERIALIZED (
    SELECT EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = place) AS of_parts
  )
  SELECT CASE
    WHEN made.of_parts AND said.heritage THEN 'none'
    WHEN pinned THEN stated
    WHEN said.types && ARRAY['street', 'promenade'] THEN 'line'
    WHEN said.types && ARRAY['bridge', 'tunnel', 'dam', 'aqueduct'] AND line IS NOT NULL
         AND ST_Length(ST_LongestLine(line, line)::geography) >= 1000 THEN 'line'
    WHEN said.types && ARRAY['square'] THEN 'area'
    WHEN made.of_parts AND stated IN ('area', 'none') THEN stated
    WHEN made.of_parts THEN CASE WHEN parts_lie_apart(place) THEN 'none' ELSE 'area' END
    ELSE 'point' END
    FROM said, made
$$;

-- Class (b): the point a place that must hold a coordinate again takes back (ADR-0218 decision 5),
-- and the point an outline or a line is tested against while it holds none: the coordinate a curator
-- claimed, where one is kept; else the point its kind records report, an admitted record's before a
-- refused one's, the kind with the lowest id first. The Canal du Midi's is its World Heritage record's.
CREATE OR REPLACE FUNCTION place_reference_point(place integer, claimed geometry) RETURNS geometry
LANGUAGE sql STABLE AS $$
  SELECT coalesce(claimed, (
    SELECT r.reported_location FROM source_records r
     WHERE r.experience_id = place AND r.kind_id IS NOT NULL AND r.reported_location IS NOT NULL
     ORDER BY r.admission = 'refused', r.kind_id, r.id
     LIMIT 1))
$$;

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

-- Class (b): a place's ground follows what it holds, on every insert and every write of its
-- coordinate, outline, line, shape or claims (ADR-0218 decisions 3 to 6), whoever writes: a run, a curator,
-- a part gained or lost. The shape is settled first (default_shape()), and a place no curator pinned
-- that has no point to stand at takes the shape what it holds allows (unlocated_shape()), so no write
-- leaves a point with no point. A record of shape none holds no coordinate; an area or a line whose
-- own outline or line it holds gives its coordinate up for it, a curator's to claimed_location, which
-- goes once the curator's claim on it is released; anything else keeps its coordinate, or takes back
-- its reference point where it holds none. The
-- pin, the box and the zoom are derived last from what stays, and no other writer sets them. The
-- Øresund Bridge holds its line and no coordinate; Palace Square holds its coordinate until its own
-- outline arrives.
CREATE OR REPLACE FUNCTION place_ground() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  point geometry;
  own geometry;
BEGIN
  IF NOT 'location' = ANY (NEW.curated_fields) THEN
    NEW.claimed_location := NULL;
  END IF;
  NEW.shape := default_shape(NEW.id, NEW.path, NEW.shape, NEW.shape_pinned_by IS NOT NULL);
  point := coalesce(NEW.location, place_reference_point(NEW.id, NEW.claimed_location));
  IF point IS NULL AND NEW.shape <> 'none' AND NEW.shape_pinned_by IS NULL THEN
    NEW.shape := unlocated_shape(NEW.shape, NEW.boundary, NEW.path);
  END IF;
  IF NEW.shape = 'none' OR ground_is_own(NEW.shape, NEW.boundary, NEW.path, NEW.curated_fields, point) THEN
    IF NEW.location IS NOT NULL AND 'location' = ANY (NEW.curated_fields) THEN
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
  NEW.shape_min_zoom := extent_min_zoom(NEW.extent);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_ground ON experiences;
CREATE TRIGGER trg_place_ground
    BEFORE INSERT OR UPDATE OF location, boundary, path, shape, shape_pinned_by, curated_fields, pin, extent, shape_min_zoom
    ON experiences
    FOR EACH ROW EXECUTE FUNCTION place_ground();

-- Class (b): the shape of the places `places` follows what its default reads from other tables, a
-- part gained or lost and a kind record's type (ADR-0218 decision 3): only where the default
-- differs, rewritten through place_ground(), which settles the shape and the coordinate in the
-- same write. A curator's pinned shape is read by default_shape() and stands.
CREATE OR REPLACE FUNCTION settle_place_shapes(places integer[]) RETURNS void
LANGUAGE sql AS $$
  UPDATE experiences e
     SET shape = e.shape, updated_at = now()
   WHERE e.id = ANY (places)
     AND e.shape IS DISTINCT FROM default_shape(e.id, e.path, e.shape, e.shape_pinned_by IS NOT NULL)
$$;

-- Class (b): a whole's shape follows its parts (ADR-0218 decision 3): a point that gains its first
-- part takes the shape its parts give it, an area whose parts spread past 1 km stays the area it was.
CREATE OR REPLACE FUNCTION place_shape_follows_new_parts() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM settle_place_shapes(ARRAY(SELECT DISTINCT n.whole_id FROM new_parts n));
  RETURN NULL;
END;
$$;

-- Class (b): a whole's shape follows its parts (ADR-0218 decision 3): a record that loses its last
-- part takes its default again, a point where it holds a coordinate to take back.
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
