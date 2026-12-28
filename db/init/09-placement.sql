-- A place's regions (#2652, ADR-0197, ADR-0207, ADR-0232 decision 5, ADR-0227): which regions of
-- every world view a place is in, read from its ground and never from a point table. A place is
-- placed by its coordinate, its own outline, its own line, the nearest leaf where none of those is
-- held by a region, and, for a record of shape none, its kind records' reported points; a whole is
-- in its leaves' regions too. The Øresund Bridge is in Hovedstaden and Skåne by its line, Museum
-- Island in Berlin by its outline, Haghpat and Sanahin's site in Lori by its two monasteries. Placement
-- (backend/src/services/sync/regionAssignmentService.ts) writes where each place's ground lies
-- (experience_shape_regions); refresh_place_regions() writes each place's rows from those, reading
-- no geometry, so it runs inside a curator's transaction. A place's country is read from the same
-- rows under a point of view (place_countries(), 13-countries.sql) and is no stored fact.

-- The regions a place is in, one row per region, its parts' regions included (ADR-0197): the
-- automatic rows refresh_place_regions() writes from experience_shape_regions, and a curator's manual
-- row beside them (curationRegionController.ts, manualExperienceController.ts). Every reader asks it
-- through db/readerPredicates.ts. The Moscow Kremlin is in Moscow, Russia and Eastern Europe.
CREATE TABLE IF NOT EXISTS experience_regions (
    id serial CONSTRAINT experience_regions_pkey PRIMARY KEY,
    experience_id integer NOT NULL
        CONSTRAINT experience_regions_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    region_id integer NOT NULL
        CONSTRAINT experience_regions_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    assignment_type varchar(20) DEFAULT 'auto',
    assigned_by integer CONSTRAINT experience_regions_assigned_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz DEFAULT now(),
    -- Whether a reader finds the place here. offered: a holder a reader is shown puts it here.
    -- fallback: nothing of the place is shown to a reader anywhere (an arrival waiting for a curator,
    -- a place every kind's rule refused), and its ground puts it here. scope: only a holder a reader is
    -- not shown puts it here while one a reader is shown puts it elsewhere (a seventh temple of
    -- Malta's Megalithic Temples unread in Ċentrali). The last two are for curators only. A manual
    -- row is offered.
    listing varchar(8) NOT NULL DEFAULT 'offered'
        CONSTRAINT experience_regions_listing_check CHECK (listing IN ('offered', 'fallback', 'scope')),
    -- What a hand placement keeps when its region goes and no plain move exists (ADR-0219 decisions 6
    -- and 7): the name of the region it was made on, the change that moved it from there (its act,
    -- date and the divisions the region held, which the curator's card shows), and the regions offered
    -- in its place, while a curator is asked where it goes. Written by db/regionWriter.ts when an edit
    -- moves the row, the first ones kept through a later move, emptied by the curator's answer
    -- (controllers/experience/handPlacements.ts). A region an outline redrawn asks about keeps its
    -- name and records no change.
    former_region_name varchar(255),
    former_change_id integer
        CONSTRAINT experience_regions_former_change_id_fkey REFERENCES region_changes(id) ON DELETE SET NULL,
    offered_region_ids integer[],
    -- On a manual row, the regions of the other world views this placement lists the place in, while a
    -- curator is asked about it too: the edit that asked moved the row, and it lists the place where it
    -- did before (11-hand-placement.sql). An id of a region since deleted stays, and lists nothing.
    listed_region_ids integer[],
    CONSTRAINT experience_regions_listed_by_hand
        CHECK (listed_region_ids IS NULL OR assignment_type IS NOT DISTINCT FROM 'manual'),
    CONSTRAINT experience_regions_experience_id_region_id_key UNIQUE (experience_id, region_id),
    CONSTRAINT experience_regions_manual_offered_check
        CHECK (assignment_type IS DISTINCT FROM 'manual' OR listing = 'offered')
);
COMMENT ON TABLE experience_regions IS 'The regions a place is in, its parts'' regions included (ADR-0197, ADR-0232 decision 5): automatic rows written by refresh_place_regions() from where the place''s ground lies, and a curator''s manual rows written by curationRegionController.ts and manualExperienceController.ts.';
COMMENT ON COLUMN experience_regions.assignment_type IS 'auto: written by refresh_place_regions(); manual: a curator put the place here.';
COMMENT ON COLUMN experience_regions.listing IS 'offered: a holder a reader is shown puts the place here, and readers list it here. fallback: nothing of the place is shown to a reader anywhere, and its ground puts it here. scope: only a holder a reader is not shown puts it here while one a reader is shown puts it elsewhere. fallback and scope are for curators only. A manual row is offered (ADR-0197).';
COMMENT ON COLUMN experience_regions.listed_region_ids IS 'On a manual row, the regions of every other world view this one placement lists the place in (ADR-0219 decision 7), written by refresh_place_named_regions(). A placement a curator is asked about keeps the list it had, so it lists the place nowhere new and drops it nowhere until the answer. Null: not read yet, or an automatic row.';
CREATE INDEX IF NOT EXISTS idx_experience_regions_experience ON experience_regions USING btree (experience_id);
-- A region's rows with the columns a reader's test reads, so a read that starts from a region reads
-- none of them from the table (#2283).
CREATE INDEX IF NOT EXISTS idx_experience_regions_region_listing
    ON experience_regions USING btree (region_id) INCLUDE (experience_id, listing);
-- The hand placements, a handful among the automatic rows: a region edit reads those around it.
CREATE INDEX IF NOT EXISTS idx_experience_regions_manual
    ON experience_regions USING btree (region_id) WHERE (assignment_type = 'manual');
CREATE INDEX IF NOT EXISTS idx_experience_regions_asking
    ON experience_regions USING btree (region_id) WHERE (offered_region_ids IS NOT NULL);

-- Where each place's own ground lies, one row per region and basis, each leaf with the regions above
-- it (ADR-0207, ADR-0232 decision 5): point, the regions holding its coordinate; area, the leaves its
-- own outline lies in; line, the leaves its line crosses or its ends lie on; nearest, the leaf nearest
-- ground no leaf holds, a coordinate, an outline, a line or a line's end; record, the leaves of a record of shape none's kind records' points; named, the
-- regions a curator's hand placement lists the place in: those above its own, and the covering ones of
-- every other view with those above them (ADR-0219 decision 7).
-- No basis reads a country a source names (ADR-0252): a record with ground is tied to regions by its
-- ground alone.
-- Written by refresh_place_shape_regions(), which placement calls, since each basis reads geometry,
-- and the named rows by refresh_place_named_regions() (11-hand-placement.sql), which reads bricks;
-- read by refresh_place_regions(), so a refresh reads none.
CREATE TABLE IF NOT EXISTS experience_shape_regions (
    experience_id integer NOT NULL
        CONSTRAINT experience_shape_regions_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    region_id integer NOT NULL
        CONSTRAINT experience_shape_regions_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    basis varchar(8) NOT NULL
        CONSTRAINT experience_shape_regions_basis_check CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'named')),
    CONSTRAINT experience_shape_regions_pkey PRIMARY KEY (experience_id, region_id, basis)
);
COMMENT ON TABLE experience_shape_regions IS 'The regions a place''s coordinate, outline, line, nearest leaf or kind records'' points put it in, with the regions above (ADR-0207, ADR-0232 decision 5, ADR-0252), and those a hand placement lists it in: the regions above its own, and the covering regions of every other view (named, ADR-0219 decision 7): written by refresh_place_shape_regions() and refresh_place_named_regions(), read by refresh_place_regions().';
CREATE INDEX IF NOT EXISTS idx_experience_shape_regions_region ON experience_shape_regions USING btree (region_id);

-- Class (c): which regions of a world view hold each point, a geometry test over many points in one
-- statement (ADR-0054). The leaves first, through their pieces (region_geom_pieces), and the whole
-- leaf only for a point on the cut between two pieces; then the other regions, through their GiST
-- index, only for a point no leaf holds, and among those a leaf before any region above it. A point
-- a few dozen metres off a coast lies in its country and in no leaf of it (Juno Beach, Delos), and a
-- non-leaf whose outline covers a point a leaf outside it holds gets no row (St Peter's is in
-- Vatican City, not in Italy). The other regions are tested one region's points at a time, so a
-- region's geometry is prepared once for its points. Asked by placement and by a review card asking
-- where a proposed coordinate would be placed (regionsHoldingPoints).
CREATE OR REPLACE FUNCTION point_regions(ids integer[], points geometry[], world_view integer)
RETURNS TABLE (point_id integer, region_id integer)
LANGUAGE sql STABLE AS $$
  WITH asked AS MATERIALIZED (
    SELECT t.id, t.location FROM unnest(ids, points) AS t(id, location) WHERE t.location IS NOT NULL),
  leaf_hits AS MATERIALIZED (
    SELECT DISTINCT a.id AS point_id, p.region_id
      FROM asked a
      JOIN region_geom_pieces p ON p.geom && a.location AND ST_Intersects(p.geom, a.location)
      JOIN regions leaf ON leaf.id = p.region_id AND leaf.world_view_id = world_view AND leaf.is_leaf AND NOT leaf.ended
     WHERE ST_Contains(p.geom, a.location)
        OR (SELECT ST_Contains(whole.geom, a.location) FROM regions whole WHERE whole.id = p.region_id)),
  candidates AS MATERIALIZED (
    SELECT r.id AS region_id, array_agg(a.id) AS point_ids, array_agg(a.location) AS locations
      FROM asked a
      JOIN regions r ON r.geom && a.location
     WHERE r.world_view_id = world_view AND NOT r.ended
       AND a.id NOT IN (SELECT h.point_id FROM leaf_hits h)
       AND NOT (r.is_leaf AND EXISTS (SELECT 1 FROM region_geom_pieces cut WHERE cut.region_id = r.id))
     GROUP BY r.id),
  whole_hits AS MATERIALIZED (
    SELECT x.id AS point_id, r.id AS region_id, r.is_leaf
      FROM candidates c
      JOIN regions r ON r.id = c.region_id
     CROSS JOIN LATERAL unnest(c.point_ids, c.locations) AS x(id, location)
     WHERE ST_Contains(r.geom, x.location))
  SELECT h.point_id, h.region_id FROM leaf_hits h
  UNION ALL
  SELECT w.point_id, w.region_id FROM whole_hits w
   WHERE w.is_leaf OR NOT EXISTS (SELECT 1 FROM whole_hits l WHERE l.point_id = w.point_id AND l.is_leaf)
$$;
COMMENT ON FUNCTION point_regions(integer[], geometry[], integer) IS 'The regions of one world view holding each point: its leaves through their pieces, and the other regions only for a point no leaf holds (ADR-0054). What placement places a coordinate by, and what a review card asks of a proposed one.';

-- Class (c): the regions of one world view the places' coordinates lie in (basis point), by
-- point_regions(): the Uffizi in Toscana, Juno Beach in France though in no leaf of it. A place
-- folded into another by a merge is placed nowhere.
CREATE OR REPLACE FUNCTION place_point_regions(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  SELECT pr.point_id, pr.region_id, 'point'
    FROM (SELECT array_agg(e.id ORDER BY e.id) AS ids, array_agg(e.location ORDER BY e.id) AS points
            FROM experiences e
           WHERE (places IS NULL OR e.id = ANY(places)) AND e.location IS NOT NULL AND e.merged_into_id IS NULL) own
   CROSS JOIN LATERAL point_regions(own.ids, own.points, world_view) pr
$$;
COMMENT ON FUNCTION place_point_regions(integer[], integer) IS 'The regions of one world view holding these places'' coordinates (NULL: every place), as point_regions() places a point (ADR-0232 decision 5).';

-- Class (c): the regions of one world view each place's past positions that meet the days lie in
-- (#2893, ADR-0225 decision 19), every region above them included, by point_regions(), as
-- placement places a coordinate: the Arch of Neutrality's old site in central Ashgabat as of 2005,
-- the Temple of Taffeh's in Nubia as of 1960. Asked by a read as of a past date
-- (backend/src/db/pastPositions.ts), which takes the places at today's site from experience_regions
-- on the days no past position covers. Few places hold one, so it reads no stored placement.
CREATE OR REPLACE FUNCTION past_position_regions(world_view integer, first_day integer, last_day integer)
RETURNS TABLE (experience_id integer, region_id integer)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE meeting AS MATERIALIZED (
    SELECT p.id, p.experience_id, p.location
      FROM place_periods p
     WHERE p.says = 'sited' AND public.period_meets(p.from_first, p.ended, p.until_last, first_day, last_day)),
  sited AS MATERIALIZED (
    -- Each point by its period's own id: point_regions() decides a point's fallback by its id, so
    -- two sites of one place that meet the days are placed each on its own.
    SELECT array_agg(m.id) AS ids, array_agg(m.location) AS points FROM meeting m),
  above AS (
    SELECT m.experience_id, pr.region_id
      FROM sited s CROSS JOIN LATERAL point_regions(s.ids, s.points, world_view) pr
      JOIN meeting m ON m.id = pr.point_id
    UNION
    SELECT a.experience_id, r.parent_region_id
      FROM above a JOIN regions r ON r.id = a.region_id
     WHERE r.parent_region_id IS NOT NULL)
  SELECT a.experience_id, a.region_id FROM above a
$$;
COMMENT ON FUNCTION past_position_regions(integer, integer, integer) IS 'The regions of one world view each place''s past positions that meet the days lie in, with every region above them (#2893, ADR-0225 decision 19): what a read as of a past date places a moved place by.';

-- Class (c): the leaves of one world view the places' own outlines (area) and lines (line) lie in,
-- by the leaf's pieces (ADR-0207): a line in each leaf holding 1 % of its length, an outline in each
-- leaf holding 1 % of it. An outline no leaf holds 1 % of, mostly at sea, is placed by the land it
-- covers, in each leaf holding 1 % of the part of it the leaves hold (ADR-0252): the Great Barrier
-- Reef, under 1 % of whose outline is land, in the coastal leaves of Queensland holding a share of
-- that land, and Papahānaumokuākea in the leaf of Hawaii and in that of Midway's atoll. An outline a
-- leaf does hold 1 % of keeps that floor, so a sliver of a neighbour's coast does not place it: the
-- Lower Saxony Wadden Sea's part beside Hamburg's islands is in Niedersachsen, whose 2.3 % of it is
-- most of its land, and not in Hamburg, whose 0.4 % of it is the rest. Area when the outline is its own (outline_reaches_place, tested against its coordinate, else its
-- pin: an area that traded its coordinate for its outline is pinned on it, ADR-0218 decision 11), so
-- the Pergamon Altar's outline, the ancient city's in Turkey, places nothing. The Theban Necropolis
-- is in Luxor and Qina, the Øresund Bridge in Hovedstaden and Skåne. A share is of area or length in
-- square degrees or degrees, measured between pieces of the outline and of the leaf, since the Great
-- Barrier Reef's 30,000 vertices read again for each of 2,000 pieces are most of the time a whole
-- catalogue's outlines take; and no country a source names holds a share back (ADR-0252): Preah
-- Vihear's outline is in Si Sa Ket by the 14.8 % of it GADM's line puts there, until the territory set's line
-- says otherwise.
CREATE OR REPLACE FUNCTION place_drawn_regions(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH scope AS MATERIALIZED (
    SELECT e.id, coalesce(e.location, e.pin) AS location, e.boundary, ST_Area(e.boundary) AS outline_area,
           e.path, ST_Length(e.path) AS path_length
      FROM experiences e
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.merged_into_id IS NULL
       AND (e.boundary IS NOT NULL OR e.path IS NOT NULL)),
  cut AS MATERIALIZED (
    SELECT s.id, s.outline_area, ST_Subdivide(s.boundary, 1024) AS geom
      FROM scope s
     WHERE s.boundary IS NOT NULL AND outline_reaches_place(s.boundary, s.location)),
  held AS (
    SELECT c.id, p.region_id, sum(ST_Area(ST_Intersection(p.geom, c.geom))) AS area, max(c.outline_area) AS whole
      FROM cut c
      JOIN region_geom_pieces p ON p.geom && c.geom AND ST_Intersects(p.geom, c.geom)
      JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended
     GROUP BY c.id, p.region_id)
  SELECT shares.id, shares.region_id, 'area'
    FROM (SELECT held.id, held.region_id, held.area, held.whole,
                 sum(held.area) OVER (PARTITION BY held.id) AS land,
                 bool_or(held.area >= 0.01 * held.whole) OVER (PARTITION BY held.id) AS on_land
            FROM held) shares
   WHERE shares.area > 0
     AND shares.area >= 0.01 * CASE WHEN shares.on_land THEN shares.whole ELSE shares.land END
  UNION ALL
  SELECT s.id, p.region_id, 'line'
    FROM scope s
    JOIN region_geom_pieces p ON p.geom && s.path AND ST_Intersects(p.geom, s.path)
    JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended
   WHERE s.path IS NOT NULL
   GROUP BY s.id, p.region_id
  HAVING sum(ST_Length(ST_Intersection(p.geom, s.path))) >= 0.01 * max(s.path_length)
$$;
COMMENT ON FUNCTION place_drawn_regions(integer[], integer) IS 'The leaves of one world view these places'' own outlines (area) and lines (line) lie in: 1 % of a line''s length, 1 % of an outline, and of an outline no leaf holds 1 % of, 1 % of the part of it the leaves hold (ADR-0207, ADR-0252).';

-- Class (c): how far, in degrees at a latitude, a leaf may lie from a place's ground and still decide
-- which leaf is nearest it: 1.5 times the 25 km a nearest leaf is taken within, so any other leaf near
-- enough to leave the ground between two is found. What placement searches the leaves within, and what
-- a region that closes or opens marks the places within (places_around_region(), 19-derived-at-commit.sql).
CREATE OR REPLACE FUNCTION nearest_leaf_reach(latitude double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT 37500 / 110000.0 / greatest(cos(radians(latitude)), 0.05) $$;
COMMENT ON FUNCTION nearest_leaf_reach(double precision) IS 'How far, in degrees at this latitude, a leaf may lie from a place''s ground and still decide which leaf is nearest it: 37.5 km (ADR-0207, ADR-0252).';

-- Class (c): how far, in metres on the sphere, each ground lies from the leaves of one world view that
-- may be nearest it: 0 where a leaf touches it. A key's grounds are the pieces of one place's ground.
-- Every leaf that is the nearest to a key within 25 km, or lies within 1.5 times the nearest one's
-- distance, is given with its distance; a leaf farther off may be left out, or given a distance above
-- that. A distance on the sphere costs forty times one in degrees, and some hundred pieces of a coast
-- lie within reach of a ground, so the pieces are first told apart in degrees, their longitudes scaled
-- to the ground's latitude. Within 0.35 degrees of the ground (38 km) a kilometre is between near and
-- far of what those say, by how much a degree of longitude shrinks there (110.5 to 111.7 km a degree
-- of latitude), and one kilometre is given for a long straight edge, which bends on the sphere.
CREATE OR REPLACE FUNCTION leaves_in_reach(keys integer[], grounds geometry[], world_view integer)
RETURNS TABLE (key integer, region_id integer, metres double precision)
LANGUAGE sql STABLE AS $$
  WITH ground AS MATERIALIZED (
    SELECT g.key, g.geom, lat.scale, nearest_leaf_reach(ST_Y(ST_PointOnSurface(g.geom))) AS reach,
           110.5 * least(1, cos(radians(least(lat.most, 90))) / lat.scale) AS near_km,
           111.7 * greatest(1, cos(radians(lat.least)) / lat.scale) AS far_km
      FROM unnest(keys, grounds) AS g(key, geom)
     CROSS JOIN LATERAL (
       SELECT greatest(abs(ST_YMin(g.geom)), abs(ST_YMax(g.geom))) + 0.35 AS most,
              greatest(greatest(ST_YMin(g.geom), -ST_YMax(g.geom)) - 0.35, 0) AS least,
              greatest(cos(radians(ST_YMin(g.geom) + ST_YMax(g.geom)) / 2), 0.05) AS scale) lat),
  apart AS MATERIALIZED (
    SELECT g.key, p.region_id, g.geom AS ground, p.geom AS piece, g.near_km * d.degrees AS near, g.far_km * d.degrees AS far
      FROM ground g
      JOIN region_geom_pieces p ON ST_DWithin(p.geom, g.geom, g.reach)
      JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended
     CROSS JOIN LATERAL (
       SELECT ST_Distance(ST_Scale(p.geom, g.scale, 1), ST_Scale(g.geom, g.scale, 1)) AS degrees) d),
  nearest AS (
    SELECT a.*, min(a.far) OVER (PARTITION BY a.key, a.region_id) AS leaf_far, min(a.far) OVER (PARTITION BY a.key) AS key_far
      FROM apart a)
  SELECT n.key, n.region_id,
         min(CASE WHEN ST_Intersects(n.piece, n.ground) THEN 0
                  ELSE ST_Distance(n.ground::geography, n.piece::geography) END)
    FROM nearest n
   WHERE n.near <= n.leaf_far + 1 AND n.near <= 1.5 * n.key_far + 1
   GROUP BY n.key, n.region_id
$$;
COMMENT ON FUNCTION leaves_in_reach(integer[], geometry[], integer) IS 'How far, in metres, each ground (its pieces share a key) lies from each leaf of the world view that may be the nearest to it or within 1.5 times the nearest one''s distance; 0 where the leaf touches it (ADR-0207, ADR-0252). What place_line_end_regions() and place_nearest_regions() rank.';

-- Class (c): the leaves of one world view the ends of the places' own lines lie on (line), and an end
-- on no leaf in the leaf nearest it within 25 km when no other leaf lies within 1.5 times that
-- distance (nearest), as the nearest leaf of other ground (ADR-0207, ADR-0252). A bridge's line
-- over a strait holds a share of neither shore, and its ends place it on both: Confederation Bridge
-- in New Brunswick, where one end lies, and in Prince Edward Island, 20 m off whose coast GADM leaves
-- the other. An end as near two leaves places nothing. The ends are the boundary of the line, so two
-- lines meeting end to end make no end where they meet; a stop a source states would place the line
-- the same way, and no source states one yet. An end that touches a leaf is looked for no farther:
-- nearly every end does, and the nearest leaves of each would cost most of the time.
CREATE OR REPLACE FUNCTION place_line_end_regions(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH ends AS MATERIALIZED (
    SELECT e.id, row_number() OVER ()::integer AS n, line_end.geom
      FROM experiences e
     CROSS JOIN LATERAL ST_Dump(ST_Boundary(e.path)) line_end
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.path IS NOT NULL AND e.merged_into_id IS NULL),
  touched AS MATERIALIZED (
    SELECT DISTINCT ends.id, ends.n, p.region_id
      FROM ends
      JOIN region_geom_pieces p ON p.geom && ends.geom AND ST_Intersects(p.geom, ends.geom)
      JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended),
  ranked AS (
    SELECT ends.id, near.region_id, near.metres,
           lead(near.metres) OVER (PARTITION BY near.key ORDER BY near.metres) AS next_metres,
           row_number() OVER (PARTITION BY near.key ORDER BY near.metres) AS k
      FROM (SELECT array_agg(e.n) AS keys, array_agg(e.geom) AS grounds FROM ends e WHERE e.n NOT IN (SELECT t.n FROM touched t)) off
     CROSS JOIN LATERAL leaves_in_reach(off.keys, off.grounds, world_view) near
      JOIN ends ON ends.n = near.key)
  SELECT touched.id, touched.region_id, 'line' FROM touched UNION
  SELECT ranked.id, ranked.region_id, 'nearest' FROM ranked
   WHERE ranked.k = 1 AND ranked.metres <= 25000 AND (ranked.next_metres IS NULL OR ranked.next_metres > 1.5 * ranked.metres)
$$;
COMMENT ON FUNCTION place_line_end_regions(integer[], integer) IS 'The leaves of one world view the ends of these places'' own lines lie on (line), else each end''s nearest leaf within 25 km, when no other lies within 1.5 times that distance (nearest) (ADR-0207, ADR-0252).';

-- Class (c): for a place with a pin that none of its coordinate, outline or line puts in a leaf of the
-- world view (unplaced, the places they do place), the leaf nearest its ground within 25 km, when no
-- other leaf lies within 1.5 times that distance (ADR-0207, ADR-0232 decision 5, ADR-0252): its
-- coordinate, its own outline and its line, an outline that touches no leaf or a line that holds
-- none by 1 % measured from itself, never from a point a source reports for it. The Island of Gorée,
-- 14 m off Dakar, is in Dakar; a reef's outline 10 km off a coast in the coast's leaf; an outline in
-- a hole of the layer in the leaf around it. Ground as near two leaves (a strait: the Oresund Connection's pin, 3.2 km from
-- Hovedstaden and 4.4 km from Skåne) or past every leaf's reach (Malpelo, 355 km out) is placed
-- nowhere, and a curator places it by hand (ADR-0252). The ground is cut into pieces of at most 256
-- vertices, as the leaves are, so each distance is between two small shapes and a large outline at
-- sea is measured piece by piece; a piece touching a leaf is at 0 without a distance on the sphere.
CREATE OR REPLACE FUNCTION place_nearest_regions(places integer[], world_view integer, placed integer[])
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH unheld AS MATERIALIZED (
    SELECT e.id, e.location,
           CASE WHEN e.boundary IS NOT NULL AND outline_reaches_place(e.boundary, coalesce(e.location, e.pin))
                THEN e.boundary END AS outline,
           e.path
      FROM experiences e
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.pin IS NOT NULL AND e.merged_into_id IS NULL
       AND e.id NOT IN (SELECT unnest(placed))
       AND EXISTS (SELECT 1 FROM unnest(ARRAY[e.location, e.boundary, e.path]) AS g(geom)
                     JOIN regions l ON l.geom && ST_Expand(g.geom, nearest_leaf_reach(greatest(ST_YMax(g.geom), -ST_YMin(g.geom))))
                    WHERE l.world_view_id = world_view AND l.is_leaf AND NOT l.ended)),
  ground AS MATERIALIZED (
    SELECT unheld.id, piece.geom
      FROM unheld
     CROSS JOIN LATERAL (
       SELECT unheld.location AS geom WHERE unheld.location IS NOT NULL
       UNION ALL SELECT ST_Subdivide(unheld.outline, 256) WHERE unheld.outline IS NOT NULL
       UNION ALL SELECT ST_Subdivide(unheld.path, 256) WHERE unheld.path IS NOT NULL) piece),
  reach AS (
    SELECT near.key AS id, near.region_id, near.metres
      FROM (SELECT array_agg(ground.id) AS keys, array_agg(ground.geom) AS grounds FROM ground) asked
     CROSS JOIN LATERAL leaves_in_reach(asked.keys, asked.grounds, world_view) near),
  ranked AS (
    SELECT reach.id, reach.region_id, reach.metres,
           lead(reach.metres) OVER (PARTITION BY reach.id ORDER BY reach.metres) AS next_metres,
           row_number() OVER (PARTITION BY reach.id ORDER BY reach.metres) AS n
      FROM reach)
  SELECT ranked.id, ranked.region_id, 'nearest'
    FROM ranked
   WHERE ranked.n = 1 AND ranked.metres <= 25000
     AND (ranked.next_metres IS NULL OR ranked.next_metres > 1.5 * ranked.metres)
$$;
COMMENT ON FUNCTION place_nearest_regions(integer[], integer, integer[]) IS 'For a place with a pin no leaf holds by its ground, the leaf nearest its ground (its coordinate, its own outline, its line) within 25 km, when no other leaf lies within 1.5 times that distance (ADR-0207, ADR-0252).';

-- Class (c): for a record of shape none, which holds no ground of its own (a serial site whose parts
-- are not read yet, a work cast more than once), the leaves holding the points its kind records
-- report, a refused record's left out (ADR-0207): Wudang in Hubei by its World Heritage record.
CREATE OR REPLACE FUNCTION place_record_regions(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT e.id, p.region_id, 'record'
    FROM experiences e
    JOIN source_records m ON m.experience_id = e.id AND m.kind_id IS NOT NULL AND m.admission <> 'refused'
    JOIN region_geom_pieces p ON p.geom && m.reported_location AND ST_Intersects(p.geom, m.reported_location)
    JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended
   WHERE (places IS NULL OR e.id = ANY(places)) AND e.pin IS NULL AND e.merged_into_id IS NULL
$$;
COMMENT ON FUNCTION place_record_regions(integer[], integer) IS 'The leaves of one world view holding the points a record of shape none''s kind records report (ADR-0207).';

-- Class (c): the regions of world view `world_view` the places `places` (NULL: every place) are in
-- by their own ground, one basis per row, each with the regions above it, as placement takes them
-- (ADR-0054, ADR-0207, ADR-0232 decision 5, ADR-0252): point, area and line first, then the nearest
-- leaf for a place none of those puts anywhere in the view, and the kind records' points of a record
-- of shape none. No country a source names places a record with ground: Victoria Falls, pinned on the Zambian
-- bank, is in Zambia's Southern alone until it holds an outline. What refresh_place_shape_regions()
-- writes.
CREATE OR REPLACE FUNCTION place_shape_regions_expected(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE direct AS MATERIALIZED (
    SELECT g.experience_id, g.region_id, g.basis FROM place_point_regions(places, world_view) g
    UNION ALL
    SELECT g.experience_id, g.region_id, g.basis FROM place_drawn_regions(places, world_view) g
    UNION ALL
    SELECT g.experience_id, g.region_id, g.basis FROM place_line_end_regions(places, world_view) g),
  above (experience_id, region_id, basis) AS (
    SELECT d.experience_id, d.region_id, d.basis FROM direct d
    UNION
    SELECT n.experience_id, n.region_id, n.basis
      FROM place_nearest_regions(places, world_view, ARRAY(SELECT DISTINCT d.experience_id FROM direct d)) n
    UNION
    SELECT rec.experience_id, rec.region_id, rec.basis FROM place_record_regions(places, world_view) rec
    UNION
    SELECT above.experience_id, r.parent_region_id, above.basis
      FROM above JOIN regions r ON r.id = above.region_id
     WHERE r.parent_region_id IS NOT NULL)
  SELECT above.experience_id, above.region_id, above.basis FROM above
$$;
COMMENT ON FUNCTION place_shape_regions_expected(integer[], integer) IS 'The regions of one world view these places (NULL: every place) are in by their coordinate, outline, line, nearest leaf or kind records'' points, with the regions above (ADR-0207, ADR-0232 decision 5, ADR-0252): what refresh_place_shape_regions() writes.';

-- Class (b): every place that holds automatic rows or may need some: a place with a pin, a whole, a
-- place whose ground gives regions, a place holding an automatic row. What a refresh of every place
-- and the catalogue check place-regions-out-of-step go over.
CREATE OR REPLACE FUNCTION places_with_regions() RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(SELECT e.id FROM experiences e WHERE e.pin IS NOT NULL
               UNION SELECT prt.whole_id FROM experience_parts prt
               UNION SELECT esr.experience_id FROM experience_shape_regions esr
               UNION SELECT er.experience_id FROM experience_regions er
                      WHERE er.assignment_type IS DISTINCT FROM 'manual')
$$;
COMMENT ON FUNCTION places_with_regions() IS 'Every place that holds automatic experience_regions rows or may need some (ADR-0197): what refresh_place_regions(NULL) and the catalogue check place-regions-out-of-step go over.';

-- The places a change of `places` reaches: themselves and every whole above them, at any depth
-- (place_ancestors), whose rows their ground gives (a whole is in its leaves' regions, ADR-0211);
-- NULL names every place. What a refresh rewrites, and what its keys are taken for: the keys
-- refresh_whole_leaves() takes for the same change.
-- Class (b): the reach of the derivation refresh_place_regions() keeps.
CREATE OR REPLACE FUNCTION place_regions_reach(places integer[]) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN places IS NULL THEN places_with_regions() ELSE ARRAY(
    SELECT p FROM unnest(places) AS p WHERE p IS NOT NULL
    UNION
    SELECT place_ancestors(places)) END
$$;
COMMENT ON FUNCTION place_regions_reach(integer[]) IS 'These places and every whole above them; NULL names every place (ADR-0197, ADR-0211): what refresh_place_regions() rewrites and lock_place_regions() locks.';

-- Class (b): shares every world view's tree for the transaction, in id order (VIEW_TREE_LOCK,
-- backend/src/db/locks.ts), before the first region key is taken. A place's rows name regions of
-- every view, and a region edit holds its view's tree before it asks for a place's keys, so a writer
-- that held a key first and then came to the trees would wait for the edit while the edit waited for
-- it. lock_place_regions() calls it, so no writer has to remember the order. A transaction that
-- holds a tree of its own is such an edit and shares none: two edits of two views would otherwise
-- each hold one tree and wait for the other's. Shared keys never wait for each other.
CREATE OR REPLACE FUNCTION share_view_trees() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_locks l
              WHERE l.locktype = 'advisory' AND l.classid = 2833 AND l.objsubid = 2
                AND l.pid = pg_backend_pid() AND l.mode = 'ExclusiveLock' AND l.granted) THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(2833, v.id) FROM (SELECT id FROM world_views ORDER BY id) v;
END;
$$;
COMMENT ON FUNCTION share_view_trees() IS 'Shares every world view''s tree for the transaction before its first region key (#2833, #3351); a region edit, which holds a tree alone, shares none.';

-- Class (b): locks, for the transaction, the places a refresh of `places` would rewrite, before
-- anything is computed or written for them: one key per place among 1,024 under 1197, taken in key
-- order, as the identity registry takes its keys (ADR-0143). A key already held is held again at no
-- wait. The refresh takes them itself; a writer that writes a place's experience_regions row and then
-- refreshes it in the same transaction takes them first, so it never holds a row a refresh holding
-- the key waits for while waiting for that key (backend/src/db/locks.ts).
--
-- The reach is read again once the keys are held: a wait may have let a part relation commit that
-- adds a whole (a place made a part of a site while it was being placed). The keys it adds are taken
-- in turn, until the reach holds still. A key so added that is lower than one already held is taken
-- out of order; two transactions doing that over one pair of keys meet in a cycle, which Postgres
-- breaks by aborting one.
CREATE OR REPLACE FUNCTION lock_place_regions(places integer[]) RETURNS integer[]
LANGUAGE plpgsql AS $$
DECLARE
  affected integer[];
  held integer[] := ARRAY[]::integer[];
  wanted integer[];
  place_key integer;
BEGIN
  PERFORM share_view_trees();
  LOOP
    affected := place_regions_reach(places);
    wanted := ARRAY(SELECT DISTINCT p % 1024 FROM unnest(affected) AS p
                     WHERE NOT (p % 1024) = ANY(held) ORDER BY 1);
    EXIT WHEN cardinality(wanted) = 0;
    FOREACH place_key IN ARRAY wanted LOOP
      PERFORM pg_advisory_xact_lock(1197, place_key);
    END LOOP;
    held := held || wanted;
  END LOOP;
  RETURN affected;
END;
$$;
COMMENT ON FUNCTION lock_place_regions(integer[]) IS 'Locks for the transaction, in key order, the places a refresh of these would rewrite (ADR-0197), and returns them: what refresh_place_regions() takes before computing, and what a writer of a place''s experience_regions row takes before writing it.';

-- Class (b): whether a reader may be shown the place, read off its kind records (ADR-0232 decision
-- 5): one admitted and passed, read or published unread, the rule placeOfferedSql states for every
-- reader-facing read (backend/src/db/membership.ts), held to it by placeRegionsSchema.test.ts. A
-- place every kind record of which a kind's rule refused, as the Hollywood Walk of Fame's public art
-- and monument records are, is offered to nobody, and its rows are a curator's.
CREATE OR REPLACE FUNCTION place_offered(place integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM source_records m
                  WHERE m.experience_id = place AND m.kind_id IS NOT NULL
                    AND m.admission <> 'refused' AND m.curation_state <> 'pending')
$$;
COMMENT ON FUNCTION place_offered(integer) IS 'Whether some kind record of the place is admitted and passed, as placeOfferedSql has it (ADR-0232 decision 5): whether its own ground offers it to readers.';

-- Class (b): the holders of the places' rows, each with whether a reader is shown it: the place
-- itself, shown where a kind offers it (place_offered()) or a whole a kind offers shows it as one of
-- its leaves (the Temple of Karnak, which no kind lists, on Ancient Thebes' map), as leafOfferedSql
-- (backend/src/db/readerPredicates.ts) and lies_within_outer() ask it: a cast of The Burghers of
-- Calais that holds no passed record of its own is shown by nobody while the work waits for a
-- curator, and its rows are a curator's. Its leaves at any depth (whole_leaves, ADR-0211), each as
-- its whole shows it (whole_leaves.offered). Fujisan is held by its 25 places, the Oshino Hakkai
-- ponds among them once a curator nests them. A place folded into another by a merge holds nothing.
CREATE OR REPLACE FUNCTION place_region_holders(places integer[])
RETURNS TABLE (place_id integer, member_id integer, visible boolean)
LANGUAGE sql STABLE AS $$
  SELECT e.id, e.id, place_offered(e.id)
                     OR EXISTS (SELECT 1 FROM whole_leaves shown
                                 WHERE shown.leaf_id = e.id AND shown.offered AND place_offered(shown.whole_id))
    FROM experiences e WHERE e.id = ANY(places) AND e.merged_into_id IS NULL
  UNION ALL
  SELECT wl.whole_id, wl.leaf_id, wl.offered
    FROM whole_leaves wl
    JOIN experiences leaf ON leaf.id = wl.leaf_id AND leaf.merged_into_id IS NULL
   WHERE wl.whole_id = ANY(places)
$$;
COMMENT ON FUNCTION place_region_holders(integer[]) IS 'The places whose ground gives these places'' rows, themselves and their leaves, each with whether a reader is shown it (ADR-0211, ADR-0232 decision 5).';

-- Class (b): the automatic rows the places `places` are expected to hold, in one world view or in
-- all, with the listing each carries (ADR-0197, ADR-0207, ADR-0232 decision 5): the regions each
-- holder's ground gives (place_region_holders), listed as offered where a holder a reader may be
-- shown gives it. Where nothing offers the place to a reader in a world view, the leaves of its kind
-- records' points do (a serial site none of whose parts is read yet), and readers find it there
-- whenever they are shown the place at all. A hand placement (named) replaces none of those.
CREATE OR REPLACE FUNCTION place_regions_expected(places integer[], world_view integer DEFAULT NULL)
RETURNS TABLE (experience_id integer, region_id integer, listing text)
LANGUAGE sql STABLE AS $$
  WITH holders AS MATERIALIZED (SELECT h.place_id, h.member_id, h.visible FROM place_region_holders(places) h),
  placed AS MATERIALIZED (
    SELECT h.place_id, esr.region_id, r.world_view_id,
           bool_or(h.visible) AS visible, bool_or(h.visible AND esr.basis <> 'named') AS by_ground
      FROM holders h
      JOIN experience_shape_regions esr ON esr.experience_id = h.member_id AND esr.basis <> 'record'
                                       AND (esr.basis <> 'named' OR h.member_id = h.place_id)
      JOIN regions r ON r.id = esr.region_id
     WHERE world_view IS NULL OR r.world_view_id = world_view
     GROUP BY h.place_id, esr.region_id, r.world_view_id),
  -- Whether a holder a reader is shown puts the place anywhere in the view: a whole a kind offers
  -- whose parts no reader is shown yet is shown nowhere by them, so their regions are its fallback.
  seen AS (
    SELECT placed.place_id, placed.world_view_id, bool_or(placed.visible) AS any_visible
      FROM placed GROUP BY placed.place_id, placed.world_view_id),
  recorded AS MATERIALIZED (
    SELECT esr.experience_id AS place_id, esr.region_id, r.world_view_id
      FROM experience_shape_regions esr JOIN regions r ON r.id = esr.region_id
     WHERE esr.experience_id = ANY(places) AND esr.basis = 'record' AND (world_view IS NULL OR r.world_view_id = world_view)
       AND NOT EXISTS (SELECT 1 FROM placed
                        WHERE placed.place_id = esr.experience_id
                          AND placed.world_view_id = r.world_view_id AND placed.by_ground))
  SELECT COALESCE(placed.place_id, recorded.place_id), COALESCE(placed.region_id, recorded.region_id),
         CASE WHEN placed.visible OR recorded.place_id IS NOT NULL THEN 'offered'
              WHEN seen.any_visible
                   OR EXISTS (SELECT 1 FROM recorded here
                               WHERE here.place_id = placed.place_id AND here.world_view_id = placed.world_view_id)
              THEN 'scope' ELSE 'fallback' END
    FROM placed
    FULL JOIN recorded ON recorded.place_id = placed.place_id AND recorded.region_id = placed.region_id
    LEFT JOIN seen ON seen.place_id = placed.place_id AND seen.world_view_id = placed.world_view_id
$$;
COMMENT ON FUNCTION place_regions_expected(integer[], integer) IS 'The automatic experience_regions rows these places are expected to hold, in one world view or all (ADR-0197, ADR-0207, ADR-0232 decision 5): from where their ground and their leaves'' ground lie, else their kind records'' points. What refresh_place_regions() writes and the catalogue check place-regions-out-of-step compares.';

-- Class (b): rewrites the automatic rows of the places `places` and of every whole above them, as
-- place_regions_expected() makes them, in one world view or in all; NULL names every place. Writes
-- only what differs, so a second call writes nothing, and never touches a curator's manual row.
-- Returns how many rows it wrote or removed. The places are locked before their rows are computed,
-- whether they hold rows yet or not: two transactions placing two parts of a new whole would
-- otherwise each compute the whole's rows without the other's ground, and the later write would keep
-- its stale listing.
CREATE OR REPLACE FUNCTION refresh_place_regions(places integer[], world_view integer DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  affected integer[];
  written integer;
BEGIN
  affected := lock_place_regions(places);
  IF affected IS NULL OR cardinality(affected) = 0 THEN
    RETURN 0;
  END IF;

  WITH expected AS MATERIALIZED (
    SELECT x.experience_id, x.region_id, x.listing FROM place_regions_expected(affected, world_view) x
  ),
  removed AS (
    DELETE FROM experience_regions er
     USING regions r
     WHERE er.experience_id = ANY(affected) AND er.assignment_type IS DISTINCT FROM 'manual'
       AND r.id = er.region_id AND (world_view IS NULL OR r.world_view_id = world_view)
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.experience_id = er.experience_id AND x.region_id = er.region_id)
    RETURNING 1
  ),
  put AS (
    INSERT INTO experience_regions AS er (experience_id, region_id, assignment_type, listing)
    SELECT x.experience_id, x.region_id, 'auto', x.listing FROM expected x
     ORDER BY x.experience_id, x.region_id
    ON CONFLICT (experience_id, region_id) DO UPDATE SET listing = EXCLUDED.listing
     WHERE er.assignment_type IS DISTINCT FROM 'manual' AND er.listing IS DISTINCT FROM EXCLUDED.listing
    RETURNING 1
  )
  SELECT count(*)::integer INTO written FROM (SELECT 1 FROM removed UNION ALL SELECT 1 FROM put) AS w;
  RETURN written;
END;
$$;
COMMENT ON FUNCTION refresh_place_regions(integer[], integer) IS 'Rewrites the automatic experience_regions rows of these places and of every whole above them, as place_regions_expected() makes them (ADR-0197, ADR-0211); NULL names every place. Called by placement and by the triggers that follow a whole''s leaves and a kind record''s gate.';

-- Class (c): rewrites the experience_shape_regions rows of the places `places` (NULL: every place) in
-- one world view, as place_shape_regions_expected() makes them, writing only what differs, and
-- returns how many rows it wrote or removed. Placement calls it before refresh_place_regions(), which
-- reads the rows: under the places' region keys (lock_place_regions()), taken first, so a refresh
-- never reads a placement's rows half written.
CREATE OR REPLACE FUNCTION refresh_place_shape_regions(places integer[], world_view integer)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  written integer;
BEGIN
  PERFORM lock_place_regions(places);
  WITH expected AS MATERIALIZED (
    SELECT x.experience_id, x.region_id, x.basis FROM place_shape_regions_expected(places, world_view) x
  ),
  removed AS (
    DELETE FROM experience_shape_regions esr
     USING regions r
     WHERE r.id = esr.region_id AND r.world_view_id = world_view AND esr.basis <> 'named'
       AND (places IS NULL OR esr.experience_id = ANY(places))
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.experience_id = esr.experience_id AND x.region_id = esr.region_id
                          AND x.basis = esr.basis)
    RETURNING 1
  ),
  put AS (
    INSERT INTO experience_shape_regions (experience_id, region_id, basis)
    SELECT x.experience_id, x.region_id, x.basis FROM expected x
     ORDER BY x.experience_id, x.region_id, x.basis
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO written FROM (SELECT 1 FROM removed UNION ALL SELECT 1 FROM put) AS w;
  -- the leaves near each point, which the border ask reads, under the same keys (#2999)
  RETURN written + refresh_place_border_leaves(places, world_view);
END;
$$;
COMMENT ON FUNCTION refresh_place_shape_regions(integer[], integer) IS 'Rewrites the experience_shape_regions rows of these places (NULL: every place) in one world view, as place_shape_regions_expected() makes them, and in the world view the border ask reads their experience_border_leaves rows, under their region keys (ADR-0207, #2999). Called by placement before refresh_place_regions().';

-- Class (c): the rows the wholes `wholes` are expected to hold in whole_leaves (ADR-0206); NULL names
-- every whole. The walk down is place_ancestors()'s mirror, with the same path guard and depth. A leaf
-- is a place that is no whole itself, so a nested whole's leaves are its parent's too and the nested
-- whole is not; a place reached twice (a pond named a part of Fujisan and of Oshino Hakkai inside it)
-- is one row. Both ends are read from experiences, so a place being deleted, whose relations the
-- cascade has not reached yet, is no row. The planner reads the walk as some forty times its size,
-- and joined or hashed every test below over the whole catalogue for a refresh of one whole (65 ms
-- for the Rock Art's 758 leaves); each is a probe per row instead, written as a scalar subquery so no
-- plan turns it into a join. offered: a reader is shown the leaf: it stands today (placeStandsSql), and
-- where a record places it in a whole, one such record is listed (partRecordListedSql,
-- backend/src/db/membership.ts): a World Heritage line read and still given, a cast its source still
-- names, a curator's word. A leaf no record places in a whole, a Wikidata statement's part, is
-- offered by its standing alone. And some source's record of it is read (partReadSql,
-- backend/src/db/readerPredicates.ts): an arrival a curator named a part before anyone passed it
-- waits. Held to these by placeRegionsSchema.test.ts.
CREATE OR REPLACE FUNCTION whole_leaves_expected(wholes integer[])
RETURNS TABLE (whole_id integer, leaf_id integer, offered boolean)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE down (whole_id, place_id, path) AS (
    SELECT prt.whole_id, prt.part_id, ARRAY[prt.whole_id, prt.part_id]
      FROM experience_parts prt WHERE wholes IS NULL OR prt.whole_id = ANY(wholes)
    UNION ALL
    SELECT down.whole_id, prt.part_id, down.path || prt.part_id
      FROM down JOIN experience_parts prt ON prt.whole_id = down.place_id
     WHERE NOT prt.part_id = ANY(down.path) AND cardinality(down.path) <= 8),
  leaves AS (
    SELECT DISTINCT down.whole_id, down.place_id FROM down
     WHERE (SELECT true FROM experience_parts below WHERE below.whole_id = down.place_id LIMIT 1) IS NULL)
  SELECT leaves.whole_id, leaves.place_id,
         (SELECT leaf.stands_today FROM experiences leaf WHERE leaf.id = leaves.place_id)
         AND ((SELECT true FROM source_records rec
                WHERE rec.experience_id = leaves.place_id AND rec.whole_id <> rec.experience_id
                LIMIT 1) IS NULL
              OR (SELECT true FROM source_records rec
                   WHERE rec.experience_id = leaves.place_id AND rec.whole_id <> rec.experience_id
                     AND rec.admission <> 'refused' AND rec.curation_state <> 'pending'
                     AND rec.source_membership = 'present'
                   LIMIT 1) IS NOT NULL)
         AND COALESCE((SELECT bool_or(read_rec.curation_state <> 'pending') FROM source_records read_rec
                        WHERE read_rec.experience_id = leaves.place_id AND read_rec.source_id <> 11), TRUE)
    FROM leaves
   WHERE (SELECT true FROM experiences whole WHERE whole.id = leaves.whole_id) IS NOT NULL
     AND (SELECT true FROM experiences leaf WHERE leaf.id = leaves.place_id) IS NOT NULL
$$;
COMMENT ON FUNCTION whole_leaves_expected(integer[]) IS 'The whole_leaves rows these wholes are expected to hold; NULL names every whole (ADR-0206): what refresh_whole_leaves() writes and the catalogue check whole-leaves-out-of-step compares.';

-- A certification names exactly the places the curator reviewed (ADR-0269).
CREATE TABLE IF NOT EXISTS group_certifications (
    whole_id integer PRIMARY KEY REFERENCES experiences(id) ON DELETE CASCADE,
    members integer[] NOT NULL CHECK (cardinality(members) >= 2)
);
COMMENT ON TABLE group_certifications IS 'Active sets written by db/groupCertificationWriter.ts under the group lock. Read by whole_counted_expected() and withdrawn by refresh_whole_counted() when the set changes.';

-- Class (c): only a flat group of visitable places can have a curator total.
CREATE OR REPLACE FUNCTION certifiable_members(group_id integer) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT array_agg(p.part_id ORDER BY p.part_id)
    FROM experience_parts p
    JOIN experiences member ON member.id = p.part_id
    LEFT JOIN whole_leaves wl ON wl.whole_id = p.whole_id AND wl.leaf_id = p.part_id
   WHERE p.whole_id = group_id AND place_is_whole(group_id)
     AND NOT EXISTS (SELECT 1 FROM source_records r WHERE r.experience_id = group_id AND r.kind_id = 1)
     AND NOT EXISTS (SELECT 1 FROM experience_parts parent WHERE parent.part_id = group_id)
  HAVING count(*) >= 2 AND bool_and(p.reason IN ('curator', 'wikidata_part_of')
         AND member.merged_into_id IS NULL AND member.pin IS NOT NULL AND wl.offered IS TRUE
         AND NOT EXISTS (SELECT 1 FROM experience_parts child WHERE child.whole_id = p.part_id))
$$;
COMMENT ON FUNCTION certifiable_members(integer) IS 'Sorted direct members of a flat, top-level group outside World Heritage. NULL when an exact visitor count is unavailable (ADR-0269).';

-- Class (c): the rows the wholes `wholes` are expected to hold in whole_counted_places (ADR-0259
-- decision 5); NULL names every whole. Read off their whole_leaves rows, so called once those are
-- written. The places a whole counts are the target model's whole_leaves: a walk down from a site
-- over the parts its list names (a component, reason component) and, from a cast group itself, its
-- casts (copy), that goes through a part of shape none holding components of its own and stops at
-- any other, which counts as one (ADR-0218 decision 2): the Frontiers of the Roman Empire through a
-- serial part to its stretches, the Old City of Dubrovnik at its old town however far apart the
-- churches Wikidata statements put inside it stand, Pompei at Herculaneum and at the theatre
-- statements put inside Herculaneum, both on its list. A part a Wikidata statement or a curator
-- claims is never walked (ADR-0246 decision 3). The sites walked are those in the whole's line: the
-- whole itself, a whole above it and a place below it, so Hadrian's Wall, a part of the Frontiers by
-- a statement, counts the Frontiers' stretches a curator made its parts, and a whole that holds a
-- serial site counts the site's places; a place counted from a site above is one below the whole. A
-- site below the whole that another site's walk reaches is that walk's: a serial part passed through
-- adds nothing of its own, and a listed place with a shape of its own that holds a list of its own is
-- one place of the whole, as it is of the site whose list names it. A
-- component of a site outside the line counts nothing: the Old Town of Regensburg holding the Danube
-- Limes' fortress there reads no "1 of 1". Each counted place comes with the whole's leaves that
-- stand for it: itself where it is a leaf, else its own leaves among the whole's, so a component a
-- curator made a group of three chapels counts once, and a chapel under two components stands for
-- both. Same path guard and depth as place_ancestors(); the shape is read by a probe per row.
CREATE OR REPLACE FUNCTION whole_counted_expected(wholes integer[])
RETURNS TABLE (whole_id integer, place_id integer, leaf_id integer)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE counting AS (
    SELECT DISTINCT wl.whole_id FROM whole_leaves wl WHERE wholes IS NULL OR wl.whole_id = ANY(wholes)),
  below (whole_id, place_id, path) AS (
    SELECT counting.whole_id, prt.part_id, ARRAY[counting.whole_id, prt.part_id]
      FROM counting JOIN experience_parts prt ON prt.whole_id = counting.whole_id
    UNION ALL
    SELECT below.whole_id, prt.part_id, below.path || prt.part_id
      FROM below JOIN experience_parts prt ON prt.whole_id = below.place_id
     WHERE NOT prt.part_id = ANY(below.path) AND cardinality(below.path) <= 8),
  line (whole_id, site_id, side) AS (
    SELECT counting.whole_id, counting.whole_id, 'self' FROM counting
    UNION
    SELECT counting.whole_id, up.place_id, 'above'
      FROM counting CROSS JOIN LATERAL place_ancestors(ARRAY[counting.whole_id]) AS up(place_id)
    UNION
    SELECT below.whole_id, below.place_id, 'below' FROM below),
  walk (whole_id, site_id, side, place_id, path) AS (
    SELECT line.whole_id, line.site_id, line.side, prt.part_id, ARRAY[line.site_id, prt.part_id]
      FROM line JOIN experience_parts prt ON prt.whole_id = line.site_id
     WHERE prt.reason = 'component' OR (prt.reason = 'copy' AND line.side = 'self')
    UNION ALL
    SELECT walk.whole_id, walk.site_id, walk.side, prt.part_id, walk.path || prt.part_id
      FROM walk JOIN experience_parts prt ON prt.whole_id = walk.place_id AND prt.reason = 'component'
     WHERE (SELECT through.shape FROM experiences through WHERE through.id = walk.place_id) = 'none'
       AND NOT prt.part_id = ANY(walk.path) AND cardinality(walk.path) <= 8),
  counted AS (
    SELECT DISTINCT walk.whole_id, walk.place_id FROM walk
     WHERE walk.place_id <> walk.whole_id
       AND ((SELECT stop.shape FROM experiences stop WHERE stop.id = walk.place_id) <> 'none'
            OR (SELECT true FROM experience_parts further
                 WHERE further.whole_id = walk.place_id AND further.reason = 'component' LIMIT 1) IS NULL)
       AND CASE walk.side
             WHEN 'above' THEN (walk.whole_id, walk.place_id) IN (SELECT below.whole_id, below.place_id FROM below)
             WHEN 'below' THEN (walk.whole_id, walk.site_id) NOT IN (SELECT reached.whole_id, reached.place_id FROM walk reached)
             ELSE true END)
  SELECT counted.whole_id, counted.place_id, wl.leaf_id
    FROM counted JOIN whole_leaves wl ON wl.whole_id = counted.whole_id AND wl.leaf_id = counted.place_id
  UNION
  SELECT counted.whole_id, counted.place_id, wl.leaf_id
    FROM counted JOIN whole_leaves own ON own.whole_id = counted.place_id
    JOIN whole_leaves wl ON wl.whole_id = counted.whole_id AND wl.leaf_id = own.leaf_id
  UNION
  SELECT c.whole_id, member_id, member_id
    FROM group_certifications c CROSS JOIN LATERAL unnest(c.members) member_id
   WHERE (wholes IS NULL OR c.whole_id = ANY(wholes)) AND c.members = certifiable_members(c.whole_id)
$$;
COMMENT ON FUNCTION whole_counted_expected(integer[]) IS 'The whole_counted_places rows these wholes are expected to hold, read off their whole_leaves rows; NULL names every whole (ADR-0259 decision 5): what refresh_whole_counted() writes.';

-- Class (b): rewrites the whole_counted_places rows of the wholes `wholes`, as
-- whole_counted_expected() makes them from the whole_leaves rows already
-- written (ADR-0259 decision 5). Called by refresh_whole_leaves() (01-schema.sql), under
-- the keys it holds, once it has written those leaves, and by the triggers of what else the count
-- reads; writes only what differs, and returns how many rows it wrote or removed.
CREATE OR REPLACE FUNCTION refresh_whole_counted(wholes INTEGER[]) RETURNS INTEGER
LANGUAGE sql AS $$
  DELETE FROM group_certifications c
   WHERE c.whole_id = ANY(wholes) AND c.members IS DISTINCT FROM certifiable_members(c.whole_id);

  WITH expected AS MATERIALIZED (
    SELECT x.whole_id, x.place_id, x.leaf_id FROM whole_counted_expected(wholes) x
  ),
  removed AS (
    DELETE FROM whole_counted_places wc
     WHERE wc.whole_id = ANY(wholes)
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.whole_id = wc.whole_id AND x.place_id = wc.place_id AND x.leaf_id = wc.leaf_id)
    RETURNING 1
  ),
  put AS (
    INSERT INTO whole_counted_places (whole_id, place_id, leaf_id)
    SELECT x.whole_id, x.place_id, x.leaf_id FROM expected x
     WHERE NOT EXISTS (SELECT 1 FROM whole_counted_places stored
                        WHERE stored.whole_id = x.whole_id AND stored.place_id = x.place_id
                          AND stored.leaf_id = x.leaf_id)
     ORDER BY x.whole_id, x.place_id, x.leaf_id
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT ((SELECT count(*) FROM removed) + (SELECT count(*) FROM put))::integer
$$;
COMMENT ON FUNCTION refresh_whole_counted(INTEGER[]) IS 'Rewrites the whole_counted_places rows of these wholes, as whole_counted_expected() makes them from their whole_leaves rows (ADR-0259 decision 5); called by refresh_whole_leaves(), under its keys, once it has written the leaves, and by the triggers of what else the count reads.';

-- Class (b): a whole's leaves decide where it is (ADR-0211), and whether a leaf is shown decides
-- whether its own rows are offered (place_region_holders()): a part relation made, moved or taken
-- away, and a leaf turning shown or unshown, change the leaves refresh_whole_leaves() writes, and the
-- wholes and leaves whose rows changed are refreshed in the same statement, in one refresh. Its keys
-- are mostly held already (refresh_whole_leaves() locks the reach of the change); a leaf below a
-- part newly nested is locked by the refresh.
CREATE OR REPLACE FUNCTION place_regions_follow_new_leaves() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT n.whole_id FROM new_leaves n UNION SELECT n.leaf_id FROM new_leaves n);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(places);
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): a part relation or a leaf taken away; the wholes and leaves it named are refreshed.
CREATE OR REPLACE FUNCTION place_regions_follow_old_leaves() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT o.whole_id FROM old_leaves o UNION SELECT o.leaf_id FROM old_leaves o);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(places);
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): a leaf moved or turning shown or unshown; the wholes and leaves on both sides are
-- refreshed in one call, so one key order holds.
CREATE OR REPLACE FUNCTION place_regions_follow_changed_leaves() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT n.whole_id FROM new_leaves n UNION SELECT n.leaf_id FROM new_leaves n
                            UNION SELECT o.whole_id FROM old_leaves o UNION SELECT o.leaf_id FROM old_leaves o);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(places);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_regions_leaf_insert ON whole_leaves;
CREATE TRIGGER trg_place_regions_leaf_insert
  AFTER INSERT ON whole_leaves
  REFERENCING NEW TABLE AS new_leaves
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_new_leaves();
DROP TRIGGER IF EXISTS trg_place_regions_leaf_update ON whole_leaves;
CREATE TRIGGER trg_place_regions_leaf_update
  AFTER UPDATE ON whole_leaves
  REFERENCING OLD TABLE AS old_leaves NEW TABLE AS new_leaves
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_changed_leaves();
DROP TRIGGER IF EXISTS trg_place_regions_leaf_delete ON whole_leaves;
CREATE TRIGGER trg_place_regions_leaf_delete
  AFTER DELETE ON whole_leaves
  REFERENCING OLD TABLE AS old_leaves
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_old_leaves();

-- Class (b): the places and the leaves of those that are wholes (whole_leaves), the places a change
-- of whether a whole is offered rewrites the rows of.
CREATE OR REPLACE FUNCTION with_leaves(places integer[]) RETURNS integer[]
LANGUAGE sql STABLE AS $$
  SELECT ARRAY(SELECT unnest(places) UNION SELECT wl.leaf_id FROM whole_leaves wl WHERE wl.whole_id = ANY(places))
$$;
COMMENT ON FUNCTION with_leaves(integer[]) IS 'These places and the leaves of those that are wholes: what a change of whether a whole is offered rewrites the rows of (place_region_holders()).';

-- Class (b): a kind record's gate decides whether its place is offered where its ground lies
-- (place_offered()), and whether its leaves are (place_region_holders()): a curator publishing a
-- membership, a kind's rule refusing or admitting it, a record moved to another place by a merge, a
-- record arriving or deleted. Where the ground of a place with a pin lies does not change here, so the
-- rows are refreshed from where the ground was placed; a place without a pin lies where its records
-- report it, and is placed again at the commit (mark_place_of_record()). One refresh per statement,
-- over the places whose state may have changed and their leaves (with_leaves()): publishing The
-- Burghers of Calais lists its casts in their cities in the same statement.
CREATE OR REPLACE FUNCTION place_regions_follow_new_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT DISTINCT n.experience_id FROM new_records n WHERE n.kind_id IS NOT NULL);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(with_leaves(places));
    -- A newly listed site can retain shape none and have no parent to refresh it.
    -- The region keys are held now. Recheck any certification on the site itself.
    PERFORM refresh_whole_counted(array_agg(c.whole_id))
      FROM new_records n JOIN group_certifications c ON c.whole_id = n.experience_id
     WHERE n.kind_id = 1 AND c.whole_id = ANY(places) HAVING count(*) > 0;
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): a kind record deleted; its place is refreshed.
CREATE OR REPLACE FUNCTION place_regions_follow_old_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT DISTINCT o.experience_id FROM old_records o WHERE o.kind_id IS NOT NULL);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(with_leaves(places));
  END IF;
  RETURN NULL;
END;
$$;

-- Class (b): a kind record moved to another place, or its gate or the rule's word on it changed;
-- both places are refreshed in one call.
CREATE OR REPLACE FUNCTION place_regions_follow_changed_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(
      SELECT x.place FROM old_records o JOIN new_records n ON n.id = o.id
       CROSS JOIN LATERAL (VALUES (o.experience_id), (n.experience_id)) AS x(place)
       WHERE (o.kind_id IS NOT NULL OR n.kind_id IS NOT NULL)
         AND (o.experience_id, o.kind_id, o.curation_state, o.admission)
             IS DISTINCT FROM (n.experience_id, n.kind_id, n.curation_state, n.admission));
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(with_leaves(places));
    -- A newly listed site can retain shape none and have no parent to refresh it.
    -- The region keys are held now. Recheck any certification on the site itself.
    PERFORM refresh_whole_counted(array_agg(c.whole_id))
      FROM new_records n JOIN group_certifications c ON c.whole_id = n.experience_id
     WHERE n.kind_id = 1 AND c.whole_id = ANY(places) HAVING count(*) > 0;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_place_regions_record_insert ON source_records;
CREATE TRIGGER trg_place_regions_record_insert
  AFTER INSERT ON source_records
  REFERENCING NEW TABLE AS new_records
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_new_records();
DROP TRIGGER IF EXISTS trg_place_regions_record_update ON source_records;
CREATE TRIGGER trg_place_regions_record_update
  AFTER UPDATE ON source_records
  REFERENCING OLD TABLE AS old_records NEW TABLE AS new_records
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_changed_records();
DROP TRIGGER IF EXISTS trg_place_regions_record_delete ON source_records;
CREATE TRIGGER trg_place_regions_record_delete
  AFTER DELETE ON source_records
  REFERENCING OLD TABLE AS old_records
  FOR EACH STATEMENT EXECUTE FUNCTION place_regions_follow_old_records();


-- The border ask (#2999, ADR-0252): a point within a few hundred metres of another leaf of the
-- base-layer world view may stand on the wrong side of a line, because its point or the provider's
-- line is off, and a curator is asked which side it is on. Its answers store no region and no
-- country: the place stays where its point lies, its point is corrected, or the line is reported to
-- the political territory set's build. The Darresham chapel on the Iranian bank of the Aras lies 262 m inside GADM's
-- Nakhchivan, and Drobeta's castrum, given by the list on a whole minute shared with Trajan's
-- Bridge, 258 m inside Serbia; Castel Sant'Angelo, 657 m from the Vatican's wall, is not asked.
-- Nor is a place its own line or outline places (ADR-0252 decision 1): the ask is for a place whose
-- only ground is a point, and Glienicke Bridge, on the line between Berlin and Brandenburg, is in
-- both by its own line.

-- Class (c): how near another leaf a point may lie before it is asked: the line's doubt, 400 m, the
-- deepest GADM's line has been found to misfile a place (the Darresham church, 375 m inside its
-- Nakhchivan), plus 1,000 m where the point is approximate, a whole-minute cell of about 1.8 by 1.5 km
-- or one point given for several places (pinRoughSql, backend/src/db/placePins.ts, gives why). The
-- reference model's near_border_m(). A line known to be off is the political territory set's to fix, never a wider
-- reach. Declared here alone: placement keeps the leaves within the widest reach, and the ask reads
-- the reach of each point.
CREATE OR REPLACE FUNCTION near_border_m(approximate varchar DEFAULT NULL) RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT (400 + CASE WHEN approximate IS NULL THEN 0 ELSE 1000 END)::double precision $$;
COMMENT ON FUNCTION near_border_m(varchar) IS 'How near another leaf a point may lie before a curator is asked which side it is on: 400 m, plus 1,000 m where the point is approximate (the reason, as pinRoughSql gives it), #2999.';

-- Class (c): the world view the border ask reads, the oldest base-layer view (source_type base_layer
-- or base_layer_done, the view a place's country is read in); NULL where there is none. An admin may
-- import the base layer again beside it, at another depth, and two views' leaves near one point would
-- be two answers to one question ("in Nakhchivan, or in Nakhchivan?"), so one view is asked, and the
-- oldest stays the one asked until it is deleted. Declared here alone: placement writes the leaves of
-- this view only.
CREATE OR REPLACE FUNCTION border_ask_world_view() RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT min(w.id) FROM world_views w WHERE w.source_type IN ('base_layer', 'base_layer_done')
$$;
COMMENT ON FUNCTION border_ask_world_view() IS 'The world view the border ask reads: the oldest base-layer view, NULL where there is none (#2999).';

-- The leaves near each point place of the world view the border ask reads (#2999): the leaf its coordinate lies
-- in (holds, at 0 m) and every other leaf of the view within near_border_m('approximate') of it, with
-- the distance in whole metres, for a place whose coordinate lies in one leaf, that has such a
-- neighbour, and whose own line or outline does not place it. Derived by placement, which reads the geometry, so the review queue reads no distance:
-- the Darresham chapel holds Nakhchivan at 0 m and West Azarbaijan at 262 m. No reader takes a
-- region from it: a place is in the regions its ground places it in (experience_shape_regions).
CREATE TABLE IF NOT EXISTS experience_border_leaves (
    experience_id integer NOT NULL
        CONSTRAINT experience_border_leaves_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    region_id integer NOT NULL
        CONSTRAINT experience_border_leaves_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    metres integer NOT NULL CONSTRAINT experience_border_leaves_metres_check CHECK (metres >= 0),
    holds boolean NOT NULL,
    CONSTRAINT experience_border_leaves_pkey PRIMARY KEY (experience_id, region_id),
    CONSTRAINT experience_border_leaves_holds_check CHECK (NOT holds OR metres = 0)
);
COMMENT ON TABLE experience_border_leaves IS 'The leaves of the world view the border ask reads (border_ask_world_view()) near a point place its own line or outline does not place: the one its coordinate lies in (holds) and each other within near_border_m(''approximate''), with the distance in whole metres (#2999). Written by refresh_place_border_leaves(), which placement calls; read by the border ask (backend/src/controllers/experience/borderAsks.ts).';
CREATE INDEX IF NOT EXISTS idx_experience_border_leaves_region ON experience_border_leaves USING btree (region_id);

-- A curator's answer to the border ask (#2999), one row per place, and the line
-- report the builds of the political territory set and the travel canon read (#3045):
-- stands, the place is where its point lies; moved, the curator corrected its point, which the row
-- holds; line, the provider's line is drawn off here, and the place is in side_region_id while its
-- point lies in region_id, the leaf whose line is off. The row stores no region a place is placed in:
-- the place stays where its point lies until the line is redrawn. An answer closes the ask while the
-- place stands on the point it was given on and the leaves near it (leaves, the experience_border_leaves
-- rows then, region and metres in region order) are as they were: a moved point or a redrawn line asks
-- again. Written by backend/src/db/borderAnswerWriter.ts, under the place's lock.
CREATE TABLE IF NOT EXISTS experience_border_answers (
    experience_id integer NOT NULL
        CONSTRAINT experience_border_answers_pkey PRIMARY KEY
        CONSTRAINT experience_border_answers_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    answer varchar(6) NOT NULL CONSTRAINT experience_border_answers_answer_check CHECK (answer IN ('stands', 'moved', 'line')),
    location geometry(Point, 4326) NOT NULL,
    leaves jsonb NOT NULL,
    region_id integer
        CONSTRAINT experience_border_answers_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    side_region_id integer
        CONSTRAINT experience_border_answers_side_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    answered_by integer
        CONSTRAINT experience_border_answers_answered_by_fkey REFERENCES users(id) ON DELETE SET NULL,
    answered_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT experience_border_answers_line_check
        CHECK ((answer = 'line') = (side_region_id IS NOT NULL) AND (answer <> 'line' OR region_id IS NOT NULL)),
    CONSTRAINT experience_border_answers_side_check CHECK (side_region_id IS DISTINCT FROM region_id)
);
COMMENT ON TABLE experience_border_answers IS 'A curator''s answer to the border ask, and the line report the builds of the political territory set and the travel canon read (#2999, #3045): stands, moved (its point corrected) or line (the line is drawn off: the place is in side_region_id, its point lies in region_id). Stores no placement. Closes the ask while the place stands on location and its experience_border_leaves rows equal leaves. Written by backend/src/db/borderAnswerWriter.ts; read by backend/src/controllers/experience/borderAsks.ts and those two builds.';
CREATE INDEX IF NOT EXISTS idx_experience_border_answers_line ON experience_border_answers USING btree (region_id) WHERE answer = 'line';

-- Class (c): the leaves near the point places `places` (NULL: every place) in the world view
-- `world_view`, as experience_border_leaves holds them, geometry over many points. The leaf a
-- coordinate lies in is the point row of experience_shape_regions in the view, which placement writes
-- before it calls this; a point in two leaves or in none is not asked (no leaf, or a strait, is the
-- held-by-no-region check's). A point place whose own line or outline places it (an area or line row
-- there) is not asked either: it is in every leaf its ground and its point place
-- it in, and a line over the border puts it on both sides. Glienicke Bridge, whose 333 m line spans the
-- Havel, is in Berlin and in Brandenburg by that line, so "Berlin or Brandenburg?" asks nothing a curator
-- could settle; Sarasin Bridge is in Phuket by its point and in Phang Nga by its line. An outline that
-- does not reach its point places nothing (outline_reaches_place()), and such a place is still asked by
-- its point. Distances are on the sphere, to the leaf's pieces, in whole metres.
CREATE OR REPLACE FUNCTION place_border_leaves_expected(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, metres integer, holds boolean)
LANGUAGE sql STABLE AS $$
  WITH own AS MATERIALIZED (
    SELECT e.id, e.location FROM experiences e
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.shape = 'point' AND e.location IS NOT NULL
       AND e.merged_into_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM experience_shape_regions ground
                         JOIN regions ground_leaf ON ground_leaf.id = ground.region_id
                        WHERE ground.experience_id = e.id AND ground.basis IN ('area', 'line')
                          AND ground_leaf.world_view_id = world_view)),
  home AS MATERIALIZED (
    SELECT own.id, min(held.region_id) AS leaf
      FROM own
      JOIN experience_shape_regions held ON held.experience_id = own.id AND held.basis = 'point'
      JOIN regions l ON l.id = held.region_id AND l.world_view_id = world_view AND l.is_leaf
     GROUP BY own.id
    HAVING count(*) = 1),
  near AS MATERIALIZED (
    SELECT h.id, p.region_id, min(ST_Distance(own.location::geography, p.geom::geography)) AS m
      FROM home h
      JOIN own ON own.id = h.id
      JOIN region_geom_pieces p
        ON ST_DWithin(p.geom, own.location,
                      near_border_m('approximate') / 110000.0 / greatest(cos(radians(ST_Y(own.location))), 0.05))
      JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf AND NOT l.ended
                     AND l.id <> h.leaf
     GROUP BY h.id, p.region_id
    HAVING min(ST_Distance(own.location::geography, p.geom::geography)) <= near_border_m('approximate'))
  SELECT n.id, n.region_id, round(n.m)::integer, false FROM near n
  UNION ALL
  SELECT h.id, h.leaf, 0, true FROM home h WHERE h.id IN (SELECT n.id FROM near n)
$$;
COMMENT ON FUNCTION place_border_leaves_expected(integer[], integer) IS 'The leaf each of these point places (NULL: every place) lies in and every other leaf of the world view within near_border_m(''approximate''), with the distance in whole metres, for a place its own line or outline does not place (no area or line row of experience_shape_regions in the view): what refresh_place_border_leaves() writes (#2999).';

-- Class (c): rewrites the experience_border_leaves rows of the places `places` (NULL: every place) in
-- the world view `world_view` when it is the view the border ask reads (border_ask_world_view()),
-- writing only what differs, and returns how many rows it wrote or removed; in any other view, a
-- second base-layer view included, it writes nothing. Called by
-- refresh_place_shape_regions() alone, under the places' region keys.
CREATE OR REPLACE FUNCTION refresh_place_border_leaves(places integer[], world_view integer)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  written integer;
BEGIN
  IF world_view IS NULL OR world_view IS DISTINCT FROM border_ask_world_view() THEN
    RETURN 0;
  END IF;
  WITH expected AS MATERIALIZED (
    SELECT x.experience_id, x.region_id, x.metres, x.holds FROM place_border_leaves_expected(places, world_view) x
  ),
  removed AS (
    DELETE FROM experience_border_leaves bl
     USING regions r
     WHERE r.id = bl.region_id AND r.world_view_id = world_view
       AND (places IS NULL OR bl.experience_id = ANY(places))
       AND NOT EXISTS (SELECT 1 FROM expected x
                        WHERE x.experience_id = bl.experience_id AND x.region_id = bl.region_id
                          AND x.metres = bl.metres AND x.holds = bl.holds)
    RETURNING 1
  ),
  put AS (
    INSERT INTO experience_border_leaves (experience_id, region_id, metres, holds)
    SELECT x.experience_id, x.region_id, x.metres, x.holds FROM expected x
     ORDER BY x.experience_id, x.region_id
    ON CONFLICT ON CONSTRAINT experience_border_leaves_pkey
      DO UPDATE SET metres = EXCLUDED.metres, holds = EXCLUDED.holds
      WHERE (experience_border_leaves.metres, experience_border_leaves.holds) IS DISTINCT FROM (EXCLUDED.metres, EXCLUDED.holds)
    RETURNING 1
  )
  SELECT count(*)::integer INTO written FROM (SELECT 1 FROM removed UNION ALL SELECT 1 FROM put) AS w;
  RETURN written;
END;
$$;
COMMENT ON FUNCTION refresh_place_border_leaves(integer[], integer) IS 'Rewrites the experience_border_leaves rows of these places (NULL: every place) in the world view the border ask reads (border_ask_world_view()), as place_border_leaves_expected() makes them; writes nothing in any other view (#2999). Called by refresh_place_shape_regions() alone.';
