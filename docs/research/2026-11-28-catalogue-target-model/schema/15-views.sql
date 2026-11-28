-- model.sql § 15, a view's lists: a claim that is no region, the canon's by-region lists and counts, and a view's
--   pairs of regions and places.

-- A claim that is no region (D070, D041): land a country claims that the canon gives no region of its own, a
-- special place such as Olivenza (held by Spain since 1801, claimed by Portugal under the Congress of Vienna, 1815). It counts where its ground lies, in
-- the holder's region, under every point of view, and its card and the list of the region it is in carry one line, the
-- same under every view: "Held by Spain · claimed by Portugal". The holders are the countries its ground reads under
-- the neutral point of view today (place_countries()); the claimants the countries a shown claimed_by names that are
-- not among them. A canon region's line reads the same way: its holders under the neutral view, its claimants the
-- countries a party's point of view gives it instead (Kosovo, held by Kosovo, claimed by Serbia). One of p_place and
-- p_region.
CREATE OR REPLACE FUNCTION claim_line(p_place int, p_region int DEFAULT NULL, rel smallint DEFAULT NULL)
RETURNS TABLE (role text, country_id smallint)
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT coalesce(rel, current_release()) AS rel),
  h AS (
    SELECT pc.country_id FROM place_countries(ARRAY[p_place], neutral_pov()) pc WHERE p_place IS NOT NULL AND pc.country_id IS NOT NULL
    UNION
    SELECT rc.country_id FROM r CROSS JOIN LATERAL region_countries(r.rel, p_region, neutral_pov()) rc
     WHERE p_region IS NOT NULL AND rc.country_id IS NOT NULL),
  c AS (
    SELECT co.id FROM shown_claims s JOIN countries co ON co.key = s.value_code
     WHERE p_place IS NOT NULL AND s.place_id = p_place AND s.work_id IS NULL AND s.field = 'claimed_by' AND s.shown_days @> (SELECT today_day())
    UNION
    SELECT a.country_id FROM r JOIN attributions a ON a.release_id = r.rel
      JOIN points_of_view pv ON pv.id = a.pov_id AND pv.kind = 'party' AND pv.valid @> (SELECT today_day())
     WHERE p_region IS NOT NULL AND a.region_id = p_region AND a.country_id IS NOT NULL)
  SELECT 'holder', h.country_id FROM h
  UNION ALL
  SELECT 'claimant', c.id FROM c WHERE c.id NOT IN (SELECT h.country_id FROM h)
$$;

