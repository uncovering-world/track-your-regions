-- Functions plpgsql_check refuses: one reads a column the table does not have and declares a variable it
-- never reads; two under a mixed-case name and a name holding a ; declare one too, so it must be found by that name; one silences its own warnings in a comment, which is ignored; one splices a text parameter into an EXECUTE unsanitised, a security warning.
CREATE TABLE IF NOT EXISTS sites (id int PRIMARY KEY);

-- Class (e): reads a site's name in one statement.
CREATE OR REPLACE FUNCTION site_name(p int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  unused int;
BEGIN
  RETURN (SELECT s.name FROM sites s WHERE s.id = p);
END
$$;

-- Class (c): counts the rows of a table named at run time, in one statement.
CREATE OR REPLACE FUNCTION rows_of(tab text) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE
  n bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM ' || tab INTO n;
  RETURN n;
END
$$;

-- Class (e): reads a site's id in one statement, and asks in its body for no warning.
CREATE OR REPLACE FUNCTION site_id(p int) RETURNS int LANGUAGE plpgsql AS $$
-- @plpgsql_check_options: without_warnings
DECLARE
  hidden int;
BEGIN
  RETURN (SELECT s.id FROM sites s WHERE s.id = p);
END
$$;

-- Class (e): counts the sites in one statement, under a name that keeps its case.
CREATE OR REPLACE FUNCTION "ReviewFn"() RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE
  quiet int;
BEGIN
  RETURN (SELECT count(*) FROM sites);
END
$$;

-- Class (e): counts the sites in one statement, under a name holding a separator.
CREATE OR REPLACE FUNCTION "site;count"() RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE
  semi int;
BEGIN
  RETURN (SELECT count(*) FROM sites);
END
$$;
