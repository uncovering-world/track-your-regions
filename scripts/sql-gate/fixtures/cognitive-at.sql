-- 15 sequential IFs: cognitive 15, the limit
-- Class (c): a fixture of the gate, measured at or past its limit.
CREATE FUNCTION cognitive_15(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  IF a THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;