-- What a claimant's point of view draws hatched: the outlines of the places its country claims that are no
-- region, where the place has one (Olivenza, under Portugal's view). A claim with no outline is listed with its line
-- and may be shown at its point, never hatched; under every other view the land is simply the holder's. An outline is
-- asked of the canon only where a border really changes with the point of view.
CREATE OR REPLACE FUNCTION claim_hatches(p_pov smallint, box geometry DEFAULT NULL)
RETURNS TABLE (place_id int, outline geometry)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT p.id, p.outline
    FROM points_of_view pv JOIN countries co ON co.id = pv.party_country_id
    JOIN shown_claims s ON s.work_id IS NULL AND s.field = 'claimed_by' AND s.value_code = co.key AND s.shown_days @> (SELECT today_day())
    JOIN places p ON p.id = s.place_id AND p.outline IS NOT NULL AND p.merged_into_id IS NULL
   WHERE pv.id = p_pov AND (box IS NULL OR p.outline && box)
$$;

-- The canon's own by-region lists, the default view: the live release browsed as itself, no row of world_views.
-- Each canon region given, its places over the days read, one row a kind each is offered in: those placed in it or in
-- a region under it (place_canon: their ground, nearest, a statement, a whole's parts) and offered in a kind
-- (offered_kinds), less those shown hidden in it, under it or in the region above it on the last day read
-- (canon_hidden, read once for every region given). The one composition of the placement and the predicate the canon's
-- list and its counts read as rows. Each region given is expanded to the regions under it once, materialized (ru): the
-- release and the days reach the plan only through r, so its estimate of the placed rows can be a hundredfold short, and
-- a plan that joined those first would read canon_under() once for every (placed place, region given) pair.
-- Tuscany under the canon lists Florence's Duomo; Italy lists it too.
CREATE OR REPLACE FUNCTION canon_listing_kinds(regions int[], rel smallint DEFAULT NULL, on_days int4range DEFAULT NULL)
RETURNS TABLE (region_id int, place_id int, how text, kind_id int)
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT coalesce(rel, current_release()) AS rel, read_days(on_days) AS dy),
  hid AS MATERIALIZED (SELECT h.place_id, h.region_id FROM r CROSS JOIN LATERAL canon_hidden(r.rel) h),
  ru AS MATERIALIZED (SELECT g.id, u.region_id FROM r CROSS JOIN unnest(regions) g(id) CROSS JOIN LATERAL canon_under(r.rel, g.id) u)
  SELECT DISTINCT ru.id, pc.place_id, pc.cause::text, o.kind_id
    FROM r CROSS JOIN ru
    JOIN place_canon pc ON pc.release_id = r.rel AND pc.region_id = ru.region_id AND pc.listing = 'offered' AND pc.days && r.dy
   CROSS JOIN LATERAL offered_kinds(pc.place_id, r.dy) o
   WHERE NOT EXISTS (SELECT 1 FROM hid WHERE hid.place_id = pc.place_id AND hid.region_id = ru.id)
$$;

-- The canon's tree counts: each Stage 1 region of a release (or each region under a parent), the places
-- canon_listing_kinds() lists in it of each kind, counted off the same rows, a place once a kind:
-- Cologne Cathedral, a World Heritage Site and a place of worship, counts in Germany's World Heritage Sites and in its
-- places of worship. By kind only, as the tree's pills read them: a region's overall count (ADR-0046 d8, each place
-- once) is a reader of its own over the same rows, count(DISTINCT place_id), built with the screen that shows one.
CREATE OR REPLACE FUNCTION canon_region_counts(parent int DEFAULT NULL, rel smallint DEFAULT NULL, on_days int4range DEFAULT NULL)
RETURNS TABLE (region_id int, kind_id int, places int)
LANGUAGE sql STABLE AS $$
  WITH regs AS (SELECT crr.region_id FROM canon_region_releases crr
                 WHERE crr.release_id = coalesce(rel, current_release()) AND crr.parent_region_id IS NOT DISTINCT FROM parent)
  SELECT l.region_id, l.kind_id, count(DISTINCT l.place_id)::int
    FROM canon_listing_kinds(ARRAY(SELECT regs.region_id FROM regs), rel, on_days) l
   GROUP BY l.region_id, l.kind_id
$$;

-- The shown statements placing a place on a view's region (placed_in, held_in with a view's key), for the places
-- given, or for every place one names. Read from the view keys: the places a statement could place on a view's region
-- are found through the keys and their versions first, so nothing is read when no region of a view is named
-- (the placement of 12,000 places with no view took 38.7 s rescanning their id array), and the ids given are read as a
-- table, joined once; the shown values are then read per place (shown_claims is partitioned by subject).
CREATE OR REPLACE FUNCTION view_statements(ids int[] DEFAULT NULL)
RETURNS TABLE (place_id int, region_id int, cause text, days int4multirange)
LANGUAGE sql STABLE AS $$
  WITH said AS MATERIALIZED (
    SELECT DISTINCT c.place_id FROM region_keys rk
      JOIN claim_versions v ON v.value_region_key = rk.id AND v.field IN ('placed_in', 'held_in')
      JOIN claims c ON c.id = v.claim_id
     WHERE rk.region_id IS NOT NULL AND c.place_id IS NOT NULL),
  p AS MATERIALIZED (
    SELECT s.place_id FROM said s WHERE ids IS NULL
    UNION
    SELECT s.place_id FROM said s JOIN unnest(ids) i(id) ON i.id = s.place_id)
  SELECT sc.place_id, rk.region_id,
         CASE WHEN sc.field = 'held_in' THEN 'held' WHEN sc.curator THEN 'curator' ELSE 'source' END,
         sc.shown_days
    FROM p JOIN shown_claims sc ON sc.place_id = p.place_id AND sc.field IN ('placed_in', 'held_in')
    JOIN region_keys rk ON rk.id = sc.value_region_key AND rk.region_id IS NOT NULL
$$;

