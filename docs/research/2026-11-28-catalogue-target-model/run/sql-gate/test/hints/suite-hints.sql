-- the suite is a test: its fences are not the schema's
CREATE FUNCTION suite_fence() RETURNS int LANGUAGE sql AS $$ SELECT (SELECT 1 OFFSET 0) $$;
