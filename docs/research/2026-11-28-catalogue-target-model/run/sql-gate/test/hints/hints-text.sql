-- OFFSET 0 and plan_cache_mode and ON COMMIT in a comment are no hints
/* a block comment: SET plan_cache_mode = auto; OFFSET 0; ON COMMIT DROP */
CREATE FUNCTION only_words() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    -- OFFSET 0 here is a comment
    /* and ON COMMIT here */
    RAISE NOTICE 'OFFSET 0 ON COMMIT plan_cache_mode';
    -- ANALYZE here is a comment
    RAISE NOTICE 'ANALYZE pg_class';
    RAISE NOTICE 'set_config(''plan_cache_mode'', ''auto'')';
    PERFORM 1 FROM (SELECT 1 LIMIT 5 OFFSET 10) a;
    PERFORM 1 FROM (SELECT 1 OFFSET 05) b;
    RETURN 'OFFSET 0';
END
$$;
COMMENT ON FUNCTION only_words() IS $$OFFSET 0, ON COMMIT and plan_cache_mode$$;
