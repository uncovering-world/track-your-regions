-- IF nested 5 deep: nesting 5, one over (cognitive 15 stays at its limit)
-- Class (c): a fixture of the gate, measured at or past its limit.
CREATE FUNCTION nesting_5(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN
    IF a THEN
      IF a THEN
        IF a THEN
          IF a THEN
            RETURN 1;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN 0;
END;
$$;
