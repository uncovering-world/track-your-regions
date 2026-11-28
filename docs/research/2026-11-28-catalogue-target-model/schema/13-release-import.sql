-- model.sql § 13, a release's import: the credit its licences owe, its editions, the land it adds, and the
--   provisional mirror of a provider.

-- What a map drawn from a source's ground owes it where the map is shown (D056, ADR-0059 d3), read from the
-- licence the source states, by one rule, so no credit is typed beside a licence that could disagree with it. Each part
-- of the licence (licence_holders(), each with its holder) that asks a credit gives one, in order and once each, joined
-- by '; ': data with OpenStreetMap in it (ODbL, or a holder that names OpenStreetMap: geoBoundaries' Japan, 'OpenStreetMap,
-- Wambacher') '© OpenStreetMap contributors'; a Creative Commons attribution licence its holder with it: 'geoBoundaries
-- (CC BY 4.0)', 'UN OCHA (CC BY-IGO)'; other terms that ask a credit their holder; public domain, US government work and
-- CC0 nothing. A part with no holder, of a source that names none or names a number of holders other than its parts,
-- is credited as 'an input under CC BY-IGO, holder not stated', never by the holder of another part. No licence, no
-- credit.
CREATE OR REPLACE FUNCTION licence_credit(licence text, whose text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT string_agg(c.credit, '; ' ORDER BY c.n)
    FROM (SELECT x.credit, min(x.n) AS n
            FROM (SELECT p.n, CASE
                           WHEN p.part ~* '^(public domain|us government work|cc0)' THEN NULL
                           WHEN p.part ~* 'odbl|open database licen[cs]e' OR p.holder ~* 'openstreetmap' THEN '© OpenStreetMap contributors'
                           WHEN p.holder IS NULL THEN 'an input under ' || t.terms || ', holder not stated'
                           WHEN p.part ~* 'cc by|creative commons attribution' THEN p.holder || ' (' || t.terms || ')'
                           ELSE p.holder END AS credit
                    FROM licence_holders(licence, whose) p
                   CROSS JOIN LATERAL (SELECT coalesce(substring(p.part FROM '(?i)cc by[-a-z0-9. ]*[a-z0-9]'), p.part) AS terms) t) x
           WHERE x.credit IS NOT NULL
           GROUP BY x.credit) c
$$;

-- A release's edition of a provider, as its manifest states it (D039, the manifest's substrate): the loaded edition
-- the stated pin names (the SHA-256 of the files read, or a commit), and where the manifest states no pin, the one
-- loaded edition the provider's label names; a label two loaded editions carry names neither, and a pin or label no
-- loaded edition carries names none: both are refused, never a guess, since the bricks a release is cut from are the
-- edition's own. Written into canon_release_editions with the universe the release leaves out of it; returns the
-- edition's id. Called by the release importer (importRelease.ts) while the release is staged.
CREATE OR REPLACE FUNCTION release_edition(rel smallint, p_name text, p_pin text, p_label text, p_left_out text[] DEFAULT '{}')
RETURNS smallint LANGUAGE plpgsql AS $$
DECLARE
  ids smallint[];
BEGIN
  ids := ARRAY(SELECT p.id FROM division_providers p
                WHERE p.name = p_name AND CASE WHEN p_pin IS NOT NULL THEN p.pin = lower(p_pin) ELSE p.label = p_label END
                ORDER BY p.id);
  IF cardinality(ids) <> 1 THEN
    RAISE EXCEPTION 'release % states % % (%): % loaded editions answer it, and a release is cut from one', rel, p_name,
      coalesce(p_label, ''), coalesce('pin ' || p_pin, 'no pin'), cardinality(ids) USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO canon_release_editions (release_id, provider_id, pin, left_out)
  SELECT rel, p.id, p.pin, coalesce(p_left_out, '{}') FROM division_providers p WHERE p.id = ids[1];
  RETURN ids[1];
END $$;

-- The land a release adds (D081), merged at load: the importer writes each piece (canon_added_pieces), then hands
-- their ground here, piece by piece, with the file's source and licence; the pieces of one region and one attaching
-- unit become one own geometry (an area whose outline is its land, attached to the unit), with the region's rule, so
-- the derivation adds what of it no unit draws as it adds an own area's land (derive_release(), step 2). A piece is
-- refused, and named, where it is not the land the canon cut it as within the release's compare_within_deg: one that
-- overlaps a unit of a stated edition, as cleaned, or an own area's land by more (the canon cuts both away), and one
-- decided by the longest border that does not meet its unit within it (a gap no piece fills). An undecided piece has
-- no ground, and a piece handed twice, or not of the release, is refused. Returns the own geometries written.
CREATE OR REPLACE FUNCTION added_land(rel smallint, p_ids text[], p_geoms geometry[], p_source text, p_licence text)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  tol double precision;
  bad text;
  n int;
BEGIN
  SELECT coalesce(r.compare_within_deg, 0) INTO tol FROM canon_releases r WHERE r.id = rel AND r.state = 'staged';
  IF tol IS NULL THEN
    RAISE EXCEPTION 'release % is not a staged release to add land to', rel USING ERRCODE = 'check_violation';
  END IF;
  WITH a AS (
    SELECT x.id AS piece_id, p.basis, p.division_id, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(x.g, 4326)), 3)) AS geom
      FROM unnest(p_ids, p_geoms) x(id, g)
      LEFT JOIN canon_added_pieces p ON p.release_id = rel AND p.piece_id = x.id AND p.own_geometry_id IS NULL)
  SELECT string_agg(DISTINCT w.piece_id || ': ' || w.why, '; ') INTO bad FROM (
    SELECT a.piece_id, 'not a piece of the release still to merge' AS why FROM a WHERE a.basis IS NULL
    UNION ALL
    SELECT a.piece_id, 'handed twice' FROM a GROUP BY a.piece_id HAVING count(*) > 1
    UNION ALL
    SELECT a.piece_id, 'overlaps unit ' || d.provider_key FROM a
      JOIN bricks b ON b.parent_brick_id IS NULL AND b.geom && a.geom JOIN administrative_divisions d ON d.id = b.division_id
      JOIN canon_release_editions e ON e.release_id = rel AND e.provider_id = d.provider_id
     WHERE a.basis IS NOT NULL
       AND NOT ST_IsEmpty(ST_Buffer(ST_CollectionExtract(ST_Intersection(b.geom, a.geom), 3), -tol / 2))
    UNION ALL
    SELECT a.piece_id, 'overlaps the land of ' || o.ref FROM a
      JOIN canon_rules ru ON ru.release_id = rel JOIN own_geometries o ON o.id = ru.own_geometry_id
     WHERE a.basis IS NOT NULL AND o.land IS NOT NULL AND o.attaches_to IS NULL AND o.land && a.geom
       AND NOT ST_IsEmpty(ST_Buffer(ST_CollectionExtract(ST_Intersection(o.land, a.geom), 3), -tol / 2))
    UNION ALL
    SELECT a.piece_id, 'meets no ground of its unit' FROM a
     WHERE a.basis = 'longest_border' AND a.division_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM bricks b WHERE b.division_id = a.division_id AND ST_DWithin(b.geom, a.geom, tol))) w;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'release % adds land it cannot: %', rel, bad USING ERRCODE = 'check_violation';
  END IF;
  WITH g AS (
    SELECT x.key, x.region_id, x.division_id, x.geom, encode(sha256(ST_AsEWKB(x.geom)), 'hex') AS sha256, x.ids FROM (
      SELECT left('added-land/' || cr.external_id || '/' || coalesce(d.provider_key, 'no unit'), 120) AS key, p.region_id, p.division_id,
             ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(ST_MakeValid(ST_SetSRID(y.g, 4326)))), 3)) AS geom, array_agg(y.id) AS ids
        FROM unnest(p_ids, p_geoms) y(id, g)
        JOIN canon_added_pieces p ON p.release_id = rel AND p.piece_id = y.id AND p.region_id IS NOT NULL
        JOIN canon_regions cr ON cr.id = p.region_id LEFT JOIN administrative_divisions d ON d.id = p.division_id
       GROUP BY cr.external_id, d.provider_key, p.region_id, p.division_id) x),
  made AS (
    INSERT INTO own_geometries (key, sha256, shape, geom, land, publisher, licence, attaches_to)
    SELECT g.key, g.sha256, 'area', g.geom, g.geom, p_source, p_licence, g.division_id FROM g
    ON CONFLICT ON CONSTRAINT own_geometries_key_sha256_key DO NOTHING
    RETURNING id, key),
  -- the same ground of the same region and unit is one own geometry, whichever release adds it (written once)
  o AS (
    SELECT made.id, made.key FROM made
    UNION ALL
    SELECT og.id, g.key FROM g JOIN own_geometries og ON og.key = g.key AND og.sha256 = g.sha256),
  ru AS (
    INSERT INTO canon_rules (release_id, region_id, own_geometry_id, role)
    SELECT rel, g.region_id, o.id, 'include' FROM g JOIN o ON o.key = g.key)
  UPDATE canon_added_pieces p SET own_geometry_id = o.id FROM g JOIN o ON o.key = g.key
   WHERE p.release_id = rel AND p.piece_id = ANY (g.ids);
  SELECT count(DISTINCT p.own_geometry_id)::int INTO n FROM canon_added_pieces p WHERE p.release_id = rel AND p.piece_id = ANY (p_ids);
  RETURN n;
