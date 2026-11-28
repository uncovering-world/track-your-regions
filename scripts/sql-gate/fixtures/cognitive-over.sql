-- 16 sequential IFs: cognitive 16, one over
-- Class (c): a fixture of the gate, measured at or past its limit.
CREATE FUNCTION cognitive_16(a boolean) RETURNS int LANGUAGE plpgsql AS $$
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
  IF a THEN RETURN 1; END IF;
  RETURN 0;
END;
$$;
