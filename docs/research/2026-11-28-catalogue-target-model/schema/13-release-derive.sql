-- model.sql § 13, a release's derivation: the points of view a reader may pick, the days a release speaks for and
--   what it holds on a day, and derive_release() with its steps.

-- The canon's neutral point of view: what a read given no point of view, or none that resolves, is made under, never a
-- party's (decided by the maintainer on 2026-11-19). It stays every reader's to pick.
CREATE OR REPLACE FUNCTION neutral_pov() RETURNS smallint
LANGUAGE sql STABLE AS $$ SELECT p.id FROM points_of_view p WHERE p.kind = 'canon' $$;
-- The points of view a reader may pick on a day, the setting's pop-up menu: the canon's
-- neutral one and each party's while its view stands, de facto states' among them (x-artsakh's until 2024); never a
-- provider's reading, which is a release's, not a reader's. country_key is what the client pre-selects by: the view
-- whose party is the browser's region (uk-UA: Ukraine's).
CREATE OR REPLACE FUNCTION pickable_povs(day int DEFAULT NULL)
RETURNS TABLE (pov_id smallint, key varchar, kind varchar, country_key varchar)
LANGUAGE sql STABLE AS $$
  SELECT p.id, p.key, p.kind, c.key FROM points_of_view p LEFT JOIN countries c ON c.id = p.party_country_id
   WHERE p.kind IN ('canon', 'party') AND p.valid @> coalesce(day, (SELECT today_day())) $$;

