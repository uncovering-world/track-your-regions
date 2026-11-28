-- Class (c): a fixture of the gate, measured at or past its limit.
CREATE FUNCTION arms_5(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  RETURN CASE WHEN a THEN 1 WHEN NOT a THEN 2 WHEN a IS NULL THEN 3 WHEN a IS TRUE THEN 4 WHEN a IS FALSE THEN 5 ELSE 6 END;
END;
$$;
-- 5 arms: cognitive 5, one for each WHEN
