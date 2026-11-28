-- model.sql § 13, the canon's keys across releases: which bricks a region's ground goes on to, the correspondence the
--   canon states, and a key followed from release to release.

-- The regions of a release under a region, itself included: a Stage 1 region and its Stage 2 children, or a leaf.
CREATE OR REPLACE FUNCTION canon_under(rel smallint, region int) RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  SELECT region WHERE EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = rel AND c.region_id = region)
  UNION
  SELECT c.region_id FROM canon_region_releases c WHERE c.release_id = rel AND c.parent_region_id = region
$$;

-- The canon region of a key and its leaves in the release rel, as canon_under() gives them.
CREATE OR REPLACE FUNCTION canon_under_key(rel smallint, key text) RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  SELECT u.region_id FROM canon_regions cc CROSS JOIN LATERAL canon_under(rel, cc.id) u WHERE cc.external_id = key
$$;

-- Where a canon region of one release is in another (contract C7): the release's correspondence walked release by
-- release in situation order, either way. A region a step states nothing of and the next release still holds is the
-- same region there. carried: every step is the same ground under another drawing (same, redrawn, equal), a merge
-- the release says the region continues in, or a split into the region's own children that leaves all its ground under
-- it (Senegal gaining Dakar), and one region results; else the regions it went to, offered, and replaced says the
-- entity ended (Artsakh in 2024: ADR-0219 d6). No region: it went nowhere the releases say.
-- The regions of release b whose bricks are a region's bricks in release a, or were cut from them, or hold them: how
-- a region a release does not state a correspondence for is followed by its ground (the mirror's Zealand is the first
-- release's Denmark). The bricks are stable across releases (ADR-0219 d4), so a brick is followed by its lineage; only
-- a brick of a provider edition b is not cut from (Berlin as geoBoundaries drew it, in a release cut from GADM's
-- Germany alone) is followed by its ground, to each region of b holding at least brick_allowance() of it, so the
-- sliver where two providers' lines differ makes no neighbour a successor.
CREATE OR REPLACE FUNCTION brick_successors(region int, a smallint, b smallint)
RETURNS TABLE (region_id int)
LANGUAGE sql STABLE AS $$
  -- the regions of b that hold the region's ground of a: its bricks, the bricks cut from them, the bricks they were cut
  -- from, and the bricks b cut from those differently (a redrawn lease plot) where they share area with it
  WITH RECURSIVE src AS (
    SELECT c.brick_id FROM canon_under(a, region) u JOIN canon_region_bricks c ON c.release_id = a AND c.region_id = u.region_id),
  dn(id) AS (SELECT brick_id FROM src UNION SELECT k.id FROM dn JOIN bricks k ON k.parent_brick_id = dn.id),
  up(id) AS (SELECT brick_id FROM src UNION SELECT k.parent_brick_id FROM up JOIN bricks k ON k.id = up.id WHERE k.parent_brick_id IS NOT NULL),
  kin(id) AS (SELECT k.id FROM bricks k WHERE k.parent_brick_id IN (SELECT id FROM up) UNION SELECT k.id FROM kin JOIN bricks k ON k.parent_brick_id = kin.id),
  hit AS (
    SELECT crb.region_id, crb.brick_id FROM canon_region_bricks crb
     WHERE crb.release_id = b
       AND (crb.brick_id IN (SELECT id FROM dn) OR crb.brick_id IN (SELECT id FROM up)
            OR (crb.brick_id IN (SELECT id FROM kin)
                AND EXISTS (SELECT 1 FROM src s JOIN bricks sb ON sb.id = s.brick_id JOIN bricks kb ON kb.id = crb.brick_id
                             WHERE sb.geom && kb.geom AND ST_Area(ST_Intersection(sb.geom, kb.geom)) > 1e-9)))),
  orphan AS (
    SELECT sb.id, sb.geom FROM src s JOIN bricks sb ON sb.id = s.brick_id JOIN administrative_divisions d ON d.id = sb.division_id
     WHERE NOT EXISTS (SELECT 1 FROM canon_release_editions e WHERE e.release_id = b AND e.provider_id = d.provider_id))
  SELECT hit.region_id FROM hit
  UNION
  SELECT crb.region_id FROM orphan o JOIN bricks ob ON ob.geom && o.geom JOIN canon_region_bricks crb ON crb.release_id = b AND crb.brick_id = ob.id
   GROUP BY crb.region_id, o.id, o.geom
  HAVING sum(ST_Area(ST_Intersection(ob.geom, o.geom))) >= brick_allowance() * ST_Area(o.geom)
$$;

-- Whether region f of release a and region t of release b stand on the same bricks, each read with the regions under
-- it: what makes a correspondence same or equal rather than redrawn, read by derived_correspondence() and by
-- release_problems(), which holds a release's stated correspondence to it.
CREATE OR REPLACE FUNCTION same_bricks(a smallint, f int, b smallint, t int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (
    (SELECT c.brick_id FROM canon_region_bricks c JOIN canon_under(a, f) u ON u.region_id = c.region_id WHERE c.release_id = a
     EXCEPT SELECT c.brick_id FROM canon_region_bricks c JOIN canon_under(b, t) u ON u.region_id = c.region_id WHERE c.release_id = b)
    UNION ALL
    (SELECT c.brick_id FROM canon_region_bricks c JOIN canon_under(b, t) u ON u.region_id = c.region_id WHERE c.release_id = b
     EXCEPT SELECT c.brick_id FROM canon_region_bricks c JOIN canon_under(a, f) u ON u.region_id = c.region_id WHERE c.release_id = a))
$$;

-- What the bricks say happened to each region of release a in release b: the same region (same id, same ground),
-- redrawn (one successor, other ground), split (several successors), merged (one successor several regions went
-- into). A release states its correspondence (canon_correspondence), and release_problems() holds each stated pair to
-- the same two readings: same_bricks() for same and equal, brick_successors() for the rest.
CREATE OR REPLACE FUNCTION derived_correspondence(a smallint, b smallint)
RETURNS TABLE (from_region_id int, to_region_id int, from_ext text, to_ext text, relation text)
LANGUAGE sql STABLE AS $$
  -- what the bricks say became of each leaf of a in b. One id in both releases is the same region, kept or redrawn
  -- (Baikonur's lease plot); a leaf whose ground went to several regions of b, or to the Stage 2 leaves under it, split
  -- (Spain); several leaves gone into one merged (Artsakh into Azerbaijan); a piece that moved between two regions both
  -- releases keep is an overlap, never a split of the region it left (Kazakhstan, the strip the redrawn lease took)
  WITH pairs AS (
    SELECT l.region_id AS f, s.region_id AS t FROM release_leaves(a) l CROSS JOIN LATERAL brick_successors(l.region_id, a, b) s),
  fan AS (SELECT f, count(*) AS n FROM pairs GROUP BY f),
  fin AS (SELECT t, count(*) AS n FROM pairs GROUP BY t)
  SELECT p.f, p.t, fr.external_id::text, tr.external_id::text,
         CASE WHEN p.f = p.t OR (fa.n = 1 AND fi.n = 1 AND NOT kf.kept) THEN
                CASE WHEN same_bricks(a, p.f, b, p.t) THEN CASE WHEN p.f = p.t THEN 'same' ELSE 'equal' END
                     ELSE 'redrawn' END
              WHEN kf.kept AND EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = b AND c.region_id = p.t AND c.parent_region_id = p.f) THEN 'split'
              WHEN kf.kept THEN 'overlap'
              WHEN fa.n > 1 THEN 'split'
              ELSE 'merged' END
    FROM pairs p JOIN fan fa ON fa.f = p.f JOIN fin fi ON fi.t = p.t
    JOIN canon_regions fr ON fr.id = p.f JOIN canon_regions tr ON tr.id = p.t
   CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = b AND c.region_id = p.f) AS kept) kf