-- The days a release speaks for, and every row of it with them (D049): from the start of its situation's year to
-- the start of the next release's year; the last one onward; a backfill its own year only. A staged release ends the
-- days of none but another staged one (a preview of what publishing both would read): what readers read today stays as
-- it was until it is published (the 2027 release staged in January 2027 leaves the 2026 one speaking for that January).
-- A provisional release, a provider's mirror, has no history (a test administrative view until the canon's first
-- release lands): it speaks for every day, so a trip to Florence in 2018 or to Lviv in 1950 reads the mirror's leaf and
-- country, until a release replaces it (release_goes_live() withdraws it), and for none after. Once a release is live, a day before
-- the first release, and a day between a backfill and the next release, is one no release speaks for: it reads no
-- country (#616), the trip counts on the leaf current_release() reads for its days, and no change is read from that silence
-- (country_changed()).
CREATE OR REPLACE FUNCTION release_days(rel smallint) RETURNS int4range
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN r.kind = 'provisional'
              THEN CASE WHEN r.state = 'withdrawn' THEN 'empty'::int4range ELSE '(,)'::int4range END
              ELSE int4range(civil_day(extract(year FROM r.situation_on)::int, 1, 1),
                   CASE WHEN r.kind = 'backfill' THEN civil_day(extract(year FROM r.situation_on)::int + 1, 1, 1)
                        ELSE (SELECT civil_day(extract(year FROM n.situation_on)::int, 1, 1) FROM canon_releases n
                               WHERE (n.state = 'live' OR (n.state = 'staged' AND r.state = 'staged'))
                                 AND n.kind <> 'backfill' AND n.situation_on > r.situation_on
                                 AND extract(year FROM n.situation_on) > extract(year FROM r.situation_on)
                               ORDER BY n.situation_on LIMIT 1) END) END
    FROM canon_releases r WHERE r.id = rel
$$;
-- The day a release is read on when a read names none: today where the release speaks for today, else its own last
-- day (a release a later one replaced) or its first (one situated ahead). A release states one situation (D049), so its
-- countries are the ones it states on any of its days.
CREATE OR REPLACE FUNCTION release_day(rel smallint) RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN d.r @> (SELECT today_day()) THEN (SELECT today_day())
              WHEN upper(d.r) <= (SELECT today_day()) THEN upper(d.r) - 1
              ELSE coalesce(lower(d.r), (SELECT today_day())) END
    FROM (SELECT coalesce(release_days(rel), '(,)'::int4range) AS r) d $$;
-- Which live release speaks on days, in order (D049): the one ranking every reader of the release of a day reads
-- (current_release(), place_countries()), so a day has one release and a place one country with its region. Today,
-- and days that hold it, are read on the latest live release situated that is not a backfill (the mirror until the
-- first release lands), after a backfill whose year the days reach: the canon of today is the newest the curators
-- published, whatever the year it is situated in, so the map, a trip of today and a map's closing today read one
-- release. Other days: a release whose days meet the days read comes first; then a backfill, whose year is its own, before the
-- release whose days hold that year (Lwów in 1935 reads the 1935 backfill, not a release of 1934), and a backfill is
-- never read outside its year; then, for days no live release speaks for, the release situated nearest the days'
-- start (a trip to Stepanakert in 2005, before the first live release, stood in the 2007 release's Artsakh, not in the
-- 2024 release's Azerbaijan); then the later situated, and the later imported for a total order. Given no days, today's, read without any release's days, since a backfill never meets them. Two live releases of one kind
-- and year never compete: publishing a correction withdraws the release it corrects (release_replaces()), a backfill
-- included, which restates its year's whole ground. rank 1 speaks first.
CREATE OR REPLACE FUNCTION releases_on(days int4range DEFAULT NULL) RETURNS TABLE (release_id smallint, rank bigint)
LANGUAGE sql STABLE AS $$
  SELECT r.id, row_number() OVER (ORDER BY h.meets OR (q.today AND r.kind <> 'backfill') DESC, r.kind = 'backfill' DESC,
                                           CASE WHEN NOT q.today THEN abs(r.situation_on - DATE '1970-01-01' - lower(days)) END,
                                           r.situation_on DESC, r.id DESC)
    FROM canon_releases r
   CROSS JOIN (SELECT days IS NULL OR days @> (SELECT today_day()) AS today) q
   CROSS JOIN LATERAL (SELECT CASE WHEN days IS NULL THEN false ELSE coalesce(release_days(r.id) && days, false) END AS meets) h
   WHERE r.state = 'live' AND (r.kind <> 'backfill' OR h.meets)
$$;
-- The release read on days (a trip's, #2579, ADR-0219 d6), today's when none are given: the first releases_on() ranks.
CREATE OR REPLACE FUNCTION current_release(days int4range DEFAULT NULL) RETURNS smallint
LANGUAGE sql STABLE AS $$ SELECT o.release_id FROM releases_on(days) o ORDER BY o.rank LIMIT 1 $$;

-- A release's leaves: its regions no region of it names as parent. The counting layer (ADR-0219 d3), and the one
-- statement of what a leaf is: every reader that asks it composes this.
CREATE OR REPLACE FUNCTION release_leaves(rel smallint) RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  SELECT crr.region_id FROM canon_region_releases crr
   WHERE crr.release_id = rel
     AND NOT EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = rel AND c.parent_region_id = crr.region_id)
$$;

-- The name a canon region goes by: its name in the latest release that holds it, a published one before a staged
-- one, so a closed region's tick reads the name it last had (Artsakh).
CREATE OR REPLACE FUNCTION canon_region_name(region int) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT crr.name FROM canon_region_releases crr JOIN canon_releases r ON r.id = crr.release_id
   WHERE crr.region_id = region
   ORDER BY (r.state = 'staged'), (r.kind = 'backfill'), r.situation_on DESC, r.id DESC LIMIT 1 $$;

-- Which side of a line a point lies on, as the line runs: left or right of its nearest segment (D066). A piece a
-- line cut is sided by a point of it next to the line, so a line that bends round a piece sides it by the stretch it
-- shares with it.
CREATE OR REPLACE FUNCTION line_side(line geometry, pt geometry) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN (ST_X(ST_EndPoint(s.geom)) - ST_X(ST_StartPoint(s.geom))) * (ST_Y(pt) - ST_Y(ST_StartPoint(s.geom)))
                 - (ST_Y(ST_EndPoint(s.geom)) - ST_Y(ST_StartPoint(s.geom))) * (ST_X(pt) - ST_X(ST_StartPoint(s.geom))) > 0
              THEN 'left' ELSE 'right' END
    FROM ST_DumpSegments(line) s ORDER BY ST_Distance(s.geom, pt), s.path LIMIT 1 $$;
CREATE OR REPLACE FUNCTION piece_side(line geometry, piece geometry) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT line_side(line, ST_PointOnSurface(CASE WHEN ST_IsEmpty(x.g) THEN piece ELSE x.g END))
    FROM (SELECT ST_CollectionExtract(ST_Intersection(piece, ST_Buffer(line, 1e-4)), 3) AS g) x $$;

-- The connected parts of each region's ground (D073), as the canon reads them: the polygons its ground makes, so two
-- bricks that meet at a point alone are two parts (a polygon never hangs together by a point) and two that share an
-- edge, however short, are one. Bricks cluster as GEOS's intersects predicate reads them (ST_ClusterIntersectingWin, one
-- indexed pass: ST_ClusterDBSCAN at a distance of 0 groups the same bricks but measures each pair vertex by vertex, minutes
-- on a donor of many detailed units), which also joins two bricks a point holds. A cut is where ground comes to meet at a
-- point alone (Northern Cyprus's outline crossing the buffer zone's leaves two of Cyprus's slivers corner to corner), so
-- each cluster that holds a cut brick and is not its region's largest is read as the polygons of its union, each brick
-- going with the polygon its inner point lies in. The largest, the main land, is kept whole: uniting Russia's or India's
-- costs minutes, and a part a point alone holds to it stays in it. derive_release() (step 4) and release_problems() read
-- the parts here, so the derivation and its check never count them apart. Each brick once, with its region (bs, rs).
CREATE OR REPLACE FUNCTION ground_parts(bs bigint[], rs int[]) RETURNS TABLE (brick_id bigint, part int)
LANGUAGE sql STABLE AS $$
  WITH g AS MATERIALIZED (
    SELECT x.b AS brick_id, x.r AS region_id, br.geom, br.parent_brick_id IS NOT NULL AS cut,
           ST_ClusterIntersectingWin(br.geom) OVER (PARTITION BY x.r) AS k
      FROM unnest(bs, rs) AS x(b, r) JOIN bricks br ON br.id = x.b),
  c AS MATERIALIZED (
    SELECT g.region_id, g.k,
           count(*) > 1 AND bool_or(g.cut) AND rank() OVER (PARTITION BY g.region_id ORDER BY sum(ST_Area(g.geom)) DESC, g.k) > 1 AS split
      FROM g GROUP BY g.region_id, g.k),
  poly AS (
    SELECT c.region_id, c.k, d.path[1] AS n, d.geom
      FROM c CROSS JOIN LATERAL ST_Dump((SELECT ST_Union(g.geom) FROM g WHERE g.region_id = c.region_id AND g.k = c.k)) d
     WHERE c.split)
  SELECT g.brick_id, dense_rank() OVER (PARTITION BY g.region_id ORDER BY g.k, coalesce(p.n, 0))::int
    FROM g JOIN c ON c.region_id = g.region_id AND c.k = g.k
    LEFT JOIN LATERAL (
      SELECT poly.n FROM poly WHERE c.split AND poly.region_id = g.region_id AND poly.k = g.k
       ORDER BY ST_Distance(poly.geom, ST_PointOnSurface(g.geom)), poly.n LIMIT 1) p ON true
$$;

-- derive_release()'s work tables, a row type each: the call makes each table of its type, and each step that reads
-- one states it to the checker by it (plpgsql_check_pragma(), § 0). A DO block, because CREATE TYPE has no IF NOT EXISTS.
DO $$ BEGIN
    IF to_regtype('derive_wk_row') IS NULL THEN
        CREATE TYPE derive_wk_row AS (brick_id bigint, region_id int, rule_id int, piece_id int, contested_by int[]);
        CREATE TYPE derive_held_row AS (brick_id bigint, region_id int, rule_id int);
        CREATE TYPE derive_cut_row AS (brick_id bigint, donor_region_id int, held_rule int, contested_by int[], remnants_region_id int,
                                       part int, geom geometry);
        CREATE TYPE derive_shared_row AS (piece bigint, across boolean, region_id int, rule_id int);
    END IF;
END $$;

-- Derives a staged release from its rules, re-importing in place (contract C1, C4, C5), set-based except for the loops over
-- its own geometries and the overlaps of its providers' units (a release has tens):
--   1. the deepest include holds a whole brick of a provider edition the release states, and a shallower
--      include of another region must exclude it (the explicit policy: two holders and no exclude stop the import, contract C1);
--      a unit the release leaves out (left_out) is held by none;
--   1b. the common layer: where two stated editions' units the release holds overlap, or two units of one edition it gives
--      to two regions, both are cut, so the ground they share is a brick (of one edition, each piece of it), which goes to the region whose
--      rules the other's unit is not excluded from: across providers two holders of it stop the import as within one,
--      and of one edition a piece two regions hold goes by D078, to the holder the release states or, where it states
--      none, to the claimant with the longer shared border (below);
--   2. own areas, donors' own areas first (the donor graph, a cycle refused), cut their donors' bricks (a piece of one
--      edition a donor claims under D078 among them, whoever holds it: the outline decides that ground) and take the
--      inside: an outline is clipped to the units of the regions it takes from (R047 as D062 amends it), so Northern
--      Cyprus's outline, drawn out to its territorial sea, takes Cyprus's land and no water. Every area, with donors or
--      none, adds what of the land it states (own_geometries.land, never the outline) no unit of a stated edition
--      draws, land its providers draw nowhere (Mbanié, the Peñón de Alhucemas, Rockall: D074 (4)), and never sea.
--      What a cut leaves of a donor's brick stays the donor's, part by part, but for
--      D072: a donor whose remnants the release sends on (Artsvashen's AM>AZ) gives that receiver each part that touches
--      none of its other ground, never its main land;
--   3. lines, in the order the release lists them, split every brick of every donor they cross (Jutland and Zealand
--      alike; a D078 piece a donor claims among them), and each piece goes by the side it lies on: the holder point's side to the line's region, the other to
--      the donor's remnants receiver, else it stays;
--   4. the parts the canon's D073 pass cut off (canon_cut_pieces), once every own geometry has cut, as the canon
--      cuts them: each listed row over the cut's floor takes the donor's cut-off part its point lies in and moves it
--      whole to its receiver, or marks it kept; nothing is re-derived here (release_problems() checks the list
--      against the cut);
--   5. the places are placed again in it (place_places), the bricks again only where it cut new ones.
-- Each brick records what placed it. The release's shapes are cleared until build_canon_shapes() draws them anew,
-- and the release is marked derived from what it states now (guard_release_staged clears the mark). Each numbered step
-- but the last is a function of its own, as settle()'s are: derive_release_holds(), derive_release_overlaps() and
-- derive_release_shared() (step 1b, its holders 1c), derive_release_areas() (by area: derive_area_cut(),
-- derive_area_land()), derive_release_lines() and derive_release_cut_pieces(), over the work tables the call
-- made (derive_wk: each brick and its holder, as the steps before leave them); a step reads what the steps before it
-- wrote, so none is called but by derive_release(), and each runs as tyr_settle, closed to the application (§ 17).
CREATE OR REPLACE FUNCTION derive_release(rel smallint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  st canon_releases.state%TYPE;
  ids int[];
  rebrick int[];
BEGIN
  -- one derivation at a time, whichever release it derives
  PERFORM pg_advisory_xact_lock(lock_space('release'));
  st := (SELECT state FROM canon_releases WHERE id = rel);
  IF st IS DISTINCT FROM 'staged' THEN
    RAISE EXCEPTION 'release % is %; only a staged release is derived, and a published one stays as it was published', rel, coalesce(st, 'not there') USING ERRCODE = 'check_violation';
  END IF;
  DELETE FROM canon_region_bricks WHERE release_id = rel;
  DELETE FROM canon_leaf_edges WHERE release_id = rel;
  DELETE FROM shapes WHERE release_id = rel;
  -- its own work tables (own_work_tables(), as settle()'s), made once a session and emptied per call, which its
  -- steps read and write: a table of one of their names that a session made stops the derivation (42501), never read
  IF NOT own_work_tables('derive_wk', 'derive_held', 'derive_cut', 'derive_shared') THEN
    CREATE TEMP TABLE derive_wk OF derive_wk_row (PRIMARY KEY (brick_id), region_id WITH OPTIONS NOT NULL) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE derive_held OF derive_held_row ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE derive_cut OF derive_cut_row (PRIMARY KEY (brick_id)) ON COMMIT DELETE ROWS;
    CREATE TEMP TABLE derive_shared OF derive_shared_row ON COMMIT DELETE ROWS;
  END IF;
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)', 'table: derive_held(LIKE derive_held_row)', 'table: derive_cut(LIKE derive_cut_row)', 'table: derive_shared(LIKE derive_shared_row)');
  DELETE FROM derive_wk; DELETE FROM derive_held; DELETE FROM derive_cut; DELETE FROM derive_shared;
  -- a loader has just written the release's regions, rules and attributions, and a base-layer load the units and the
  -- bricks (clean_units(), seed_bricks()): the planner reads them, never the statistics from before them, or every brick's check of its
  -- region and its rule (a foreign key of two columns, planned here for its values) and every leaf's countries scan
  -- the whole release through its own index, and the overlap step pairs every two touching bricks of a layer whose
  -- statistics autovacuum has yet to read as if the layer had no shape; a plain ANALYZE, so a second derivation waits
  -- for this one's commit (follow_statistics() says why a derivation waits and a run does not)
  ANALYZE administrative_divisions, canon_region_releases, canon_rules, canon_rule_donors, canon_cut_pieces, attributions, bricks, brick_pieces;
  -- 1. includes and excludes, on the whole bricks of the stated editions' leaf units the release does not leave out
  PERFORM derive_release_holds(rel);
  -- 1b. the common layer: two stated editions' units that overlap, or two units of one edition given to two regions,
  -- cut so the ground they share is a brick (of one edition, a brick per piece) and its holder named, or of one edition
  -- given by D078's longer border
  PERFORM derive_release_overlaps(rel);
  -- 1c. each shared brick's holder, or the import stopped where none or two hold it
  PERFORM derive_release_shared(rel);
  -- 2. own areas, in the order of the donor graph: a rule runs after the own areas of the regions it takes from
  PERFORM derive_release_areas(rel);
  -- 3. lines, in the order the release lists them
  PERFORM derive_release_lines(rel);
  -- 4. the parts the canon's D073 pass cut off (canon_cut_pieces)
  PERFORM derive_release_cut_pieces(rel);

  INSERT INTO canon_region_bricks (release_id, brick_id, region_id, rule_id, piece_id, contested_by)
  SELECT rel, brick_id, region_id, rule_id, piece_id, contested_by FROM derive_wk;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- a release writes a world of rows at once: the planner reads them from here on (this placement, the views derived
  -- over it at its publish), never the statistics of the table before them
  ANALYZE bricks, brick_pieces, canon_region_bricks;
  -- 5. the bricks of the places in what it cut, then every place, in this release: every place's row locked first, in
  -- id order, as settle locks the places it writes, so a settle of a place in progress commits first and one that starts
  -- waits for this commit, and nothing else waits on it (lock_space()): it writes this release's rows and the places'
  -- bricks, and no view's pair, which the views read on the release they were derived on (their derivation at the act's
  -- worker writes them)
  PERFORM 1 FROM places p WHERE p.merged_into_id IS NULL ORDER BY p.id FOR NO KEY UPDATE;
  rebrick := ARRAY(SELECT DISTINCT p.id FROM bricks nb JOIN brick_pieces bp ON bp.brick_id = nb.id
                     JOIN places p ON (p.location && bp.geom AND ST_Intersects(p.location, bp.geom))
                                   OR (p.outline && bp.geom AND ST_Intersects(p.outline, bp.geom))
                                   OR (p.line && bp.geom AND ST_Intersects(p.line, bp.geom))
                    WHERE nb.first_release_id = rel AND p.merged_into_id IS NULL);
  ids := ARRAY(SELECT p.id FROM places p WHERE p.merged_into_id IS NULL ORDER BY p.id);
  PERFORM place_places(ids, ARRAY[rel], rebrick, ids, false);
  UPDATE canon_releases SET derived = true WHERE id = rel;
  RETURN n;
END $$;

-- derive_release()'s step 1: includes and excludes, on the whole bricks of the stated editions' leaf units the
-- release does not leave out (derive_held: each brick with every region its rules hold it for), then each brick to
-- its one holder (derive_wk); two holders and no exclude stop the import (R004).
CREATE OR REPLACE FUNCTION derive_release_holds(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)', 'table: derive_held(LIKE derive_held_row)');
  INSERT INTO derive_held (brick_id, region_id, rule_id)
    WITH RECURSIVE anc AS (
        SELECT d.id AS unit_id, d.id AS anc_id, 0 AS depth FROM administrative_divisions d
         WHERE d.provider_id IN (SELECT e.provider_id FROM canon_release_editions e WHERE e.release_id = rel)
           AND NOT EXISTS (SELECT 1 FROM administrative_divisions c WHERE c.parent_id = d.id)
      UNION ALL
        SELECT anc.unit_id, d.parent_id, anc.depth + 1 FROM anc JOIN administrative_divisions d ON d.id = anc.anc_id
         WHERE d.parent_id IS NOT NULL),
    out_units AS (SELECT DISTINCT anc.unit_id FROM anc JOIN administrative_divisions d ON d.id = anc.anc_id
                    JOIN canon_release_editions e ON e.release_id = rel AND e.provider_id = d.provider_id
                   WHERE d.provider_key = ANY (e.left_out)),
    hits AS (
      SELECT b.id AS brick_id, ru.id AS rule_id, ru.region_id, ru.role, a.depth
        FROM bricks b JOIN anc a ON a.unit_id = b.division_id
        JOIN canon_rules ru ON ru.release_id = rel AND ru.division_id = a.anc_id
       WHERE b.parent_brick_id IS NULL AND b.division_id NOT IN (SELECT unit_id FROM out_units))
    -- the shallowest rule of each (brick, region) decides, one at each depth (canon_rules_one_per_unit); one sort, so
    -- the plan never depends on statistics the release's rules have yet to get
    SELECT s.brick_id, s.region_id, s.rule_id FROM (
      SELECT DISTINCT ON (hh.brick_id, hh.region_id) hh.brick_id, hh.region_id, hh.rule_id, hh.role
        FROM hits hh ORDER BY hh.brick_id, hh.region_id, hh.depth) s
     WHERE s.role = 'include';
  n := (SELECT count(*)::int FROM (SELECT brick_id FROM derive_held GROUP BY brick_id HAVING count(DISTINCT region_id) > 1) z);
  IF n > 0 THEN
    RAISE EXCEPTION 'release % gives % bricks to two regions and no exclude says which: a point lies in one region only (R004)', rel, n USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO derive_wk (brick_id, region_id, rule_id) SELECT DISTINCT ON (brick_id) brick_id, region_id, rule_id FROM derive_held ORDER BY brick_id, rule_id;
END $$;

-- derive_release()'s step 1b, the common layer: where the bricks of two stated editions' units overlap, or two units
-- of one edition the release gives to two regions, both are cut, so the ground they share is a brick; of one edition,
-- each piece of it is one (D078 gives each piece its own holder). It is cut from the brick of the edition with the lower id (of one edition, of
-- the unit with the lower id) by the other's unit and names both (its unit, and the unit that cut it in); which side it
-- hangs from decides nothing. Each keeps what lies outside the other, part by part, with its holder. The shared ground's holder is the region whose rules reach
-- it through one of the units it lies in, and whose deepest rule on none of them is an exclude: a region excludes the
-- other's unit to say the other holds the ground they share (Japan from GADM but for the Ogasawara Islands as
-- geoBoundaries draws them; Benin a unit of Togo's that its own overlaps). No holder, each region excluding the other's
-- unit, stops the import (R003), and so do two holders across providers (R004, contract C1). Within one edition the
-- overlap is the edition's own, found here, two drawings of one line (GADM's Benin and Togo by Koalou), on an edition
-- no one cleaned (clean_units() merges each such piece into one unit first, D079), and each piece goes by D078, so no
-- ground is left to none (D074, V001), in one statement: to the claimant with the longer shared border, the rule the
-- canon states it by (canon_overlaps, the canon's own list, is checked against it: release_strips()). A claimant's border with the piece is the length of the piece's edge its
-- other ground of the release touches, as the derivation leaves it here (every brick it holds but such pieces), measured
-- as geography; claimants with equal borders, an islet both units draw whole touching neither's other ground among
-- them, go by the canon region's identity (its external id, compared byte by byte whatever the database's collation),
-- never by an order of rows or files. The holder keeps the piece under its own include, the others named beside it
-- (contested_by): the release's check lists the piece with
-- its area (release_notes()), and a pin on it is asked its side
CREATE OR REPLACE FUNCTION derive_release_overlaps(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ov record;
  xg geometry;
  yg geometry;
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)');
  FOR ov IN SELECT o.x_unit, o.y_unit FROM release_overlaps() o LOOP
    xg := (SELECT geom FROM bricks WHERE division_id = ov.x_unit AND parent_brick_id IS NULL);
    yg := (SELECT geom FROM bricks WHERE division_id = ov.y_unit AND parent_brick_id IS NULL);
    -- the first unit's pieces that meet the other: the shared ground, cut in (piece by piece within one edition, each
    -- piece having its own holder under D078; whole across editions, whose holder the rules give), and each part of the
    -- rest, as cut_parts() states them, so the pieces tile the first unit
    WITH xp AS MATERIALIZED (
      SELECT w.brick_id, w.region_id, w.rule_id FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
       WHERE b.division_id = ov.x_unit AND b.geom && yg AND ST_Area(ST_Intersection(b.geom, yg)) > cut_floor()),
    gone AS (DELETE FROM derive_wk w USING xp WHERE w.brick_id = xp.brick_id RETURNING w.brick_id)
    INSERT INTO derive_wk (brick_id, region_id, rule_id)
    SELECT k.brick_id, xp.region_id, xp.rule_id
      FROM xp CROSS JOIN LATERAL add_cut_bricks(xp.brick_id, NULL, ov.y_unit, rel) k;
    -- the other's pieces that meet it keep each part of what lies outside it, which with the first unit's tiles both
    WITH yp AS MATERIALIZED (
      SELECT w.brick_id, w.region_id, w.rule_id FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
       WHERE b.division_id = ov.y_unit AND b.geom && xg AND ST_Area(ST_Intersection(b.geom, xg)) > cut_floor()),
    gone AS (DELETE FROM derive_wk w USING yp WHERE w.brick_id = yp.brick_id RETURNING w.brick_id)
    INSERT INTO derive_wk (brick_id, region_id, rule_id)
    SELECT k.brick_id, yp.region_id, yp.rule_id
      FROM yp CROSS JOIN LATERAL add_cut_bricks(yp.brick_id, NULL, ov.x_unit, rel, 'out') k;
  END LOOP;
END $$;

-- derive_release_overlaps()'s pairs: the units two stated editions draw over each other (each brick of every edition
-- but the one with most of them probes the others' bricks it meets), and the units of one edition given to two
-- regions whose insides overlap, over the floor, each pair once, in their order.
CREATE OR REPLACE FUNCTION release_overlaps() RETURNS TABLE (x_unit int, y_unit int)
LANGUAGE plpgsql STABLE AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)');
  RETURN QUERY
    WITH wk AS MATERIALIZED (
      SELECT w.brick_id, w.region_id, b.division_id, d.provider_id FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
        JOIN administrative_divisions d ON d.id = b.division_id),
    big AS (SELECT wk.provider_id FROM wk GROUP BY wk.provider_id ORDER BY count(*) DESC, wk.provider_id LIMIT 1),
    -- and of one edition, the whole bricks of two regions whose boxes meet, then of those the pairs whose insides
    -- overlap, read by the pieces of one that meet the other's box (brick_pieces), so two detailed units of a border
    -- are never related whole and only an overlapping pair is intersected
    bp AS MATERIALIZED (
      SELECT ab.id AS a_id, cb.id AS c_id, a.division_id AS a_unit, c.division_id AS c_unit
        FROM wk a JOIN bricks ab ON ab.id = a.brick_id AND ab.parent_brick_id IS NULL
        JOIN bricks cb ON cb.geom && ab.geom AND cb.id > ab.id AND cb.parent_brick_id IS NULL
        JOIN wk c ON c.brick_id = cb.id AND c.region_id <> a.region_id AND c.provider_id = a.provider_id),
    ovp AS (
      SELECT bp.* FROM bp
       WHERE EXISTS (SELECT 1 FROM bricks cb JOIN brick_pieces pa ON pa.brick_id = bp.a_id AND pa.geom && cb.geom
                       JOIN brick_pieces pc ON pc.brick_id = bp.c_id AND pc.geom && pa.geom
                      WHERE cb.id = bp.c_id AND ST_Relate(pa.geom, pc.geom, '2********')))
    SELECT DISTINCT CASE WHEN wk.provider_id < od.provider_id THEN db.division_id ELSE ob.division_id END AS x_unit,
                    CASE WHEN wk.provider_id < od.provider_id THEN ob.division_id ELSE db.division_id END AS y_unit
      FROM wk JOIN bricks db ON db.id = wk.brick_id
      JOIN bricks ob ON ob.geom && db.geom AND ob.parent_brick_id IS NULL AND ob.division_id IS NOT NULL
      JOIN derive_wk ow ON ow.brick_id = ob.id
      JOIN administrative_divisions od ON od.id = ob.division_id AND od.provider_id <> wk.provider_id
     WHERE wk.provider_id <> (SELECT big.provider_id FROM big) AND ST_Area(ST_Intersection(db.geom, ob.geom)) > cut_floor()
    UNION
    SELECT least(o.a_unit, o.c_unit), greatest(o.a_unit, o.c_unit)
      FROM ovp o JOIN bricks ab ON ab.id = o.a_id JOIN bricks cb ON cb.id = o.c_id
     WHERE ST_Area(ST_Intersection(ab.geom, cb.geom)) > cut_floor()
     ORDER BY 1, 2;
