-- 325-a-place-its-ground-places-is-not-asked-its-side.sql
--
-- The border ask no longer asks about a point place its own line or outline places (#2999,
-- ADR-0252 decision 1, ADR-0254): such a place is placed by that ground as well, so a line over the
-- border already puts it on both sides. Glienicke Bridge, whose 333 m line spans the Havel, is in
-- Berlin and in Brandenburg by its line, and was asked "Berlin or Brandenburg?" all the same.
-- What the file does:
--
--   1. place_border_leaves_expected() leaves out a place with an area or line row of
--      experience_shape_regions in the view. db/init/09-placement.sql declares it so and db:migrate
--      re-applies it after this file; the same body is declared here first, so that step 2 writes
--      the rows the new rule gives.
--   2. The leaves near each point are written again in the view the ask reads, by their one writer,
--      refresh_place_border_leaves(), under every place's region keys, as placement takes them: the
--      rows of a place its ground places go, and nothing is added. On the development catalogue on
--      2026-12-15 (replayed read-only), 1,024 places had leaves near their point and 886 keep them:
--      137 are placed by their own line (86) or outline (51), and the Western Wall has been an area
--      since its last placement. The open asks go from 380 to 308.
--
-- A curator's answer is kept (experience_border_answers): it stays what it was, and a line report
-- is still the canon's. It holds again if the place loses its ground and is asked with the same
-- leaves near it. On the development catalogue no place answered is placed by its ground.
--
-- Re-runnable: the function is replaced, and the writer writes only what differs.

BEGIN;

-- Class (c): the leaves near the point places `places` (NULL: every place) in the world view
-- `world_view`, as experience_border_leaves holds them, geometry over many points. The leaf a
-- coordinate lies in is read by point_regions(), as placement reads it, so the rows hold for a point
-- moved within a curator's transaction before placement runs; a point in two leaves or in none is not
-- asked (no leaf, or a strait, is the held-by-no-region check's). A point place whose own line or
-- outline places it (an area or line row of experience_shape_regions in the view, which placement
-- writes before it calls this) is not asked either: it is in every leaf its ground and its point place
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
    SELECT pr.point_id AS id, min(pr.region_id) AS leaf
      FROM (SELECT array_agg(own.id) AS ids, array_agg(own.location) AS points FROM own) asked
     CROSS JOIN LATERAL point_regions(asked.ids, asked.points, world_view) pr
      JOIN regions l ON l.id = pr.region_id AND l.is_leaf
     GROUP BY pr.point_id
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

DO $$
DECLARE
  written integer;
BEGIN
  PERFORM lock_place_regions(NULL);
  written := refresh_place_border_leaves(NULL, border_ask_world_view());
  RAISE NOTICE 'border leaves written or removed: %', written;
END $$;

COMMIT;