$$;

-- A view member's bricks in release r: a member names a canon region by its stable external id; where r holds
-- it, its bricks in r; where r does not (the mirror's ids after the first release, a closed Artsakh), the bricks it had
-- in the last release that held it, as r holds them (each, or the bricks cut from it). A brick of which r holds nothing
-- it was cut into (one of a provider edition r is no longer cut from: Berlin as geoBoundaries drew it, in a release
-- cut from GADM's Germany alone) is followed by its ground: the bricks of r inside it but for brick_allowance() of
-- each. A grouping naming a closed region keeps its ground.
CREATE OR REPLACE FUNCTION member_bricks(region int, r smallint)
RETURNS TABLE (brick_id bigint)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE h AS (
    SELECT coalesce((SELECT r WHERE EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = r AND c.region_id = region)),
                    (SELECT c.release_id FROM canon_region_releases c JOIN canon_releases cl ON cl.id = c.release_id
                      WHERE c.region_id = region AND cl.kind <> 'backfill' ORDER BY cl.situation_on DESC, cl.id DESC LIMIT 1)) AS rel),
  src AS (
    SELECT c.brick_id FROM h CROSS JOIN LATERAL canon_under(h.rel, region) u
      JOIN canon_region_bricks c ON c.release_id = h.rel AND c.region_id = u.region_id),
  dn(id, src_id) AS (SELECT brick_id, brick_id FROM src UNION SELECT k.id, dn.src_id FROM dn JOIN bricks k ON k.parent_brick_id = dn.id),
  -- each walked brick looked up in r (a region's few thousand bricks, never a scan of r's every brick)
  found AS MATERIALIZED (
    SELECT d.src_id, x.brick_id FROM dn d
     CROSS JOIN LATERAL (SELECT crb.brick_id FROM canon_region_bricks crb WHERE crb.release_id = r AND crb.brick_id = d.id OFFSET 0) x),
  orphan AS (SELECT s.brick_id FROM src s WHERE NOT EXISTS (SELECT 1 FROM found f WHERE f.src_id = s.brick_id))
  SELECT DISTINCT found.brick_id FROM found
  UNION
  SELECT ob.id FROM orphan o JOIN bricks sb ON sb.id = o.brick_id
    JOIN bricks ob ON ob.geom && sb.geom JOIN canon_region_bricks crb ON crb.release_id = r AND crb.brick_id = ob.id
   WHERE ST_Area(ST_Difference(ob.geom, sb.geom)) <= brick_allowance() * ST_Area(ob.geom)
$$;

-- A region carried from one release to another, step by step through the releases between them (canon_walk(),
-- canon_step()). It is called once a dated trip's leaf and release, hundreds of times in one traveller's derivation once
-- two releases are live, and its statements differ only in their parameters: each is planned once a session and kept
-- (force_generic_plan), never planned again on every call.
CREATE OR REPLACE FUNCTION canon_carry(region int, from_rel smallint, to_rel smallint)
RETURNS TABLE (region_id int, carried boolean, replaced boolean)
LANGUAGE plpgsql STABLE SET plan_cache_mode = force_generic_plan AS $$
DECLARE
  cur int[] := ARRAY[region];
  ok boolean;
  gone boolean;
  nxt int[];
  a smallint := from_rel;
  b smallint;
BEGIN
  IF from_rel = to_rel THEN
    RETURN QUERY SELECT region, true, false;
    RETURN;
  END IF;
  FOR b IN SELECT w.release_id FROM canon_walk(from_rel, to_rel) w LOOP
    SELECT s.nxt, s.ok, s.gone INTO nxt, ok, gone FROM canon_step(cur, a, b) s;
    IF nxt IS NULL THEN
      RETURN;
    END IF;
    -- a region the next release keeps and splits into its own children, all its ground still under it, keeps the
    -- placement, "somewhere in it", counted in neither half (Senegal gains Dakar and the rest,
    -- and thieboudienne stays in Senegal, asking nothing); one that loses ground to a region outside it asks
    IF NOT ok AND NOT gone AND cardinality(cur) = 1
       AND EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = b AND c.region_id = cur[1])
       AND NOT EXISTS (SELECT 1 FROM unnest(nxt) t WHERE t NOT IN (SELECT u.region_id FROM canon_under(b, cur[1]) u))
       AND NOT EXISTS (SELECT 1 FROM brick_successors(cur[1], a, b) s
                        WHERE s.region_id NOT IN (SELECT u.region_id FROM canon_under(b, cur[1]) u)) THEN
      nxt := ARRAY[cur[1]];
      ok := true;
    END IF;
    IF NOT ok OR gone OR cardinality(nxt) <> 1 THEN
      RETURN QUERY SELECT u, false, gone FROM unnest(nxt) u;
      RETURN;
    END IF;
    cur := nxt;
    a := b;
  END LOOP;
  RETURN QUERY SELECT u, true, false FROM unnest(cur) u;