END $$;

-- derive_release()'s step 1c: each brick the overlaps left shared, the units it lies in and its holder; the import
-- stops where two regions or none hold one (R004, R003); then the shared ground one region holds goes to it, and
-- each piece of one edition two regions hold to its holder by D078.
CREATE OR REPLACE FUNCTION derive_release_shared(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  k integer;
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)', 'table: derive_shared(LIKE derive_shared_row)');
  -- each shared brick, the units it lies in (its own, and each that cut it in) and its holder
  INSERT INTO derive_shared (piece, across, region_id, rule_id)
    WITH RECURSIVE up AS (
        SELECT w.brick_id AS piece, b.parent_brick_id, b.division_id, b.cut_by_unit, b.cut_side
          FROM derive_wk w JOIN bricks b ON b.id = w.brick_id WHERE b.cut_by_unit IS NOT NULL
        UNION ALL
        SELECT up.piece, p.parent_brick_id, p.division_id, p.cut_by_unit, p.cut_side FROM up JOIN bricks p ON p.id = up.parent_brick_id),
    lies AS (SELECT up.piece, up.division_id AS unit FROM up UNION SELECT up.piece, up.cut_by_unit FROM up WHERE up.cut_side = 'in' AND up.cut_by_unit IS NOT NULL),
    -- across: the units it lies in are two providers'
    shared AS (SELECT lies.piece, count(DISTINCT d.provider_id) > 1 AS across FROM lies JOIN administrative_divisions d ON d.id = lies.unit
                GROUP BY lies.piece HAVING count(*) > 1),
    anc AS (
        SELECT l.piece, l.unit AS chain, l.unit AS node, 0 AS depth FROM lies l WHERE l.piece IN (SELECT piece FROM shared)
        UNION ALL
        SELECT a.piece, a.chain, d.parent_id, a.depth + 1 FROM anc a JOIN administrative_divisions d ON d.id = a.node WHERE d.parent_id IS NOT NULL),
    decides AS (
        SELECT DISTINCT ON (a.piece, ru.region_id, a.chain) a.piece, ru.region_id, ru.id AS rule_id, ru.role
          FROM anc a JOIN canon_rules ru ON ru.release_id = rel AND ru.division_id = a.node
         ORDER BY a.piece, ru.region_id, a.chain, a.depth),
    hold AS (
        SELECT x.piece, x.region_id, min(x.rule_id) FILTER (WHERE x.role = 'include') AS rule_id FROM decides x
         GROUP BY x.piece, x.region_id HAVING bool_or(x.role = 'include') AND NOT bool_or(x.role = 'exclude'))
    SELECT s.piece, s.across, h.region_id, h.rule_id FROM shared s LEFT JOIN hold h ON h.piece = s.piece;
  SELECT (count(*) FILTER (WHERE z.across AND z.holders > 1))::int, (count(*) FILTER (WHERE z.holders = 0))::int INTO n, k
    FROM (SELECT piece, bool_or(across) AS across, count(region_id) AS holders FROM derive_shared GROUP BY piece) z;
  IF n > 0 THEN
    RAISE EXCEPTION 'release % gives % bricks two providers'' units share to two regions and no exclude says which: a point lies in one region only (R004)', rel, n
      USING ERRCODE = 'check_violation';
  END IF;
  IF k > 0 THEN
    RAISE EXCEPTION 'release % gives % bricks two units share to no region: each region holding one excludes the other, and every point lies in a region (R003)', rel, k
      USING ERRCODE = 'check_violation';
  END IF;
  -- the shared ground one region holds, then each piece of one edition two regions hold (D078): to the claimant whose
  -- other ground shares the longest border with it
  UPDATE derive_wk w SET region_id = h.region_id, rule_id = h.rule_id
    FROM derive_shared h WHERE w.brick_id = h.piece AND h.piece IN (SELECT piece FROM derive_shared GROUP BY piece HAVING count(*) = 1);
  WITH strip AS MATERIALIZED (SELECT piece FROM derive_shared GROUP BY piece HAVING count(*) > 1),
  claim AS MATERIALIZED (
    SELECT h.piece, h.region_id, h.rule_id, cr.external_id, coalesce(m.border, 0) AS border
      FROM derive_shared h JOIN strip s ON s.piece = h.piece JOIN bricks sb ON sb.id = h.piece
      JOIN canon_regions cr ON cr.id = h.region_id
     CROSS JOIN LATERAL (
       SELECT sum(ST_Length(ST_CollectionExtract(ST_Intersection(ST_Boundary(sb.geom), b.geom), 2)::geography)) AS border
         FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
        WHERE w.region_id = h.region_id AND b.geom && sb.geom AND w.brick_id NOT IN (SELECT piece FROM strip)) m),
  holder AS (SELECT DISTINCT ON (c.piece) c.* FROM claim c ORDER BY c.piece, c.border DESC, c.external_id COLLATE "C")
  UPDATE derive_wk w SET region_id = x.region_id, rule_id = x.rule_id,
         contested_by = ARRAY(SELECT c.region_id FROM claim c WHERE c.piece = x.piece AND c.region_id <> x.region_id ORDER BY c.region_id)
    FROM holder x WHERE w.brick_id = x.piece;
