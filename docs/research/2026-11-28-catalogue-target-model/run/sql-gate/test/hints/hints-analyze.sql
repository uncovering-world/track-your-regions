-- an ANALYZE a function runs, in its code and in a template it executes
CREATE FUNCTION analyzed() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    ANALYZE pg_class;
    EXECUTE format('ANALYZE %I', 'pg_class');
END
$$;
