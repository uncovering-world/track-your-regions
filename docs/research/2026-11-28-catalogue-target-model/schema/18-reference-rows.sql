-- =============================================================================================
-- 18. Reference rows. The kinds, the sources and their gates, which source states about which kind, and the field
--     registry. The fields rows and the value-domain CHECK of claim_versions (§ 8) are generated from
--     @tyr/shared/fields (FIELDS, with each field's datatype, scope, many, timed, shown and domain) by
--     scripts/db-fields.mjs; the TypeScript types are derived from the same object (FieldValue<'type'>), and the
--     fields gate fails when this file and the package differ. Nothing here is edited by hand.
-- =============================================================================================

-- The canon's own point of view (D064: a release's, with its settling rule), the one every reader falls back to, and the
-- GADM loader's: its reading of GADM's own codes, the provisional mirror's view. A party's view is a row its
-- import adds.
INSERT INTO points_of_view (id, key, kind, source) VALUES
  (1, 'canon', 'canon', 'release'),
  (2, 'gadm', 'provider', 'GADM loader')
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN PERFORM setval(pg_get_serial_sequence('points_of_view', 'id'), (SELECT max(id) FROM points_of_view)); END $$;

-- Crowding (ADR-0172, ADR-0179): ten better-known of a type within 10 km, on the six kinds #2177 measured and
-- Archaeology's sites (its museums exempt). Art Museums and World Heritage Sites are measured before they take it.
-- Every kind of today is visited (kinds.verb; a festival's 'attended' and a dish's 'tasted' come with their kinds,
-- #1676).
INSERT INTO kinds (id, name, slug, list_kept_outside, types_pass, crowd_limit, crowd_radius_m, crowd_exempt_types) VALUES
    (1, 'World Heritage Sites', 'world-heritage', true, false, NULL, NULL, '{}'),
    (2, 'Art Museums', 'art-museums', false, false, NULL, NULL, '{}'),
    (3, 'Public art', 'public-art', false, true, 10, 10000, '{}'),
    (4, 'Places of worship', 'places-of-worship', false, false, 10, 10000, '{}'),
    (5, 'Archaeology', 'archaeology', false, false, 10, 10000, '{museum}'),
    (6, 'Monuments & memorials', 'monuments-and-memorials', false, true, 10, 10000, '{}'),
    (7, 'Towers', 'towers', false, true, 10, 10000, '{}'),
    (8, 'Bridges & engineering marvels', 'bridges-and-engineering', false, true, 10, 10000, '{}'),
    (9, 'Squares & streets', 'squares-and-streets', false, true, 10, 10000, '{}'),
    -- the canon's special places (special_places.csv): the Siachen Glacier, Olivenza and Táliga, Pheasant
    -- Island, the Baikonur lease's plots; places, tickable, never regions. Bir Tawil is a region no state claims, and a
    -- marker of the release (markers.csv, R046: Hans Island, split by the 2022 treaty) is a note on its region or its
    -- boundary, neither a region nor a special place: no record of this kind
    -- (10's types: the canon's kinds of special place, MODEL_TYPE_VOCABULARIES in fields.ts; its why, the canon's
    -- reason for no region, is read by no one here: the register keeps it under the record's id)
    (10, 'Border curiosities', 'border-curiosities', true, false, NULL, NULL, '{}')
ON CONFLICT (id) DO NOTHING;

-- Every source states its gate: UNESCO and its components' list ungated, every Wikidata
-- kind (Art Museums and Public art among them: on a fresh seed nothing has been read yet) and OpenStreetMap gated.
-- Lower priority wins among statements of one rank. A kind admits by its own source and a curator only: a site
-- Wikidata says was once listed (the Arabian Oryx Sanctuary, delisted in 2007) is no World Heritage member by
-- Wikidata's statements (12); it arrives through the World Heritage source under its whc id, written 'proposed' by the
-- run, and waits for a curator (ADR-0217 d10). Places of worship and Archaeology state their fame lines, the admin's to
-- move from then on; the other sources keep theirs in code.
INSERT INTO sources (id, name, kind_id, id_scheme, gated, priority, licence, enter_editions, stay_editions,
                     find_enter_editions, find_stay_editions, role, components_of)
SELECT s.*, l.enter, l.stay, l.find_enter, l.find_stay, coalesce(r.role, 'run'), r.components_of FROM (VALUES
    (1, 'UNESCO World Heritage Sites', 1, 'whc', false, 10, 'CC BY-SA 4.0'),
    (2, 'Art Museums', 2, 'wikidata', true, 30, 'CC0 1.0'),
    (3, 'Public art', 3, 'wikidata', true, 30, 'CC0 1.0'),
    (4, 'Places of worship', 4, 'wikidata', true, 30, 'CC0 1.0'),
    (5, 'Archaeology', 5, 'wikidata', true, 30, 'CC0 1.0'),
    (6, 'Monuments & memorials', 6, 'wikidata', true, 30, 'CC0 1.0'),
    (7, 'Towers', 7, 'wikidata', true, 30, 'CC0 1.0'),
    (8, 'Bridges & engineering marvels', 8, 'wikidata', true, 30, 'CC0 1.0'),
    (9, 'Squares & streets', 9, 'wikidata', true, 30, 'CC0 1.0'),
    (10, 'World Heritage components', NULL, 'whc_line', false, 20, 'CC BY-SA 4.0'),
    (11, 'Curators', NULL, 'tyr', false, 0, 'own'),
    (12, 'Wikidata statements', NULL, 'wikidata', false, 40, 'CC0 1.0'),
    (13, 'OpenStreetMap', NULL, 'osm', true, 50, 'ODbL 1.0'),
    -- the canon release's special places, read from its special_places sidecar (which names neither their
    -- geometry nor their holder); published releases, so ungated
    (14, 'Canon', 10, 'canon', false, 15, 'own'),
    -- what a traveller reports of a place, as a proposal a curator answers: Köln-Alteburg has
    -- nothing to see. Its record is the place's own key, like the curators'; every version waits (the gate), only a
    -- field the registry marks traveller_reports is reported, and only by a traveller who ticked the place
    (15, 'Travellers'' reports', NULL, 'tyr', false, 60, 'own')
  ) s(id, name, kind_id, id_scheme, gated, priority, licence)
  LEFT JOIN (VALUES (4, 22, 18, NULL, NULL), (5, 22, 18, 18, 15)) l(id, enter, stay, find_enter, find_stay) ON l.id = s.id
  -- the roles a rule reads (sources.role): every other source is read by its runs
  LEFT JOIN (VALUES (10, 'components', 1), (11, 'curator', NULL), (15, 'traveller', NULL)) r(id, role, components_of) ON r.id = s.id
ON CONFLICT (id) DO NOTHING;

-- Which source states facts of which kind's membership: each its own; Wikidata statements a World Heritage site's
-- type; a curator any kind.
INSERT INTO source_kinds (source_id, kind_id)
SELECT s.id, s.kind_id FROM sources s WHERE s.kind_id IS NOT NULL
UNION SELECT 12, 1
UNION SELECT s.id, k.id FROM sources s CROSS JOIN kinds k WHERE s.role = 'curator'
ON CONFLICT DO NOTHING;

-- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields: do not edit here
INSERT INTO fields (name, datatype, scope, many, combine, timed, shown, asked, curator_only, traveller_reports, role_is_key) VALUES
    ('name', 'text', 'any', false, NULL, true, true, false, false, false, false),
    ('alias', 'text', 'any', true, 'union', true, true, false, false, false, false),
    ('description', 'text', 'place', false, NULL, false, true, false, false, false, false),
    ('subtitle', 'text', 'any', false, NULL, false, true, false, false, false, false),
    ('picture', 'picture', 'any', false, NULL, false, true, false, false, false, false),
    ('wikipedia_url', 'url', 'any', false, NULL, false, true, false, false, false, false),
    ('website', 'url', 'place', true, 'union', false, true, false, false, false, false),
    ('address', 'text', 'place', false, NULL, false, true, false, false, false, false),
    ('shape', 'code', 'place', false, NULL, false, true, false, false, false, false),
    ('location', 'geometry', 'place', false, NULL, true, true, false, false, false, false),
    ('outline', 'geometry', 'place', false, NULL, false, true, false, false, false, false),
    ('line', 'geometry', 'place', false, NULL, false, true, false, false, false, false),
    ('length_km', 'number', 'place', false, NULL, false, true, false, false, false, false),
    ('stop', 'geometry', 'place', true, 'replace', false, true, false, false, false, false),
    ('arrival_point', 'geometry', 'place', true, 'union', false, true, true, false, false, false),
    ('country', 'country', 'any', true, 'replace', false, true, false, false, false, false),
    ('placed_in', 'region', 'place', true, 'union', true, true, false, false, false, false),
    ('hidden_in', 'region', 'place', true, 'union', false, true, false, false, false, false),
    ('held_in', 'region', 'place', true, 'union', true, true, false, false, false, false),
    ('claimed_by', 'country', 'place', true, 'union', true, true, false, false, false, false),
    ('osm_tag', 'code', 'place', true, 'union', false, false, false, false, false, false),
    ('stood', 'none', 'any_or_kind', false, NULL, true, true, false, false, false, false),
    ('closure', 'none', 'place_or_kind', false, NULL, true, true, true, false, false, false),
    ('season', 'code', 'place_or_kind', true, 'replace', true, true, true, false, false, false),
    ('season_rule', 'text', 'place_or_kind', false, NULL, true, true, true, false, false, false),
    ('occurrence', 'none', 'place', false, NULL, true, true, false, false, false, false),
    ('construction', 'none', 'place', false, NULL, true, true, false, false, false, false),
    ('use', 'text', 'place', true, 'replace', true, true, true, false, false, false),
    ('access', 'code', 'place', false, NULL, true, true, false, false, false, false),
    ('visible', 'code', 'place', false, NULL, false, true, false, false, true, false),
    ('replaced_by', 'place', 'place', false, NULL, false, true, false, false, false, false),
    ('replica_of', 'place', 'place', false, NULL, false, true, true, false, false, false),
    ('is_class', 'none', 'place', false, NULL, false, true, false, false, false, false),
    ('part_of', 'place', 'place', true, 'union', true, true, false, false, false, false),
    ('component_ref', 'code', 'place', false, NULL, false, false, false, false, false, false),
    ('within', 'place', 'place', true, 'union', false, true, false, false, false, false),
    ('commemorates', 'item', 'any', true, 'union', false, true, false, false, false, false),
    ('depicts', 'item', 'any', true, 'union', false, true, false, false, false, false),
    ('dedicated_to', 'item', 'any', true, 'union', false, true, false, false, false, false),
    ('listed', 'none', 'membership', false, NULL, true, true, false, false, false, false),
    ('danger', 'none', 'membership', false, NULL, true, true, false, false, false, false),
    ('criterion', 'code', 'membership', true, 'replace', false, true, false, false, false, false),
    ('area_ha', 'number', 'membership', false, NULL, false, true, false, false, false, false),
    ('buffer_ha', 'number', 'membership', false, NULL, false, true, false, false, false, false),
    ('buffer_outline', 'geometry', 'membership', false, NULL, false, true, false, false, false, false),
    ('admission', 'code', 'membership', false, NULL, false, false, false, false, false, false),
    ('type', 'code', 'membership', false, NULL, false, true, false, false, false, false),
    ('tier', 'code', 'membership', false, NULL, false, false, false, false, false, false),
    ('crowding', 'code', 'membership', false, NULL, false, false, false, true, false, false),
    ('editions', 'number', 'any', false, NULL, false, false, false, false, false, false),
    ('readers', 'number', 'any', false, NULL, false, false, false, false, false, false),
    ('guide_editions', 'number', 'place', false, NULL, false, false, false, false, false, false),
    ('held_at', 'place', 'any', true, 'union', true, true, false, false, false, false),
    ('maker', 'text', 'any', true, 'replace', false, true, false, false, false, false),
    ('work_type', 'code', 'work', false, NULL, false, true, false, false, false, false),
    ('copy_of', 'work', 'any', false, NULL, false, true, false, false, false, false),
    ('iconic', 'none', 'work', false, NULL, false, true, false, false, false, false),
    ('kind_answer', 'none', 'work_in_kind', false, NULL, false, false, false, true, false, false),
    ('found_at', 'place', 'work', false, NULL, false, true, false, false, false, false),
    ('found_at_item', 'item', 'work', false, NULL, false, true, false, false, false, false),
    ('list_ordinal', 'number', 'place', false, NULL, false, false, false, false, false, false),
    ('classified_as', 'concept', 'any', true, 'union', false, true, false, false, false, true)
ON CONFLICT (name) DO NOTHING;
-- END GENERATED

