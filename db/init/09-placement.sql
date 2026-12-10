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
    assigned_by integer CONSTRAINT experience_regions_assigned_by_fkey REFERENCES users(id),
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
    CONSTRAINT experience_regions_experience_id_region_id_key UNIQUE (experience_id, region_id),
    CONSTRAINT experience_regions_manual_offered_check
        CHECK (assignment_type IS DISTINCT FROM 'manual' OR listing = 'offered')
);
COMMENT ON TABLE experience_regions IS 'The regions a place is in, its parts'' regions included (ADR-0197, ADR-0232 decision 5): automatic rows written by refresh_place_regions() from where the place''s ground lies, and a curator''s manual rows written by curationRegionController.ts and manualExperienceController.ts.';
COMMENT ON COLUMN experience_regions.assignment_type IS 'auto: written by refresh_place_regions(); manual: a curator put the place here.';
COMMENT ON COLUMN experience_regions.listing IS 'offered: a holder a reader is shown puts the place here, and readers list it here. fallback: nothing of the place is shown to a reader anywhere, and its ground puts it here. scope: only a holder a reader is not shown puts it here while one a reader is shown puts it elsewhere. fallback and scope are for curators only. A manual row is offered (ADR-0197).';
CREATE INDEX IF NOT EXISTS idx_experience_regions_experience ON experience_regions USING btree (experience_id);
-- A region's rows with the columns a reader's test reads, so a read that starts from a region reads
-- none of them from the table (#2283).
CREATE INDEX IF NOT EXISTS idx_experience_regions_region_listing
    ON experience_regions USING btree (region_id) INCLUDE (experience_id, listing);
CREATE INDEX IF NOT EXISTS idx_experience_regions_asking
    ON experience_regions USING btree (region_id) WHERE (offered_region_ids IS NOT NULL);

-- Where each place's own ground lies, one row per region and basis, each leaf with the regions above
-- it (ADR-0207, ADR-0232 decision 5): point, the regions holding its coordinate; area, the leaves its
-- own outline lies in; line, the leaves its line crosses; nearest, the leaf nearest a coordinate no
-- region holds; record, the leaves of a record of shape none's kind records' points; source, the
-- nearest leaf of each country the place's sources agree on that its ground is not in (ADR-0251);
-- curator, the leaf of each country a curator's countries name that its coordinate is not in
-- (ADR-0251 decision 6); named, the regions of every other view a curator's hand placement lists the place in (ADR-0219
-- decision 7). Written by refresh_place_shape_regions(), which placement calls, since each basis
-- reads geometry, and the named rows by refresh_place_named_regions() (11-hand-placement.sql), which
-- reads bricks; read by refresh_place_regions(), so a refresh reads none.
CREATE TABLE IF NOT EXISTS experience_shape_regions (
    experience_id integer NOT NULL
        CONSTRAINT experience_shape_regions_experience_id_fkey REFERENCES experiences(id) ON DELETE CASCADE,
    region_id integer NOT NULL
        CONSTRAINT experience_shape_regions_region_id_fkey REFERENCES regions(id) ON DELETE CASCADE,
    basis varchar(8) NOT NULL
        CONSTRAINT experience_shape_regions_basis_check CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'source', 'curator', 'named')),
    CONSTRAINT experience_shape_regions_pkey PRIMARY KEY (experience_id, region_id, basis)
);
COMMENT ON TABLE experience_shape_regions IS 'The regions a place''s coordinate, outline, line, nearest leaf, kind records'' points, the countries its sources agree on or a curator''s countries put it in, with the regions above (ADR-0207, ADR-0232 decision 5, ADR-0251), and those a hand placement lists it in in every other view (named, ADR-0219 decision 7): written by refresh_place_shape_regions() and refresh_place_named_regions(), read by refresh_place_regions().';
CREATE INDEX IF NOT EXISTS idx_experience_shape_regions_region ON experience_shape_regions USING btree (region_id);