END $$;

-- canon_carry()'s walk: the releases between two, and the one read, in the order a walk steps through them; a staged
-- one only on the way to a staged one (a preview of what publishing both would read), so a walk to a live release,
-- what readers read today, never steps through one.
CREATE OR REPLACE FUNCTION canon_walk(from_rel smallint, to_rel smallint) RETURNS TABLE (release_id smallint)
LANGUAGE sql STABLE AS $$
  WITH e AS (SELECT f.situation_on AS from_on, t.situation_on AS to_on, t.state AS to_state, t.situation_on > f.situation_on AS fwd
               FROM canon_releases f, canon_releases t WHERE f.id = from_rel AND t.id = to_rel)
  SELECT r.id FROM canon_releases r, e
   WHERE r.id <> from_rel
     AND (r.id = to_rel OR (r.kind <> 'backfill' AND (r.state = 'live' OR (r.state = 'staged' AND e.to_state = 'staged'))))
     AND r.situation_on BETWEEN least(e.from_on, e.to_on) AND greatest(e.from_on, e.to_on) AND r.situation_on <> e.from_on
   ORDER BY CASE WHEN e.fwd THEN r.situation_on END, CASE WHEN NOT e.fwd THEN r.situation_on END DESC, r.id
$$;

-- canon_carry()'s step from release a to release b of the regions cur: where each goes (nxt), whether all go on as
-- they were (ok: the same, redrawn or equal, or merged and continuing) and whether one is replaced (gone). A region
-- stated nowhere goes on as itself where b holds it, else by its ground: one successor a redrawing, several a split.
CREATE OR REPLACE FUNCTION canon_step(cur int[], a smallint, b smallint) RETURNS TABLE (nxt int[], ok boolean, gone boolean)
LANGUAGE sql STABLE AS $$
  WITH fwd AS (SELECT (SELECT situation_on FROM canon_releases WHERE id = b) > (SELECT situation_on FROM canon_releases WHERE id = a) AS f),
  said AS (
    SELECT cc.from_region_id AS from_id, cc.to_region_id AS to_id, cc.relation, cc.entity FROM canon_correspondence cc, fwd
     WHERE fwd.f AND cc.from_release_id = a AND cc.to_release_id = b AND cc.from_region_id = ANY (cur)
    UNION ALL
    SELECT cc.to_region_id, cc.from_region_id, cc.relation, cc.entity FROM canon_correspondence cc, fwd
     WHERE NOT fwd.f AND cc.from_release_id = b AND cc.to_release_id = a AND cc.to_region_id = ANY (cur)),
  unsaid AS (SELECT u, EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = b AND c.region_id = u) AS kept
               FROM unnest(cur) u WHERE u NOT IN (SELECT said.from_id FROM said)),
  x AS (
    SELECT said.to_id, said.relation, said.entity FROM said
    UNION ALL
    SELECT unsaid.u, 'same', 'continues' FROM unsaid WHERE unsaid.kept
    UNION ALL
    SELECT s.region_id, CASE WHEN count(*) OVER () = 1 THEN 'redrawn' ELSE 'split' END, 'continues'
      FROM unsaid CROSS JOIN LATERAL brick_successors(unsaid.u, a, b) s WHERE NOT unsaid.kept)
  SELECT array_agg(DISTINCT x.to_id), bool_and(x.relation IN ('same', 'redrawn', 'equal') OR (x.relation = 'merged' AND x.entity = 'continues')),
         coalesce(bool_or(x.entity = 'replaced'), false)
    FROM x