END $$;

-- derive_release()'s step 2: own areas, in the order of the donor graph: a rule runs after the own areas of the
-- regions it takes from, and a cycle stops the import; each cuts its donors' bricks and takes the inside, and adds
-- the land it states that no unit of a stated edition draws.
CREATE OR REPLACE FUNCTION derive_release_areas(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  ordered int[];
  cyc text;
BEGIN
  WITH RECURSIVE ar AS (
    SELECT ru.id, ru.region_id FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id
     WHERE ru.release_id = rel AND ru.role = 'include' AND og.shape = 'area'),
  dn AS (SELECT d.rule_id, d.donor_region_id FROM canon_rule_donors d WHERE d.release_id = rel),
  walk AS (
    SELECT ar.id AS start, ar.id, ARRAY[ar.id] AS path, false AS cycle FROM ar
    UNION ALL
    SELECT w.start, d.id, w.path || d.id, d.id = ANY (w.path)
      FROM walk w JOIN dn ON dn.rule_id = w.id JOIN ar d ON d.region_id = dn.donor_region_id AND d.id <> w.id
     WHERE NOT w.cycle)
  SELECT (SELECT string_agg(DISTINCT start::text, ',') FROM walk WHERE cycle),
         ARRAY(SELECT start FROM walk GROUP BY start ORDER BY max(cardinality(path)), start)
    INTO cyc, ordered;
  IF cyc IS NOT NULL THEN
    RAISE EXCEPTION 'the own areas of release % take from each other in a cycle (rules %): an area is cut after the areas it takes from, so no order cuts them', rel, cyc USING ERRCODE = 'check_violation';
  END IF;
  FOR r IN SELECT ru.id AS rule_id, ru.region_id, og.id AS og_id, og.geom AS og, og.land
             FROM unnest(ordered) WITH ORDINALITY o(rule_id, k) JOIN canon_rules ru ON ru.id = o.rule_id
             JOIN own_geometries og ON og.id = ru.own_geometry_id
            ORDER BY o.k LOOP
    PERFORM derive_area_cut(rel, r.rule_id, r.region_id, r.og_id, r.og);
    CONTINUE WHEN r.land IS NULL;
    PERFORM derive_area_land(rel, r.rule_id, r.region_id, r.og_id, r.land);
  END LOOP;
END $$;

-- derive_release_areas()'s cut of one own area (the rule p_rule of region p_region, its geometry p_og_id drawn p_og):
-- the donors' bricks the outline meets cut, the inside taken, and what the cut left handed on as D072 says.
CREATE OR REPLACE FUNCTION derive_area_cut(rel smallint, p_rule int, p_region int, p_og_id int, p_og geometry) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)', 'table: derive_cut(LIKE derive_cut_row)');
  DELETE FROM derive_cut;
  -- the donors' bricks the outline meets, a piece one of them claims under D078 among them (the outline decides
  -- that ground, whoever holds the piece), each cut as cut_parts() states: a brick with an inside and no rest goes
  -- over as it is, one with both is cut, the inside to the region and the rest, part by part, kept aside, its D072
  -- receiver the holder's where the holder gives
  WITH donor AS MATERIALIZED (
    SELECT w.brick_id, w.region_id, w.rule_id AS held_rule, w.contested_by, dr.remnants_region_id
      FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
      JOIN LATERAL (SELECT max(d.remnants_region_id) FILTER (WHERE d.donor_region_id = w.region_id) AS remnants_region_id
                      FROM canon_rule_donors d
                     WHERE d.rule_id = p_rule AND (d.donor_region_id = w.region_id OR d.donor_region_id = ANY (w.contested_by))
                    HAVING count(*) > 0) dr ON true
     WHERE b.geom && p_og AND ST_Intersects(b.geom, p_og)),
  cp AS MATERIALIZED (SELECT d.brick_id, c.side FROM donor d CROSS JOIN LATERAL cut_parts(d.brick_id, p_og_id, NULL) c),
  taken AS (SELECT DISTINCT cp.brick_id FROM cp WHERE cp.side = 'in'),
  whole AS (
    UPDATE derive_wk w SET region_id = p_region, rule_id = p_rule, contested_by = NULL FROM taken t
     WHERE w.brick_id = t.brick_id AND NOT EXISTS (SELECT 1 FROM cp WHERE cp.brick_id = t.brick_id AND cp.side = 'out')
    RETURNING w.brick_id),
  cut AS (SELECT t.brick_id FROM taken t WHERE t.brick_id NOT IN (SELECT brick_id FROM whole)),
  gone AS (DELETE FROM derive_wk w USING cut WHERE w.brick_id = cut.brick_id RETURNING w.brick_id),
  made AS MATERIALIZED (
    SELECT d.region_id, d.held_rule, d.contested_by, d.remnants_region_id, k.side, k.part, k.brick_id, k.geom
      FROM donor d JOIN cut c ON c.brick_id = d.brick_id CROSS JOIN LATERAL add_cut_bricks(d.brick_id, p_og_id, NULL, rel) k),
  inside AS (
    INSERT INTO derive_wk (brick_id, region_id, rule_id) SELECT m.brick_id, p_region, p_rule FROM made m WHERE m.side = 'in')
  INSERT INTO derive_cut (brick_id, donor_region_id, held_rule, contested_by, remnants_region_id, part, geom)
  SELECT m.brick_id, m.region_id, m.held_rule, m.contested_by, m.remnants_region_id, m.part, m.geom FROM made m WHERE m.side = 'out';
  -- what the cut left stays its donor's, but for D072: where the release sends a donor's remnants on, each part that
  -- touches none of the donor's other ground goes there, never the donor's main land (its largest part, where the
  -- donor has no other ground)
  INSERT INTO derive_wk (brick_id, region_id, rule_id, contested_by)
  SELECT x.brick_id, CASE WHEN x.moves THEN x.remnants_region_id ELSE x.donor_region_id END,
         CASE WHEN x.moves THEN p_rule ELSE x.held_rule END, CASE WHEN NOT x.moves THEN x.contested_by END
    FROM (SELECT c.*,
                 c.remnants_region_id IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
                                  WHERE w.region_id = c.donor_region_id AND b.geom && c.geom AND ST_Intersects(b.geom, c.geom))
                 AND (EXISTS (SELECT 1 FROM derive_wk w WHERE w.region_id = c.donor_region_id)
                      OR c.brick_id <> (SELECT o.brick_id FROM derive_cut o WHERE o.donor_region_id = c.donor_region_id
                                         ORDER BY ST_Area(o.geom) DESC, o.brick_id LIMIT 1)) AS moves
            FROM derive_cut c) x;