-- The countries a source names on its record of a place, as rows of the registry (countries.id,
-- db/init/13-countries.sql), as a source's country statement names one (ADR-0225 decision 14). The
-- source's view of the place, written whole by its run every pass (services/sync/experienceUpsert.ts),
-- each country resolved at the outside border by its key or its Wikidata item
-- (services/sync/sourceCountries.ts): the UNESCO run its states parties, Victoria Falls Zambia and
-- Zimbabwe; a Wikidata kind's run the countries its item names (P17 at its best rank, with no end time
-- and not disputed), Trajan's Bridge Romania and Serbia. What the registry lacks is kept out, and the
-- run says so. NULL where the source names none or the run has not read it. Never the place's
-- country, which is read from its placement (place_countries(), 13-countries.sql, ADR-0232 decision 5).
ALTER TABLE source_records ADD COLUMN IF NOT EXISTS reported_countries smallint[];
ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_reported_countries_check;
ALTER TABLE source_records ADD CONSTRAINT source_records_reported_countries_check
    CHECK (reported_countries IS NULL OR (cardinality(reported_countries) > 0 AND array_position(reported_countries, NULL) IS NULL));

SET check_function_bodies = off;

-- Class (b): the countries the places' sources name, which placement and the catalogue check
-- placed-in-a-country-no-source-names read (ADR-0251): every country of the registry a kind record of
-- the place a rule admits names (reported_countries above), and whether its records agree, as they do
-- when every record that names countries names the same ones. A record that names none disagrees with
-- nothing. Victoria Falls: UNESCO and its item name Zambia and Zimbabwe, agreed; Monte San Giorgio:
-- UNESCO Italy and Switzerland, its item Switzerland, not agreed. A place none of whose records names
-- a country has no row. A part holds no kind record, so it names none: its whole's countries are the
-- whole's, not each part's (the Struve Geodetic Arc's ten are no station's). A curator's countries
-- (curator_claims, 13-countries.sql) stand over the sources' (ADR-0218 decision 10, ADR-0251
-- decision 6): where a curator stated them, they are the place's countries, agreed. Created with
-- check_function_bodies off: curator_claims is created by 13-countries.sql, after this file.
CREATE OR REPLACE FUNCTION place_named_countries(places integer[])
RETURNS TABLE (experience_id integer, countries smallint[], agreed boolean)
LANGUAGE sql STABLE AS $$
  WITH stated AS MATERIALIZED (
    SELECT c.experience_id, array_agg(c.value_country_id ORDER BY c.value_country_id) AS ids
      FROM curator_claims c
     WHERE c.field = 'country' AND (places IS NULL OR c.experience_id = ANY(places))
     GROUP BY c.experience_id),
  named AS MATERIALIZED (
    SELECT m.experience_id, ARRAY(SELECT DISTINCT c FROM unnest(m.reported_countries) AS c ORDER BY c) AS ids
      FROM source_records m
     WHERE (places IS NULL OR m.experience_id = ANY(places))
       AND m.kind_id IS NOT NULL AND m.admission <> 'refused' AND m.reported_countries IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM stated WHERE stated.experience_id = m.experience_id))
  SELECT named.experience_id, array_agg(DISTINCT country ORDER BY country), count(DISTINCT named.ids) = 1
    FROM named CROSS JOIN LATERAL unnest(named.ids) AS country
   GROUP BY named.experience_id
  UNION ALL
  SELECT stated.experience_id, stated.ids, true FROM stated