-- derive_view_pairs()'s pairs by ground, of the places ids: their own and their parts' ground on the bricks of a leaf a
-- view's region holds in part, a whole listed where its parts' ground is.
CREATE OR REPLACE FUNCTION view_ground_pairs(ids int[])
RETURNS TABLE (region_id int, place_id int, cause text, days int4multirange, listing text)
LANGUAGE sql STABLE AS $$
  WITH
  -- ground on the bricks of a leaf held in part, the places' own and their parts': a point where it lies; a line or an
  -- outline where the region's bricks hold ground_share_min() of it or one holds a stop (ADR-0207 d1, ADR-0225 d38),
  -- never by a corner a road clips; a piece is counted once beside the brick it was cut from
  -- the parts of the wholes among them, read once: a probe of whole_leaves per ground row would test every id
  parts AS MATERIALIZED (
    SELECT wl.whole_id, wl.leaf_id, wl.leaf_days FROM whole_leaves wl WHERE wl.whole_id = ANY (ids)),
  ground AS MATERIALIZED (
    SELECT rb.region_id, pb.place_id, pb.cause, range_agg(pb.days) AS days
      FROM place_bricks pb JOIN region_bricks rb ON rb.brick_id = pb.brick_id
     WHERE pb.place_id = ANY (ids || ARRAY(SELECT pt.leaf_id FROM parts pt))
       AND NOT EXISTS (SELECT 1 FROM bricks b JOIN region_bricks up ON up.region_id = rb.region_id AND up.brick_id = b.parent_brick_id
                        WHERE b.id = rb.brick_id)
     GROUP BY 1, 2, 3
    HAVING bool_or(pb.cause = 'point' OR pb.stop) OR coalesce(sum(pb.share), 1) >= ground_share_min())
  -- place_bricks holds read ground only, so what it places is offered; a whole lists where its parts' ground does
  SELECT g.region_id, g.place_id, g.cause::text AS cause, g.days, 'offered'::text AS listing FROM ground g WHERE g.place_id = ANY (ids)
  UNION ALL
  SELECT g.region_id, wl.whole_id, 'part', g.days * wl.leaf_days, 'offered'
    FROM parts wl JOIN ground g ON g.place_id = wl.leaf_id
$$;

