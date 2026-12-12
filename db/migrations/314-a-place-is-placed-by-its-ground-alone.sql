-- 314-a-place-is-placed-by-its-ground-alone.sql
--
-- A record with ground is tied to regions by its point, outline or line alone, and no country a
-- source names places, asks about or checks it, nor is one stored (#2973, ADR-0252, which supersedes
-- ADR-0251). A record with no ground, placed through a country's regions, comes with its first kind
-- (#1676, #1677); nothing on the schema holds one.
-- What read or held a source's countries goes: the column the runs wrote them on
-- (source_records.reported_countries), the functions placement and the review queue read them
-- through, the country question (placement_asks) and a curator's answer to it (curator_claims), with
-- the two placement bases they gave (source, curator) and the history's two acts. db/init/09-placement.sql
-- makes place_drawn_regions(integer[], integer) again, which db:migrate re-applies after this file,
-- so its signature that named a point of view goes here, or it would stay beside the new one.
--
-- The rows of the two bases go before their check is narrowed, and the places they named have their
-- regions refreshed from the rows left (refresh_place_regions(), which reads no geometry): Victoria
-- Falls, pinned on the Zambian bank, leaves Zimbabwe's Matabeleland North. A share of an outline or a
-- line the sources held back comes with the next placement of the base-layer world view (Region
-- Assignment), which reads the ground alone.
-- Nothing else is written: the two tables held only the question and its answers, and the log's two
-- acts only those answers. The registry (countries), the points of view and attributions stay, as
-- the canon's country of a region (place_countries()).

BEGIN;

DROP FUNCTION IF EXISTS place_country_choices(integer, integer);
DROP FUNCTION IF EXISTS place_country_options(integer, integer);
DROP FUNCTION IF EXISTS place_pin_leaf(integer, integer);
DROP FUNCTION IF EXISTS place_country_asks(integer[], integer);
DROP FUNCTION IF EXISTS place_curator_regions(integer[], integer, smallint, integer[], integer[], text[]);
DROP FUNCTION IF EXISTS countries_disputed(smallint, smallint);
DROP FUNCTION IF EXISTS place_source_regions(integer[], integer, smallint, integer[], integer[], text[]);
DROP FUNCTION IF EXISTS country_leaf_nearest(geometry, smallint, integer, smallint, double precision);
DROP FUNCTION IF EXISTS place_drawn_regions(integer[], integer, smallint);
DROP FUNCTION IF EXISTS place_drawn_shares(integer[], integer);
DROP FUNCTION IF EXISTS place_named_countries(integer[]);

DROP TABLE IF EXISTS placement_asks;
DROP TABLE IF EXISTS curator_claims;

ALTER TABLE source_records DROP CONSTRAINT IF EXISTS source_records_reported_countries_check;
ALTER TABLE source_records DROP COLUMN IF EXISTS reported_countries;

DO $$
DECLARE
  placed integer[] := ARRAY(SELECT DISTINCT esr.experience_id FROM experience_shape_regions esr
                             WHERE esr.basis IN ('source', 'curator'));
BEGIN
  DELETE FROM experience_shape_regions WHERE basis IN ('source', 'curator');
  IF cardinality(placed) > 0 THEN
    PERFORM refresh_place_regions(placed);
  END IF;
END $$;
ALTER TABLE experience_shape_regions DROP CONSTRAINT IF EXISTS experience_shape_regions_basis_check;
ALTER TABLE experience_shape_regions ADD CONSTRAINT experience_shape_regions_basis_check
    CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'named'));

DELETE FROM experience_curation_log WHERE action IN ('countries_answered', 'countries_taken_back');
ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;
ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check
    CHECK (action IN ('created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region', 'marked_former', 'marked_lost', 'state_restored', 'accepted_source', 'declined_source', 'declined_held', 'missing_dismissed', 'admission_confirmed', 'admission_overridden', 'published', 'location_marked_former', 'location_marked_lost', 'location_state_restored', 'location_missing_dismissed', 'location_edited', 'work_edited', 'arrival_refused', 'contents_refused', 'contents_unrefused', 'merged', 'merge_undone', 'views_chosen', 'component_items_answered', 'component_item_taken_back', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back', 'merge_proposal_answered', 'visit_question_answered', 'identifier_settled', 'separated', 'kept_out', 'merge_proposal_taken_back', 'kind_added', 'find_site_answered', 'crowding_answered', 'part_added', 'part_taken_out', 'part_put_back', 'part_replaced', 'held_period_answered', 'time_proposal_answered', 'closure_changed', 'season_changed', 'admission_changed', 'series_question_answered', 'series_question_taken_back'));

COMMIT;
