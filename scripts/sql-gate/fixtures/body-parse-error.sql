CREATE FUNCTION bad_body(a boolean) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF THEN
  END;
$$;