-- derive_view_pairs()'s pairs by the canon, of the places ids, as the release lists them.
CREATE OR REPLACE FUNCTION view_canon_pairs(ids int[])
RETURNS TABLE (region_id int, place_id int, cause text, days int4multirange, listing text)
LANGUAGE sql STABLE AS $$
  -- placements on a leaf a region holds whole, in its view's release, and on a Stage 1 region every leaf of which it
  -- holds, as the release lists them (listing: offered, or an arrival's unread ground, fallback or scope, ADR-0197 d2)
  SELECT rc.region_id, pc.place_id, pc.cause, pc.days, pc.listing
    FROM place_canon pc JOIN region_canon rc ON rc.canon_region_id = pc.region_id AND rc.whole
    JOIN regions vg ON vg.id = rc.region_id JOIN world_views w ON w.id = vg.world_view_id AND w.derived_release_id = pc.release_id
   WHERE pc.place_id = ANY (ids)
  UNION ALL
  SELECT x.region_id, pc.place_id, pc.cause, pc.days, pc.listing
    FROM place_canon pc
   CROSS JOIN LATERAL (
     SELECT rc.region_id FROM canon_region_releases ch
       JOIN region_canon rc ON rc.canon_region_id = ch.region_id AND rc.whole
       JOIN regions vg ON vg.id = rc.region_id JOIN world_views w ON w.id = vg.world_view_id AND w.derived_release_id = ch.release_id
      WHERE ch.release_id = pc.release_id AND ch.parent_region_id = pc.region_id
      GROUP BY rc.region_id
     HAVING count(*) = (SELECT count(*) FROM canon_region_releases s WHERE s.release_id = pc.release_id AND s.parent_region_id = pc.region_id)) x
   WHERE pc.place_id = ANY (ids)
$$;

-- derive_view_pairs()'s pairs by statement, of the places ids: a statement lists a record its ground does not place
-- (#2580: place_places() step 3), so a place the release places by its own ground is placed by none.
CREATE OR REPLACE FUNCTION view_said_pairs(ids int[])
RETURNS TABLE (region_id int, place_id int, cause text, days int4multirange, listing text)
LANGUAGE sql STABLE AS $$
  WITH
  said AS MATERIALIZED (
    SELECT s.* FROM view_statements(ids) s
     WHERE NOT EXISTS (SELECT 1 FROM place_canon pc WHERE pc.place_id = s.place_id AND pc.release_id = current_release()
                          AND pc.by_ground AND pc.cause <> 'part'))
  -- statements on a view's region, offered: there and in every region above it; unless it is drawn, in the regions of
  -- any view that hold its ground
  SELECT u.id, s.place_id, s.cause, s.days, 'offered' FROM said s CROSS JOIN LATERAL region_up(s.region_id) u(id)
  UNION ALL
  SELECT c.id, s.place_id, s.cause, s.days, 'offered' FROM said s CROSS JOIN LATERAL regions_covering(s.region_id) c(id)
   WHERE NOT region_drawn(s.region_id)
$$;

-- The stored pair's one writer: the pairs of the places given, against every view region, from what the
-- derivations hold. A place lists in a view's region when
--   its ground lies there: a brick of it the region holds (of a leaf held in part), or a leaf it lies in the region
--     holds whole (point, line, outline, as place_bricks and place_canon say; a pin in the nearest leaf, nearest);
--   it is a whole whose parts lie there (part): the Medici Villas list in a province view of Tuscany whose Firenze cuts
--     the leaf their villas lie in, through the villas' bricks, and in every region holding their leaves whole;
--   a statement places it there, where its own ground places it nowhere (#2580): on a canon leaf or
--     Stage 1 region the region holds whole (curator, source, held: smørrebrød, placed in Denmark, lists in a
--     Scandinavia made of Denmark and Sweden), on the region or one under it,
--     or on a region of any view whose ground the region holds (regions_covering, a dish placed in the Balkans of
--     a view of historical regions lists in a Europe holding them), but for a region drawn by hand, whose placements
--     list in its own view only (ADR-0225 d34).
-- A pair is offered where an offered row reaches the region; a pair only an arrival's unread ground makes takes that
-- row's listing (fallback, scope: ADR-0197 d2), so curators see it and readers do not. A statement's pair is offered.
-- A place shown hidden in a region (a shown hidden_in on its key, read here as canon_hidden() reads one on a canon
-- region) is in no pair of that region, of a region under it or of one
-- above it (the rule of today's notRejectedInSql: Roskilde hidden in Scandinavia is out of Denmark's list, and a
-- place hidden in Tuscany out of Italy's), and keeps its ground: a tick on it counts where it lies. A place shown
-- hidden in a canon region (canon_hidden(), in the release the view is derived against) is in no pair of a view's
-- region that holds that canon region, unless the place is placed in another canon region the view's region holds
-- where it is not hidden: Victoria Falls hidden in Zimbabwe is out of a view's Zimbabwe, and stays in a view's
-- Southern Africa that holds Zambia too, where it is shown. Called by
-- derive_view() for the places on what moved and by place_places() for the places it placed; nothing else writes
-- place_view_regions.
CREATE OR REPLACE FUNCTION derive_view_pairs(ids int[]) RETURNS integer
LANGUAGE plpgsql SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  n int;
BEGIN
  IF coalesce(cardinality(ids), 0) = 0 THEN
    RETURN 0;
  END IF;
  DELETE FROM place_view_regions WHERE place_id = ANY (ids);
  -- one statement and no work table: a pair reads the inputs and the derivations, never a table found by name
  INSERT INTO place_view_regions (region_id, place_id, cause, days, listing)
  WITH
  -- the regions each place is shown hidden in
  hidden AS (
    SELECT sc.place_id, rk.region_id FROM shown_claims sc JOIN region_keys rk ON rk.id = sc.value_region_key AND rk.region_id IS NOT NULL
     WHERE sc.place_id = ANY (ids) AND sc.field = 'hidden_in'),
  -- the canon regions each place is shown hidden in, in each release a view is derived against, read only for a call
  -- with a place a hidden_in on a canon region's key is shown of
  canon_said AS MATERIALIZED (
    SELECT DISTINCT sc.place_id FROM shown_claims sc JOIN region_keys rk ON rk.id = sc.value_region_key AND rk.canon_region_id IS NOT NULL
     WHERE sc.place_id = ANY (ids) AND sc.field = 'hidden_in'),
  canon_hid AS MATERIALIZED (
    SELECT r.rel, h.place_id, h.region_id
      FROM (SELECT DISTINCT w.derived_release_id AS rel FROM world_views w WHERE w.derived_release_id IS NOT NULL) r
     CROSS JOIN LATERAL canon_hidden(r.rel) h
     WHERE EXISTS (SELECT 1 FROM canon_said) AND h.place_id IN (SELECT cs.place_id FROM canon_said cs)),
  pair AS (
    SELECT * FROM view_ground_pairs(ids)
    UNION ALL
    SELECT * FROM view_canon_pairs(ids)
    UNION ALL
    SELECT * FROM view_said_pairs(ids))
  -- one pair per region, place and cause: offered where an offered row reaches the region, else the unread ground's;
  -- none in a region the place is shown hidden in, in one under it or in one above it
  SELECT x.region_id, x.place_id, x.cause, range_agg(x.days),
         (array_agg(x.listing ORDER BY x.listing <> 'offered', x.listing))[1]
    FROM pair x JOIN places p ON p.id = x.place_id AND p.merged_into_id IS NULL
   WHERE NOT EXISTS (SELECT 1 FROM hidden h WHERE h.place_id = x.place_id
                        AND (x.region_id IN (SELECT region_subtree(h.region_id)) OR x.region_id IN (SELECT region_up(h.region_id))))
     -- none in a region holding a canon region the place is hidden in, unless it is placed in one there it is not
     AND NOT EXISTS (SELECT 1 FROM regions vg JOIN world_views w ON w.id = vg.world_view_id
                       JOIN region_canon rc ON rc.region_id = vg.id
                       JOIN canon_hid hc ON hc.rel = w.derived_release_id AND hc.place_id = x.place_id AND hc.region_id = rc.canon_region_id
                      WHERE vg.id = x.region_id
                        AND NOT EXISTS (SELECT 1 FROM place_canon pc JOIN region_canon rs ON rs.region_id = vg.id AND rs.canon_region_id = pc.region_id
                                         WHERE pc.place_id = x.place_id AND pc.release_id = w.derived_release_id
                                           AND NOT EXISTS (SELECT 1 FROM canon_hid h2 WHERE h2.rel = pc.release_id AND h2.place_id = pc.place_id
                                                              AND h2.region_id = pc.region_id)))
   GROUP BY 1, 2, 3;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- A view region's places over the days read (read_days: a trip's, or today), one row a kind each is offered in: the
-- stored pair (place_view_regions), one indexed read, its offered pairs only (an arrival's unread ground is a
-- curator's to read), of the places offered in a kind (offered_kinds). The one composition of the pair and the
-- predicate the list and its counts read as rows, so a list holds exactly what its counts count. how says why:
-- its ground (point, line, outline), nearest, a whole's parts, or a statement's cause.
CREATE OR REPLACE FUNCTION region_place_kinds(view_region int, on_days int4range DEFAULT NULL)
RETURNS TABLE (place_id int, how text, kind_id int)
LANGUAGE sql STABLE AS $$
  SELECT pv.place_id, pv.cause::text, o.kind_id FROM place_view_regions pv
   CROSS JOIN LATERAL offered_kinds(pv.place_id, read_days(on_days)) o
   WHERE pv.region_id = view_region AND pv.listing = 'offered' AND pv.days && read_days(on_days)
$$;

-- The places a region lists on the days read (today by default), the region named as a traveller's count names it:
-- the one composition of the list readers, each read as its own page reads it, so a list holds what its page holds.
-- A canon key: the canon's list of the regions it reads as in the live release (canon_listing_kinds() over
-- key_canon(): a place hidden there, crowded out of every kind or in none is on no list); a view's key: its region's
-- list (region_place_kinds()); a country under a point of view (p_country, p_pov, with no key): its list
-- (country_places()). A hidden place is on no list under any name (Victoria Falls hidden in Zimbabwe), while a tick on
-- it still counts where it lies, which grounds_within() reads. A region's slice of a map and its suggestions read it.
CREATE OR REPLACE FUNCTION key_places(p_key int, p_days int4range DEFAULT NULL, p_country text DEFAULT NULL, p_pov smallint DEFAULT NULL)
RETURNS TABLE (place_id int)
LANGUAGE sql STABLE AS $$
  SELECT c.place_id FROM region_keys rk
   CROSS JOIN LATERAL canon_listing_kinds(ARRAY(SELECT kc.region_id FROM key_canon(rk.canon_region_id, current_release()) kc), NULL, p_days) c
   WHERE rk.id = p_key AND rk.canon_region_id IS NOT NULL
  UNION
  SELECT v.place_id FROM region_keys rk CROSS JOIN LATERAL region_place_kinds(rk.region_id, p_days) v WHERE rk.id = p_key AND rk.region_id IS NOT NULL
  UNION
  SELECT c.place_id FROM country_places(p_country, NULL, p_pov, NULL, p_days) c WHERE p_country IS NOT NULL
$$;

-- The tree's counts: each open region of a view under a parent (its roots with none), the places
-- region_place_kinds() lists in it of each kind, counted off the same rows, a place once a kind:
-- Aachen Cathedral, a World Heritage Site and a place of worship, counts in each of the two. By kind only, as the
-- tree's pills read them: a region's overall count (ADR-0046 d8, each place once) is a reader of its own over
-- region_place_kinds(), count(DISTINCT place_id), built with the screen that shows one.
CREATE OR REPLACE FUNCTION view_counts(world_view int, parent int DEFAULT NULL, on_days int4range DEFAULT NULL)
RETURNS TABLE (region_id int, kind_id int, places int)
LANGUAGE sql STABLE AS $$
  SELECT g.id, k.kind_id, count(DISTINCT k.place_id)::int
    FROM regions g CROSS JOIN LATERAL region_place_kinds(g.id, on_days) k
   WHERE g.world_view_id = world_view AND g.parent_region_id IS NOT DISTINCT FROM parent AND NOT g.ended
   GROUP BY g.id, k.kind_id
$$;

-- The gaps of an imported view's coverage, as the Coverage dialog lists them (docs/tech/world-view-import.md): the
-- provider's units at the highest level of which the view holds no ground, each below a unit it holds some of (or a
-- top unit it holds none of), with whether an admin dismissed it (view_dismissed_gaps). Read on the ground the
-- view was derived to; a dismissal names the unit by its key, so a new edition keeps it.
CREATE OR REPLACE FUNCTION view_coverage_gaps(world_view int)
RETURNS TABLE (provider_id smallint, provider_key varchar, name varchar, dismissed boolean)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE roots AS (
    SELECT g.id FROM regions g WHERE g.world_view_id = world_view AND g.parent_region_id IS NULL AND NOT g.ended),
  held_div AS (
    SELECT b.division_id FROM roots JOIN region_bricks rb ON rb.region_id = roots.id JOIN bricks b ON b.id = rb.brick_id
     WHERE b.division_id IS NOT NULL
    UNION
    SELECT b.division_id FROM roots JOIN region_canon rc ON rc.region_id = roots.id AND rc.whole
      JOIN canon_region_bricks crb ON crb.release_id = (SELECT w.derived_release_id FROM world_views w WHERE w.id = world_view)
                                  AND crb.region_id = rc.canon_region_id
      JOIN bricks b ON b.id = crb.brick_id
     WHERE b.division_id IS NOT NULL),
  touched (id) AS (
    SELECT division_id FROM held_div
    UNION
    SELECT d.parent_id FROM touched t JOIN administrative_divisions d ON d.id = t.id WHERE d.parent_id IS NOT NULL)
  SELECT d.provider_id, d.provider_key, d.name,
         EXISTS (SELECT 1 FROM view_dismissed_gaps x WHERE x.world_view_id = world_view AND x.provider_id = d.provider_id AND x.provider_key = d.provider_key)
    FROM administrative_divisions d
   WHERE d.id NOT IN (SELECT id FROM touched)
     AND (d.parent_id IS NULL OR d.parent_id IN (SELECT id FROM touched))
     AND d.provider_id IN (SELECT a.provider_id FROM administrative_divisions a WHERE a.id IN (SELECT id FROM touched))
   ORDER BY d.provider_key
$$;