END $$;

-- derive_release_areas()'s land of one own area (as derive_area_cut()'s, with the land p_land it states).
CREATE OR REPLACE FUNCTION derive_area_land(rel smallint, p_rule int, p_region int, p_og_id int, p_land geometry) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  held bigint[];
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)');
  -- what of the land the area states no unit of a stated edition draws, land its providers draw nowhere, is the
  -- area's, donors or none (D074 (4)): its land, never its outline, so the water Northern Cyprus's outline is drawn
  -- out to is no one's ground, and Mbanié, an islet no unit draws, has ground though its donor's units hold none of it
  held := ARRAY(SELECT b.id FROM bricks b
                 WHERE b.geom && p_land AND ST_Intersects(b.geom, p_land)
                   AND ((b.parent_brick_id IS NULL
                         AND b.division_id IN (SELECT d.id FROM administrative_divisions d JOIN canon_release_editions e ON e.release_id = rel AND e.provider_id = d.provider_id))
                        OR b.id IN (SELECT w.brick_id FROM derive_wk w)));
  IF ST_Area(ST_CollectionExtract(ST_Difference(p_land, coalesce((SELECT ST_Union(b.geom) FROM bricks b WHERE b.id = ANY (held)),
                                                               'SRID=4326;GEOMETRYCOLLECTION EMPTY'::geometry)), 3)) > cut_floor() THEN
    INSERT INTO derive_wk (brick_id, region_id, rule_id)
    SELECT x.brick_id, p_region, p_rule FROM (SELECT add_brick(NULL, p_og_id, NULL, rel, held) AS brick_id) x
     WHERE NOT EXISTS (SELECT 1 FROM derive_wk w WHERE w.brick_id = x.brick_id);
  END IF;
