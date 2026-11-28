-- a test suite is a psql script: variables, \gset, \if and the statements between are psql's, its helpers and DO blocks are
-- functions the gate measures
\set today 2031-01-01
SELECT 1 AS answer \gset
\if :answer
SELECT :'today' AS day;
\endif
CREATE OR REPLACE FUNCTION s_helper(a int) RETURNS int LANGUAGE plpgsql AS $$
BEGIN
  IF a > 0 THEN RETURN a; END IF;
  RETURN 0;
END $$;
DO $$ BEGIN PERFORM 1; END $$;
SELECT expect('x-001 a case', s_helper(:answer)::text, '1');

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
