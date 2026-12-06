-- 291-a-component-is-asked-about-on-its-record.sql
--
-- The curator's questions about a World Heritage component are asked of its record of World
-- Heritage components, a part's in its site or a site's of its own list line (#2652): which
-- Wikidata item it is (experience_component_item_proposals, with Jev's judgements in
-- experience_component_item_suggestions) and where a line the list placed only roughly really
-- stands (experience_point_hints, experience_point_name_asks, experience_point_hint_suggestions).
-- The five tables were keyed on the component's stored point (experience_locations); they are
-- keyed on the record now.
--
-- No data moves (docs/tech/model-transition.md): the five tables are dropped here and
-- db/init/10-world-heritage.sql, re-applied after this file, creates them empty. The keeper then
-- runs Find component items from the admin panel's World Heritage card, which proposes the
-- candidates and works out the hints again; the curators' earlier answers are not carried, and an
-- item a curator confirmed stays on its record with its claim, so the pass does not ask it again.
--
-- db/init/01-schema.sql no longer creates any of the five tables.

BEGIN;

DROP TABLE IF EXISTS experience_point_hint_suggestions;
DROP TABLE IF EXISTS experience_point_name_asks;
DROP TABLE IF EXISTS experience_point_hints;
DROP TABLE IF EXISTS experience_component_item_suggestions;
DROP TABLE IF EXISTS experience_component_item_proposals;

COMMIT;