$$;
RESET check_function_bodies;
COMMENT ON FUNCTION place_named_countries(integer[]) IS 'The registry''s countries these places'' admitted kind records name (reported_countries), every one of them, and whether the records that name countries all name the same ones, or a curator''s countries where one stated them (ADR-0251): what placement and the check placed-in-a-country-no-source-names read.';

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
      JOIN regions leaf ON leaf.id = p.region_id AND leaf.world_view_id = world_view AND leaf.is_leaf
     WHERE ST_Contains(p.geom, a.location)
        OR (SELECT ST_Contains(whole.geom, a.location) FROM regions whole WHERE whole.id = p.region_id)),
  candidates AS MATERIALIZED (
    SELECT r.id AS region_id, array_agg(a.id) AS point_ids, array_agg(a.location) AS locations
      FROM asked a
      JOIN regions r ON r.geom && a.location
     WHERE r.world_view_id = world_view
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

-- Class (c): the share of each place's own outline (area) and its line (line) each leaf of one world
-- view holds, by the leaf's pieces (ADR-0207): area when the outline is its own
-- (outline_reaches_place, tested against its coordinate, else its pin: an area that traded its
-- coordinate for its outline is pinned on it, ADR-0218 decision 11), so the Pergamon Altar's
-- outline, the ancient city's in Turkey, gives no share. A share is of area or length in square
-- degrees or degrees, as a share of the whole; a whole of none is held whole. What
-- place_drawn_regions() places by.
CREATE OR REPLACE FUNCTION place_drawn_shares(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text, share double precision)
LANGUAGE sql STABLE AS $$
  WITH scope AS MATERIALIZED (
    SELECT e.id, coalesce(e.location, e.pin) AS location, e.boundary, ST_Area(e.boundary) AS outline_area,
           e.path, ST_Length(e.path) AS path_length
      FROM experiences e
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.merged_into_id IS NULL
       AND (e.boundary IS NOT NULL OR e.path IS NOT NULL)),
  leaves AS (SELECT r.id FROM regions r WHERE r.world_view_id = world_view AND r.is_leaf)
  SELECT s.id, p.region_id, 'area',
         coalesce(sum(ST_Area(ST_Intersection(p.geom, s.boundary))) / NULLIF(max(s.outline_area), 0), 1)
    FROM scope s
    JOIN region_geom_pieces p ON p.geom && s.boundary AND ST_Intersects(p.geom, s.boundary)
    JOIN leaves l ON l.id = p.region_id
   WHERE s.boundary IS NOT NULL AND outline_reaches_place(s.boundary, s.location)
   GROUP BY s.id, p.region_id
  UNION ALL
  SELECT s.id, p.region_id, 'line',
         coalesce(sum(ST_Length(ST_Intersection(p.geom, s.path))) / NULLIF(max(s.path_length), 0), 1)
    FROM scope s
    JOIN region_geom_pieces p ON p.geom && s.path AND ST_Intersects(p.geom, s.path)
    JOIN leaves l ON l.id = p.region_id
   WHERE s.path IS NOT NULL
   GROUP BY s.id, p.region_id
$$;
COMMENT ON FUNCTION place_drawn_shares(integer[], integer) IS 'The share of these places'' own outlines (area) and lines (line) each leaf of one world view holds (ADR-0207): what place_drawn_regions() places by.';

SET check_function_bodies = off;
-- Class (c): the leaves of one world view the places' own outlines and lines lie in (ADR-0207,
-- ADR-0251): every leaf holding at least 1 % of either (place_drawn_shares()), the Theban Necropolis
-- in Luxor and Qina, the Øresund Bridge in Hovedstaden and Skåne, when the leaf's country under the
-- point of view pov (its attribution, 13-countries.sql) holds the most of the outline or the line, or
-- the place's sources name it, or they name no country at all (place_named_countries()). So a
-- country GADM's line gives a minority share is held to the sources: Preah Vihear is not in Thailand
-- by the 14.8 % of its outline there, the Three Countries Bridge not in Basel-Stadt by its 8 %, while
-- Gauḍa is in Bangladesh by its 6.3 % and the bridge in Baden-Württemberg by its 37 %, which their
-- sources name; the Via Dolorosa, whose sources name none, keeps every share. A leaf with no answer
-- under the point of view (no attribution, or one naming no country, as GADM's Caspian Sea) is held
-- to nothing and keeps its share, since what is not known is not judged: a base layer whose
-- attributions are not written yet keeps every share of 1 %, as before, and Preah Vihear stays in Si
-- Sa Ket there. Created with check_function_bodies off, as place_source_regions() and the functions
-- around it are: the body reads attributions, which db/init/13-countries.sql creates after this
-- file, so it is checked at its first call instead.
CREATE OR REPLACE FUNCTION place_drawn_regions(places integer[], world_view integer, pov smallint)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH shares AS MATERIALIZED (
    SELECT d.experience_id, d.region_id, d.basis, d.share FROM place_drawn_shares(places, world_view) d),
  leaf_countries AS MATERIALIZED (
    SELECT a.region_id, a.country_id AS country
      FROM attributions a
     WHERE a.pov_id = pov AND a.country_id IS NOT NULL
       AND a.region_id IN (SELECT shares.region_id FROM shares)),
  country_shares AS MATERIALIZED (
    SELECT shares.experience_id, shares.basis, lc.country, sum(shares.share) AS share
      FROM shares JOIN leaf_countries lc ON lc.region_id = shares.region_id
     GROUP BY shares.experience_id, shares.basis, lc.country),
  named AS MATERIALIZED (
    SELECT n.experience_id, n.countries
      FROM place_named_countries(ARRAY(SELECT DISTINCT shares.experience_id FROM shares)) n),
  kept AS (
    SELECT cs.experience_id, cs.basis, cs.country
      FROM country_shares cs
      LEFT JOIN named ON named.experience_id = cs.experience_id
     WHERE named.experience_id IS NULL OR cs.country = ANY(named.countries)
        OR cs.share >= (SELECT max(most.share) FROM country_shares most
                         WHERE most.experience_id = cs.experience_id AND most.basis = cs.basis))
  SELECT shares.experience_id, shares.region_id, shares.basis
    FROM shares
   WHERE shares.share >= 0.01
     AND (NOT EXISTS (SELECT 1 FROM leaf_countries lc WHERE lc.region_id = shares.region_id)
          OR EXISTS (SELECT 1 FROM leaf_countries lc
                       JOIN kept ON kept.country = lc.country
                      WHERE lc.region_id = shares.region_id
                        AND kept.experience_id = shares.experience_id AND kept.basis = shares.basis))
$$;
RESET check_function_bodies;
COMMENT ON FUNCTION place_drawn_regions(integer[], integer, smallint) IS 'The leaves of one world view these places'' own outlines (area) and lines (line) lie in, 1 % of either at least (ADR-0207), a leaf of a country under a point of view holding less than the most of it only where the place''s sources name that country or name none (ADR-0251).';

-- Class (c): for a place with a pin that none of its coordinate, outline or line, nor the countries
-- its sources agree on, puts in a region of the world view (unplaced, the places they do place), the
-- leaf nearest its coordinate, else its reference point (place_reference_point(): an area or a line
-- that traded its coordinate), within 25 km, when no other leaf lies within 1.5 times that distance
-- (ADR-0207, ADR-0232 decision 5). The Island of Gorée, 14 m off Dakar, is in Dakar; a place 355 km
-- from any leaf whose sources name no country is in none.
CREATE OR REPLACE FUNCTION place_nearest_regions(places integer[], world_view integer, placed integer[])
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH unheld AS MATERIALIZED (
    SELECT e.id, coalesce(e.location, place_reference_point(e.id, e.claimed_location)) AS location
      FROM experiences e
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.pin IS NOT NULL AND e.merged_into_id IS NULL
       AND e.id NOT IN (SELECT unnest(placed)))
  SELECT unheld.id, near.region_id, 'nearest'
    FROM unheld
   CROSS JOIN LATERAL (
     SELECT d.region_id, d.metres, lead(d.metres) OVER (ORDER BY d.metres) AS next_metres
       FROM (SELECT p.region_id, min(ST_Distance(unheld.location::geography, p.geom::geography)) AS metres
               FROM region_geom_pieces p
               JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf
              WHERE ST_DWithin(p.geom, unheld.location,
                               37500 / 110000.0 / greatest(cos(radians(ST_Y(unheld.location))), 0.05))
              GROUP BY p.region_id) d
      ORDER BY d.metres LIMIT 1) near
   WHERE unheld.location IS NOT NULL
     AND near.metres <= 25000 AND (near.next_metres IS NULL OR near.next_metres > 1.5 * near.metres)
$$;
COMMENT ON FUNCTION place_nearest_regions(integer[], integer, integer[]) IS 'For a place with a pin no region holds by its ground, the leaf nearest its coordinate or reference point within 25 km, when no other leaf lies within 1.5 times that distance (ADR-0207).';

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
    JOIN regions l ON l.id = p.region_id AND l.world_view_id = world_view AND l.is_leaf
   WHERE (places IS NULL OR e.id = ANY(places)) AND e.pin IS NULL AND e.merged_into_id IS NULL
$$;
COMMENT ON FUNCTION place_record_regions(integer[], integer) IS 'The leaves of one world view holding the points a record of shape none''s kind records report (ADR-0207).';

SET check_function_bodies = off;
-- Class (c): the leaf of one world view nearest a point among those a point of view reads as one
-- country (attributions, 13-countries.sql), with its distance on the sphere, within within_metres or
-- at any distance where that is NULL (ADR-0251). Within reach every leaf piece inside a window of
-- 1.5 times the reach is measured, since the pieces nearest in degrees are not the nearest on the
-- ground at a high latitude; at any distance the 16 pieces nearest in degrees are. What
-- place_source_regions() places by. Created with check_function_bodies off, down to
-- place_shape_regions_expected(), as place_drawn_regions() is: these bodies read attributions and
-- points_of_view, which db/init/13-countries.sql creates after this file.
CREATE OR REPLACE FUNCTION country_leaf_nearest(at_point geometry, of_country smallint, in_view integer, pov smallint,
                                                within_metres double precision)
RETURNS TABLE (region_id integer, metres double precision)
LANGUAGE sql STABLE AS $$
  SELECT nearest.region_id, nearest.metres
    FROM (SELECT p.region_id, ST_Distance(at_point::geography, p.geom::geography) AS metres
            FROM region_geom_pieces p
            JOIN regions l ON l.id = p.region_id AND l.world_view_id = in_view AND l.is_leaf
            JOIN attributions a ON a.region_id = l.id AND a.pov_id = pov AND a.country_id = of_country
           WHERE within_metres IS NULL
              OR ST_DWithin(p.geom, at_point, 1.5 * within_metres / 110000.0 / greatest(cos(radians(ST_Y(at_point))), 0.05))
           ORDER BY p.geom <-> at_point LIMIT CASE WHEN within_metres IS NULL THEN 16 END) nearest
   WHERE within_metres IS NULL OR nearest.metres <= within_metres
   ORDER BY nearest.metres LIMIT 1
$$;
COMMENT ON FUNCTION country_leaf_nearest(geometry, smallint, integer, smallint, double precision) IS 'The leaf of one world view nearest a point among those a point of view reads as one country, and its distance, within a reach or at any distance (ADR-0251): what place_source_regions() places by.';

-- Class (c): the leaves of one world view the countries a place's sources agree on put it in beside
-- its ground (basis source, ADR-0251), each the nearest leaf of a named country under the point of
-- view pov, measured on the sphere among the leaf pieces nearest the place, for a place whose records
-- agree (place_named_countries()). A place its coordinate alone places (point rows and no outline or
-- line placing it) takes the nearest leaf of each named country its coordinate's leaves are not in,
-- within 25 km: Victoria Falls, in Zambia by its coordinate, is in Zimbabwe's leaf 80 m away, and
-- Kluane / Wrangell-St. Elias in Alaska 560 m away; the Limes Germanicus, pinned in Germany, gains
-- no Dutch leaf 250 km off. A place no region holds by its ground takes the nearest leaf of each
-- named country at any distance (ADR-0225 decision 38): Malpelo, 355 km out, in Colombia, not the
-- Panamanian leaf nearer it. A place held by its coordinate gains nothing unless every leaf that
-- holds it has a country under the point of view, since which country it is already in is not known
-- otherwise: the Oil Rocks, in GADM's Caspian Sea, which names no country, gain no Absheron; on a base
-- layer whose attributions are not written yet, or written only in part, Kluane takes no British
-- Columbian leaf beside the Yukon its pin is in; Juno Beach, in France and in no leaf of it, takes no
-- Calvados. held_ids, held_regions and held_bases are the rows the places' coordinate, outline and
-- line give. A place a curator's countries place takes none of this (place_curator_regions()).
CREATE OR REPLACE FUNCTION place_source_regions(places integer[], world_view integer, pov smallint,
                                                held_ids integer[], held_regions integer[], held_bases text[])
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH ground AS MATERIALIZED (
    SELECT g.place_id, g.region_id, g.basis FROM unnest(held_ids, held_regions, held_bases) AS g(place_id, region_id, basis)),
  ground_leaves AS MATERIALIZED (
    SELECT ground.place_id, a.country_id
      FROM ground JOIN regions gl ON gl.id = ground.region_id AND gl.is_leaf
      LEFT JOIN attributions a ON a.region_id = gl.id AND a.pov_id = pov),
  judged AS (
    SELECT g.place_id FROM ground_leaves g GROUP BY g.place_id HAVING bool_and(g.country_id IS NOT NULL)),
  asked AS MATERIALIZED (
    SELECT e.id, coalesce(e.location, place_reference_point(e.id, e.claimed_location)) AS location, named.country,
           EXISTS (SELECT 1 FROM ground WHERE ground.place_id = e.id) AS held
      FROM experiences e
      JOIN place_named_countries(places) n ON n.experience_id = e.id AND n.agreed
     CROSS JOIN LATERAL unnest(n.countries) AS named(country)
     WHERE (places IS NULL OR e.id = ANY(places)) AND e.pin IS NOT NULL AND e.merged_into_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM ground WHERE ground.place_id = e.id AND ground.basis <> 'point')
       AND NOT EXISTS (SELECT 1 FROM curator_claims c WHERE c.experience_id = e.id AND c.field = 'country')
       AND NOT EXISTS (SELECT 1 FROM ground_leaves g WHERE g.place_id = e.id AND g.country_id = named.country)
       AND (e.id IN (SELECT judged.place_id FROM judged) OR NOT EXISTS (SELECT 1 FROM ground WHERE ground.place_id = e.id)))
  SELECT asked.id, near.region_id, 'source'
    FROM asked
   CROSS JOIN LATERAL country_leaf_nearest(asked.location, asked.country, world_view, pov,
                                           CASE WHEN asked.held THEN 25000 END) near
   WHERE asked.location IS NOT NULL