END $$;

-- derive_release()'s step 3: lines, in the order the release lists them, each splitting every brick of every donor it
-- crosses, each piece going by the side it lies on.
CREATE OR REPLACE FUNCTION derive_release_lines(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  hside text;
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)');
  FOR r IN SELECT ru.id AS rule_id, ru.region_id, ru.holder_point, og.id AS og_id, og.ref, og.geom AS og
             FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id
            WHERE ru.release_id = rel AND ru.role = 'include' AND og.shape = 'line'
            ORDER BY ru.id LOOP
    IF r.holder_point IS NULL THEN
      RAISE EXCEPTION 'D066: the line % of release % names no holder point', r.ref, rel USING ERRCODE = 'check_violation';
    END IF;
    hside := line_side(r.og, r.holder_point);
    WITH donor AS (
      SELECT w.brick_id, w.region_id, w.rule_id AS held_rule, w.contested_by, d.remnants_region_id,
             ARRAY(SELECT x.geom FROM ST_Dump(ST_Split(b.geom, r.og)) x) AS pieces
        FROM derive_wk w JOIN bricks b ON b.id = w.brick_id
        JOIN LATERAL (SELECT max(d.remnants_region_id) FILTER (WHERE d.donor_region_id = w.region_id) AS remnants_region_id
                        FROM canon_rule_donors d
                       WHERE d.rule_id = r.rule_id AND (d.donor_region_id = w.region_id OR d.donor_region_id = ANY (w.contested_by))
                      HAVING count(*) > 0) d ON true
       WHERE b.geom && r.og AND ST_Intersects(b.geom, r.og)),
    sides AS (
      SELECT DISTINCT dn.brick_id, dn.region_id, dn.held_rule, dn.contested_by, dn.remnants_region_id, piece_side(r.og, pc) AS side
        FROM donor dn CROSS JOIN LATERAL unnest(dn.pieces) pc
       WHERE cardinality(dn.pieces) > 1),
    split AS (SELECT brick_id FROM sides GROUP BY brick_id HAVING count(*) = 2),
    gone AS (DELETE FROM derive_wk w USING split s WHERE w.brick_id = s.brick_id RETURNING w.brick_id)
    INSERT INTO derive_wk (brick_id, region_id, rule_id, contested_by)
    SELECT add_brick(s.brick_id, r.og_id, s.side, rel),
           CASE WHEN s.side = hside THEN r.region_id ELSE coalesce(s.remnants_region_id, s.region_id) END,
           CASE WHEN s.side = hside OR s.remnants_region_id IS NOT NULL THEN r.rule_id ELSE s.held_rule END,
           CASE WHEN s.side <> hside AND s.remnants_region_id IS NULL THEN s.contested_by END
      FROM sides s WHERE s.brick_id IN (SELECT brick_id FROM split);
  END LOOP;