END $$;

-- What a release's map owes where it is shown (D056): the credit of each provider edition it is cut from (GADM and
-- geoBoundaries, where it takes the Ogasawara Islands from geoBoundaries), of each unit's own terms where a brick of it,
-- or one cut by it, is in it (geoBoundaries' Länder: the Federal Agency for Cartography and Geodesy), and of each own geometry
-- whose licence asks one (an OpenStreetMap outline: "© OpenStreetMap contributors"): a row per licence and source that
-- owe a credit, once each, never a credit's licences and sources gathered apart, since two files may owe one credit
-- text under two licences (an outline under CC BY-IGO with no publisher, and one combining two inputs that names one
-- holder for two licences), and each source is credited under its own licence.
CREATE OR REPLACE FUNCTION release_credits(rel smallint) RETURNS TABLE (credit text, licence text, source text)
LANGUAGE sql STABLE AS $$
  SELECT DISTINCT x.credit, x.licence, x.source FROM (
    SELECT licence_credit(y.licence, y.source) AS credit, y.licence, y.source FROM (
      SELECT p.licence::text AS licence, p.name::text AS source
        FROM canon_release_editions e JOIN division_providers p ON p.id = e.provider_id WHERE e.release_id = rel
      UNION ALL
      SELECT DISTINCT d.licence::text, coalesce(d.licensor, p.name)::text
        FROM canon_region_bricks c JOIN bricks b ON b.id = c.brick_id
        JOIN administrative_divisions d ON d.id IN (b.division_id, b.cut_by_unit) JOIN division_providers p ON p.id = d.provider_id
       WHERE c.release_id = rel AND d.licence IS NOT NULL
      UNION ALL
      SELECT og.licence, og.publisher
        FROM canon_rules ru JOIN own_geometries og ON og.id = ru.own_geometry_id WHERE ru.release_id = rel) y) x
   WHERE x.credit IS NOT NULL
$$;

-- The provisional canon (#587, ADR-0225 d33): a provider mirrored as a plain release, from its units as it publishes
-- them, for any provider. The release states that provider's edition, and no other (a mirror is one
-- provider's reading of its own units); before the call the
-- provider's loader states, into the staged release, a region per country unit (its level 0: 'mirror:FRA') and the
-- country it reads that unit as under the release's own point of view, the provider's ('gadm': Z01 India, Z06
-- Pakistan). The mirror then counts each country unit once: Stage 1 is its region, named as the provider names
-- the unit (USA: United States), Stage 2 a region per unit of the level below (level 1: 'mirror:USA.1_1', Alabama), by
-- the provider's key and never by name (Minsk Region and Minsk City are two regions) or by the depth it finds in the
-- tree, so "k of N" counts France's regions and never its communes. A provider states no access mark and none of
-- D043 (5)'s or D049's marks: each region is ordinary and unverified, its fighting flag and lapsed-rule mark not
-- stated (NULL). A country unit with no level-1 unit is its
-- own leaf; each leaf takes its country unit's country. A unit the release leaves out of the edition (left_out: a
-- provider's Caspian Sea) is in no region. It refuses what does not add up: a unit not one level under its parent, a country unit not
-- left out with no country or two, a statement on no country unit. Set-based. Returns the regions it holds. One step
-- of the mirror's load, which the load's one orderer runs (canonLoad.ts: the provider's units, clean_units(),
-- seed_bricks(), this, derive_release(), build_canon_shapes(), the admin's check, the publish), never a step that runs
-- the next.
CREATE OR REPLACE FUNCTION mirror_provider(rel smallint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n bigint;
  lo text[];
  pv smallint;
  prov smallint;
  bad text;
BEGIN
  SELECT r.own_pov_id INTO pv FROM canon_releases r WHERE r.id = rel AND r.state = 'staged';
  IF pv IS NULL THEN
    RAISE EXCEPTION 'release % is not a staged release to mirror into', rel USING ERRCODE = 'check_violation';
  END IF;
  SELECT min(e.provider_id), min(e.left_out), count(*) INTO prov, lo, n FROM canon_release_editions e WHERE e.release_id = rel;
  IF n <> 1 THEN
    RAISE EXCEPTION 'release % states % provider editions; a mirror is one provider''s', rel, n USING ERRCODE = 'check_violation';
  END IF;
  bad := mirror_faults(rel, prov, pv, lo);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'the mirror of release % does not add up: %', rel, bad USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO canon_regions (external_id)
  SELECT 'mirror:' || u.provider_key FROM administrative_divisions u
   WHERE u.provider_id = prov AND u.provider_level = 1 AND NOT u.provider_key = ANY (lo)
  ON CONFLICT (external_id) DO NOTHING;
  INSERT INTO canon_region_releases (region_id, release_id, stage, parent_region_id, name, access, access_evidence)
  SELECT cr.id, rel, 1, NULL, c.name, 'ordinary', 'unverified'
    FROM administrative_divisions c JOIN canon_regions cr ON cr.external_id = 'mirror:' || c.provider_key
   WHERE c.provider_id = prov AND c.provider_level = 0 AND NOT c.provider_key = ANY (lo)
  UNION ALL
  SELECT ur.id, rel, 2, cr.id, u.name, 'ordinary', 'unverified'
    FROM administrative_divisions u JOIN administrative_divisions c ON c.id = u.parent_id
    JOIN canon_regions cr ON cr.external_id = 'mirror:' || c.provider_key JOIN canon_regions ur ON ur.external_id = 'mirror:' || u.provider_key
   WHERE u.provider_id = prov AND u.provider_level = 1 AND NOT u.provider_key = ANY (lo) AND NOT c.provider_key = ANY (lo);
  -- each leaf holds its own unit: a level-1 unit, or a country unit with none
  INSERT INTO canon_rules (release_id, region_id, division_id, role)
  SELECT rel, crr.region_id, d.id, 'include'
    FROM canon_region_releases crr JOIN canon_regions cr ON cr.id = crr.region_id
    JOIN administrative_divisions d ON d.provider_id = prov AND d.provider_key = substr(cr.external_id, length('mirror:') + 1)
   WHERE crr.release_id = rel AND crr.region_id IN (SELECT l.region_id FROM release_leaves(rel) l);
  INSERT INTO attributions (release_id, pov_id, region_id, country_id, no_country_basis)
  SELECT rel, a.pov_id, crr.region_id, a.country_id, a.no_country_basis
    FROM canon_region_releases crr JOIN attributions a ON a.release_id = rel AND a.region_id = crr.parent_region_id
   WHERE crr.release_id = rel AND crr.stage = 2;
  RETURN (SELECT count(*)::int FROM canon_region_releases WHERE release_id = rel);
END $$;

-- What a mirror of one provider's edition must add up to before it is written (mirror_provider()): each unit one
-- level under its parent, each country unit the release keeps one country under the release's own point of view pv,
-- and every statement on a country unit the edition draws; the faults in one line, or NULL.
CREATE OR REPLACE FUNCTION mirror_faults(rel smallint, prov smallint, pv smallint, lo text[]) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT string_agg(x.why, '; ') FROM (
    SELECT 'a unit not one level under its parent: ' || string_agg(c.provider_key, ', ' ORDER BY c.provider_key) AS why
      FROM administrative_divisions c JOIN administrative_divisions p ON p.id = c.parent_id
     WHERE c.provider_id = prov AND c.provider_level <> p.provider_level + 1
    HAVING count(*) > 0
    UNION ALL
    SELECT 'a country unit with no country, or two: ' || string_agg(d.provider_key, ', ' ORDER BY d.provider_key)
      FROM administrative_divisions d
     WHERE d.provider_id = prov AND d.provider_level = 0 AND NOT d.provider_key = ANY (lo)
       AND (SELECT count(*) FROM canon_regions cr JOIN attributions a ON a.region_id = cr.id AND a.release_id = rel AND a.pov_id = pv
             WHERE cr.external_id = 'mirror:' || d.provider_key) <> 1
    HAVING count(*) > 0
    UNION ALL
    SELECT 'a statement on no country unit: ' || string_agg(DISTINCT cr.external_id, ', ')
      FROM attributions a JOIN canon_regions cr ON cr.id = a.region_id
     WHERE a.release_id = rel
       AND NOT EXISTS (SELECT 1 FROM administrative_divisions d
                        WHERE d.provider_id = prov AND d.provider_level = 0 AND 'mirror:' || d.provider_key = cr.external_id
                          AND NOT d.provider_key = ANY (lo))
    HAVING count(*) > 0) x
$$;