$$;
COMMENT ON FUNCTION place_source_regions(integer[], integer, smallint, integer[], integer[], text[]) IS 'The nearest leaf of one world view of each country these places'' sources agree on that their ground is not in, under a point of view: within 25 km of a coordinate that places them in leaves of known countries, at any distance for a place no region holds by its ground (ADR-0251, basis source).';

-- Class (c): the regions of world view `world_view` the places `places` (NULL: every place) are in
-- by their own ground, one basis per row, each with the regions above it, as placement takes them
-- (ADR-0054, ADR-0207, ADR-0232 decision 5): point, area and line first, then the countries the
-- place's sources agree on that those leave out (ADR-0251), or a curator's countries, which keep a
-- point-only place's coordinate leaf only where its country is chosen and give each other chosen
-- country a leaf (ADR-0251 decision 6, place_curator_regions()), the nearest leaf for a place none of
-- those puts anywhere in the view, and the kind records' points of a record of shape none. What
-- refresh_place_shape_regions() writes. The countries are read under the base layer's own point of
-- view, GADM's reading of its codes (points_of_view key gadm), as the reference model places a
-- release under its own (ADR-0226, ADR-0251): the base layer is GADM's mirror, and its leaves carry
-- GADM's attributions.
CREATE OR REPLACE FUNCTION place_shape_regions_expected(places integer[], world_view integer)
RETURNS TABLE (experience_id integer, region_id integer, basis text)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE own AS (
    SELECT p.id FROM points_of_view p WHERE p.key = 'gadm'),
  ground AS MATERIALIZED (
    SELECT g.experience_id, g.region_id, g.basis FROM place_point_regions(places, world_view) g
    UNION ALL
    SELECT g.experience_id, g.region_id, g.basis FROM place_drawn_regions(places, world_view, (SELECT own.id FROM own)) g),
  -- a curator's countries keep a point-only place's coordinate leaf only where its country is chosen
  direct AS MATERIALIZED (
    SELECT g.experience_id, g.region_id, g.basis FROM ground g
     WHERE g.basis <> 'point' OR NOT EXISTS (
       SELECT 1 FROM attributions a
        WHERE a.region_id = g.region_id AND a.pov_id = (SELECT own.id FROM own)
          AND EXISTS (SELECT 1 FROM curator_claims c WHERE c.experience_id = g.experience_id AND c.field = 'country')
          AND NOT EXISTS (SELECT 1 FROM curator_claims c WHERE c.experience_id = g.experience_id AND c.field = 'country'
                             AND c.value_country_id IS NOT DISTINCT FROM a.country_id)
          AND NOT EXISTS (SELECT 1 FROM ground o WHERE o.experience_id = g.experience_id AND o.basis <> 'point'))),
  held AS MATERIALIZED (
    SELECT array_agg(d.experience_id) AS ids, array_agg(d.region_id) AS regions, array_agg(d.basis) AS bases FROM direct d),
  sourced AS MATERIALIZED (
    SELECT s.experience_id, s.region_id, s.basis FROM held
     CROSS JOIN LATERAL place_source_regions(places, world_view, (SELECT own.id FROM own),
                                             held.ids, held.regions, held.bases) s
    UNION ALL
    SELECT s.experience_id, s.region_id, s.basis FROM held
     CROSS JOIN LATERAL place_curator_regions(places, world_view, (SELECT own.id FROM own),
                                              held.ids, held.regions, held.bases) s),
  above (experience_id, region_id, basis) AS (
    SELECT d.experience_id, d.region_id, d.basis FROM direct d
    UNION
    SELECT s.experience_id, s.region_id, s.basis FROM sourced s
    UNION
    SELECT n.experience_id, n.region_id, n.basis
      FROM place_nearest_regions(places, world_view,
                                 ARRAY(SELECT d.experience_id FROM direct d UNION SELECT s.experience_id FROM sourced s)) n
    UNION
    SELECT rec.experience_id, rec.region_id, rec.basis FROM place_record_regions(places, world_view) rec
    UNION
    SELECT above.experience_id, r.parent_region_id, above.basis
      FROM above JOIN regions r ON r.id = above.region_id
     WHERE r.parent_region_id IS NOT NULL)
  SELECT above.experience_id, above.region_id, above.basis FROM above