$$;

-- A canon key's region as a release reads it (ADR-0219 d6): where the release holds the region,
-- the region itself, whatever ground it gained or lost (Senegal named in 2022 is Senegal in 2026 after part of it went
-- to the Gambia: a tick counts it, a yassa placed in it lists there, Lac Rose hidden in it stays hidden); where it does
-- not, the region carried from the nearest release that holds it, the earlier of two as near, a staged one only for a
-- staged release read (a live one reads nothing a staged one states), through the correspondence (canon_carry():
-- carried, somewhere in its successors, or replaced). Read by every reader of a key:
-- the visit readers, placement (place_places) and the hidden places (canon_hidden).
CREATE OR REPLACE FUNCTION key_canon(region int, rel smallint)
RETURNS TABLE (region_id int, carried boolean, replaced boolean)
LANGUAGE sql STABLE AS $$
  SELECT region, true, false
   WHERE EXISTS (SELECT 1 FROM canon_region_releases c WHERE c.release_id = rel AND c.region_id = region)
  UNION ALL
  SELECT k.region_id, k.carried, k.replaced
    FROM (SELECT c.release_id FROM canon_region_releases c JOIN canon_releases h ON h.id = c.release_id
           WHERE c.region_id = region
             AND (h.state <> 'staged' OR (SELECT t.state FROM canon_releases t WHERE t.id = rel) = 'staged')
             AND NOT EXISTS (SELECT 1 FROM canon_region_releases x WHERE x.release_id = rel AND x.region_id = region)
           ORDER BY h.state = 'withdrawn', h.kind = 'backfill',
                    abs(h.situation_on - (SELECT t.situation_on FROM canon_releases t WHERE t.id = rel)), h.situation_on, h.id DESC
           LIMIT 1) n
   CROSS JOIN LATERAL canon_carry(region, n.release_id, rel) k
$$;
