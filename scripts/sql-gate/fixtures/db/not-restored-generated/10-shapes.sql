-- A generated column a restore cannot create again: pg_dump prints IS DISTINCT FROM without its
-- operator's schema, and with an empty search_path no = is found for PostGIS's geometry.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS shapes (a geometry, b geometry, moved boolean GENERATED ALWAYS AS (a IS DISTINCT FROM b) STORED);