$$;
RESET check_function_bodies;
COMMENT ON FUNCTION place_shape_regions_expected(integer[], integer) IS 'The regions of one world view these places (NULL: every place) are in by their coordinate, outline, line, the countries their sources agree on, nearest leaf or kind records'' points, with the regions above (ADR-0207, ADR-0232 decision 5, ADR-0251): what refresh_place_shape_regions() writes.';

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
-- whenever they are shown the place at all.
CREATE OR REPLACE FUNCTION place_regions_expected(places integer[], world_view integer DEFAULT NULL)
RETURNS TABLE (experience_id integer, region_id integer, listing text)
LANGUAGE sql STABLE AS $$
  WITH holders AS MATERIALIZED (SELECT h.place_id, h.member_id, h.visible FROM place_region_holders(places) h),
  placed AS MATERIALIZED (
    SELECT h.place_id, esr.region_id, r.world_view_id, bool_or(h.visible) AS visible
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
     WHERE esr.experience_id = ANY(places) AND esr.basis = 'record'
       AND (world_view IS NULL OR r.world_view_id = world_view)
       AND NOT EXISTS (SELECT 1 FROM placed
                        WHERE placed.place_id = esr.experience_id
                          AND placed.world_view_id = r.world_view_id AND placed.visible))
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
  RETURN written;
