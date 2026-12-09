-- 311-a-place-is-placed-in-the-countries-its-sources-agree-on.sql
--
-- A point-only place is placed in each country its sources agree on, beside its coordinate (#2135,
-- ADR-0251): Victoria Falls, in Zambia by its coordinate, is in Zimbabwe's nearest leaf 80 m away
-- too, since UNESCO and its item both name Zambia and Zimbabwe. Placement writes that leaf, with the
-- regions above it, into experience_shape_regions under a new basis, source, so the basis check
-- gains the value. The functions that compute it (place_named_countries(), place_source_regions(),
-- and place_drawn_regions(), which now holds a minority share of an outline or a line to the
-- countries the sources name) are made by db/init/09-placement.sql, which db:migrate re-applies
-- after the pending migrations. place_drawn_regions() now names the point of view it reads a leaf's
-- country under, so its old signature goes here, or it would stay beside the new one.
--
-- Nothing is written here: the rows come from the next placement of world view 5 (Region
-- Assignment), which reads the countries the runs wrote on each record (reported_countries) and
-- each base-layer leaf's country under GADM's point of view (attributions, migration 310, written by
-- npm run db:gadm-attributions).

BEGIN;

ALTER TABLE experience_shape_regions DROP CONSTRAINT IF EXISTS experience_shape_regions_basis_check;
ALTER TABLE experience_shape_regions ADD CONSTRAINT experience_shape_regions_basis_check
    CHECK (basis IN ('point', 'area', 'line', 'nearest', 'record', 'source', 'named'));

DROP FUNCTION IF EXISTS place_drawn_regions(integer[], integer);

COMMIT;
