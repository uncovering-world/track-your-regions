-- 269-world-heritage-moves-to-its-domain-file.sql
--
-- World Heritage moves to the revised model (#2648, ADR-0226, ADR-0227): its
-- three tables leave db/init/01-schema.sql for the domain file
-- db/init/10-world-heritage.sql, and the inscription loses the columns no
-- reader read (transboundary, unesco_region, buffer_zone_ha,
-- components_listed). The tables migrations 265 and 266 created and filled are
-- dropped here, and the re-apply of the domain files that db:migrate runs after
-- this file creates them empty, for the UNESCO run to fill
-- (docs/tech/model-transition.md rule 3). Nothing is written into them here.
--
-- The seven keys the old model kept on a World Heritage record's facts
-- (dateInscribed, inDanger, dangerList, criteria, region, transboundary,
-- areaHectares, moved there by migration 180) are dropped from every record
-- that holds them: the run writes facts whole, but a record it does not
-- rewrite would keep them. Only the UNESCO run ever wrote those keys, and no
-- kind's facts name them now, so no record of another kind holds one of its
-- own. A record left with none keeps '{}', the column's default: facts is
-- NOT NULL. This drops what the area retires; it fills nothing.

BEGIN;

DROP TABLE IF EXISTS record_heritage_inscriptions;
DROP TABLE IF EXISTS record_danger_periods;
DROP TABLE IF EXISTS record_listings;

UPDATE source_records
   SET facts = facts - '{dateInscribed,inDanger,dangerList,criteria,region,transboundary,areaHectares}'::text[]
 WHERE facts ?| '{dateInscribed,inDanger,dangerList,criteria,region,transboundary,areaHectares}'::text[];

COMMIT;