END;
$$;
COMMENT ON FUNCTION refresh_place_shape_regions(integer[], integer) IS 'Rewrites the experience_shape_regions rows of these places (NULL: every place) in one world view, as place_shape_regions_expected() makes them, under their region keys (ADR-0207). Called by placement before refresh_place_regions().';

-- Class (c): the rows the wholes `wholes` are expected to hold in whole_leaves (ADR-0206); NULL names
-- every whole. The walk down is place_ancestors()'s mirror, with the same path guard and depth. A leaf
-- is a place that is no whole itself, so a nested whole's leaves are its parent's too and the nested
-- whole is not; a place reached twice (a pond named a part of Fujisan and of Oshino Hakkai inside it)
-- is one row. Both ends are read from experiences, so a place being deleted, whose relations the
-- cascade has not reached yet, is no row. The planner reads the walk as some forty times its size,
-- and joined or hashed every test below over the whole catalogue for a refresh of one whole (65 ms
-- for the Rock Art's 758 leaves); each is a probe per row instead, written as a scalar subquery so no
-- plan turns it into a join. offered: a reader is shown the leaf: it stands today (hideLostSql), and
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
-- record arriving or deleted. Where the ground lies does not change here, so these need no
-- placement: the rows are refreshed from where the ground was placed. One refresh per statement,
-- over the places whose state may have changed and their leaves (with_leaves()): publishing The
-- Burghers of Calais lists its casts in their cities in the same statement.
CREATE OR REPLACE FUNCTION place_regions_follow_new_records() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  places integer[] := ARRAY(SELECT DISTINCT n.experience_id FROM new_records n WHERE n.kind_id IS NOT NULL);
BEGIN
  IF cardinality(places) > 0 THEN
    PERFORM refresh_place_regions(with_leaves(places));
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

