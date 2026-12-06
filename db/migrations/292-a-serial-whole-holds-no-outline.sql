-- 292-a-serial-whole-holds-no-outline.sql
--
-- A serial World Heritage site holds no outline of its own, and each of its parts holds its own
-- (#2652, ADR-0242). The site's outline read from the OpenStreetMap areas tagged with its number
-- was hung on the whole and drawn under its parts' pins (ADR-0239 decision 3); the layer build now
-- reads each part's outline onto the part's record in the site instead
-- (services/sync/osm/partOutlines.ts), and no longer reads a serial site's own.
--
-- No data moves (docs/tech/model-transition.md). The site outlines the layer wrote on a serial
-- site's World Heritage record are deleted, as the next layer build would delete them, except one a
-- curator claimed, which the build keeps and marks missing (ADR-0146 decision 4) and this file
-- does too; a serial site shows none either way, its shape being its parts' (ADR-0242). Their
-- copies on the place clear by trigger, and the zoom a whole was drawn from with them, so the
-- constraint db/init/08-ground.sql states again (no zoom without a frame) holds. The function that
-- measured that zoom is dropped by the domain file, once its re-applied place_ground() and
-- settle_place_shapes() no longer call it, so no write between this file and that one finds it
-- gone. The keeper then starts a layer build from the admin panel, which writes the parts'
-- outlines, moves a part named by both its reference and its item onto its object, and places the
-- places they decide.

BEGIN;

DELETE FROM record_geometries g
 USING source_records r
 WHERE g.record_id = r.id AND g.role = 'outline' AND r.source_id = 1 AND r.kind_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = r.experience_id)
   AND NOT EXISTS (SELECT 1 FROM experiences e
                    WHERE e.id = r.experience_id AND e.boundary_view_id = g.id AND 'boundary' = ANY (e.curated_fields));

UPDATE record_geometries g SET missing_since = now(), updated_at = now()
  FROM source_records r
 WHERE g.record_id = r.id AND g.role = 'outline' AND r.source_id = 1 AND r.kind_id IS NOT NULL
   AND g.missing_since IS NULL
   AND EXISTS (SELECT 1 FROM experience_parts p WHERE p.whole_id = r.experience_id);

-- A whole showing another source's outline keeps it, as a drawing no reader draws, but not the
-- zoom it was drawn from: cleared with place_ground() held off, since the one installed until the
-- domain file is re-applied would measure that zoom again. The delete above may have shown a whole
-- another source's outline, whose deferred view check must run before the table is altered.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE experiences DISABLE TRIGGER trg_place_ground;
UPDATE experiences SET shape_min_zoom = NULL WHERE shape = 'none' AND shape_min_zoom IS NOT NULL;
ALTER TABLE experiences ENABLE TRIGGER trg_place_ground;

COMMIT;
