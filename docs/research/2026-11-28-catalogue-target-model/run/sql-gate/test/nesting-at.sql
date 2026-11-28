-- IF nested 4 deep: nesting 4, the limit
CREATE FUNCTION nesting_4(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    IF a THEN
      IF a THEN
        IF a THEN
          RETURN 1;
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN 0;
END;
$$;
