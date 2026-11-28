-- a visitor pulling the public map: a canon tile Martin's cache missed, at a zoom from the world to a country's
\set z random(0, 5)
\set n 1 << :z
\set x random(0, :n - 1)
\set y random(0, :n - 1)
SELECT round(extract(epoch FROM clock_timestamp()) * 1000, 3) AS c0 \gset
SELECT length(tile_canon_regions(:z, :x, :y));
INSERT INTO work_op_log (class, op, started, ms) VALUES (substr(current_setting('application_name'), 6), 'tile', to_timestamp(:c0 / 1000.0), round(extract(epoch FROM clock_timestamp()) * 1000 - :c0, 3));