END $$;

-- derive_release()'s step 4: the parts the canon's D073 pass cut off (canon_cut_pieces). Each donor's ground falls
-- into connected parts, its largest the main land. A listed row takes the donor's other part its point lies in (the
-- canon gives each row the centre of its part's largest inner circle, inside the part as shipped), and moves it whole,
-- never a fraction of it, to its receiver: a kept row's receiver is the donor, so its part only records what placed
-- it. A part two rows lie in goes by the first; the other row then accounts for nothing, and release_problems() names
-- it. A row under the cut's floor names a part no cut keeps, and takes none: never the part beside its point. The
-- part is read as the cut draws it, in longitude and latitude: an edge read as a great circle bows off the line the
-- cut drew, 19 m on a straight edge of 0.4 degrees at 48 degrees north, more than a strip is wide. The parts are
-- ground_parts()'s, which release_problems() reads too: two bricks a point alone holds are two parts
CREATE OR REPLACE FUNCTION derive_release_cut_pieces(rel smallint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM plpgsql_check_pragma('table: derive_wk(LIKE derive_wk_row)');
  WITH lp AS MATERIALIZED (SELECT p.id, p.donor_region_id, p.receiver_region_id, p.at
                             FROM canon_cut_pieces p WHERE p.release_id = rel AND above_cut_floor(p.area_km2, p.at)),
  dg AS MATERIALIZED (
    SELECT w.brick_id, w.region_id, b.geom, gp.part AS k
      FROM (SELECT array_agg(w.brick_id) AS bs, array_agg(w.region_id) AS rs FROM derive_wk w
             WHERE w.region_id IN (SELECT lp.donor_region_id FROM lp)) a
      CROSS JOIN LATERAL ground_parts(a.bs, a.rs) gp
      JOIN derive_wk w ON w.brick_id = gp.brick_id JOIN bricks b ON b.id = w.brick_id),
  main AS (SELECT DISTINCT ON (dg.region_id) dg.region_id, dg.k FROM dg GROUP BY dg.region_id, dg.k
            ORDER BY dg.region_id, sum(ST_Area(dg.geom)) DESC, dg.k),
  near AS (
    SELECT DISTINCT ON (lp.id) lp.id, lp.receiver_region_id, dg.region_id, dg.k
      FROM lp JOIN dg ON dg.region_id = lp.donor_region_id AND dg.geom && lp.at AND ST_Intersects(dg.geom, lp.at)
     WHERE NOT EXISTS (SELECT 1 FROM main m WHERE m.region_id = dg.region_id AND m.k = dg.k)
     ORDER BY lp.id, dg.k),
  took AS (SELECT DISTINCT ON (n.region_id, n.k) n.* FROM near n ORDER BY n.region_id, n.k, n.id)
  UPDATE derive_wk w SET region_id = t.receiver_region_id, rule_id = NULL, piece_id = t.id, contested_by = NULL
    FROM took t JOIN dg ON dg.region_id = t.region_id AND dg.k = t.k
   WHERE w.brick_id = dg.brick_id;
END $$;
