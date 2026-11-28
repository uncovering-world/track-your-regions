-- =============================================================================================
-- 1. Time. A date of the world is an EDTF-subset string; a period is two of them and the range of the outer days
--    they can cover (int4range, half-open). A year is numbered as the subset numbers it (ADR-0214 d2): 250 BC is
--    -250, and there is no year zero. Days are counted from 1970-01-01 in the proleptic Gregorian calendar, whose
--    arithmetic (civil_day(), day_label()) is astronomical, one higher before AD 1, so Göbekli Tepe's "-9600~" is a
--    day like any other. A node of a map is dated in years (edtf_year(), edtf_years()), past the day axis where the
--    ages ask it. The day rule lives here only: TypeScript writes and prints the strings and never computes a day.
-- =============================================================================================

CREATE OR REPLACE FUNCTION civil_day(y int, m int, d int) RETURNS int
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
  FROM (SELECT era, yy - era * 400 AS yoe,
               (153 * (m + CASE WHEN m > 2 THEN -3 ELSE 9 END) + 2) / 5 + d - 1 AS doy
        FROM (SELECT yy, (CASE WHEN yy >= 0 THEN yy ELSE yy - 399 END) / 400 AS era
              FROM (SELECT y - (m <= 2)::int AS yy) a) b) c
$$;

-- A day as the subset writes it, its year numbered as the subset numbers it (the inverse of edtf_day()), by civil_day()'s
-- arithmetic run backwards. Each step is a variable of its own: a reader labels every row it answers (place_countries(),
-- per run of days), and a SQL body of nested subqueries is planned and started again on every call, about two hundred
-- times the cost of these assignments.
CREATE OR REPLACE FUNCTION day_label(day int) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  z int := day + 719468;
  era int := (CASE WHEN z >= 0 THEN z ELSE z - 146096 END) / 146097;
  doe int := z - era * 146097;
  yoe int := (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  doy int := doe - (365 * yoe + yoe / 4 - yoe / 100);
  mp int := (5 * doy + 2) / 153;
  m int := CASE WHEN mp < 10 THEN mp + 3 ELSE mp - 9 END;
  y int := yoe + era * 400 + (m <= 2)::int;
BEGIN
  -- concatenated, not format(): format() is STABLE, and the label is IMMUTABLE
  RETURN (y - (y <= 0)::int)::text || '-' || lpad(m::text, 2, '0') || '-' || lpad((doy - (153 * mp + 2) / 5 + 1)::text, 2, '0');
END $$;

-- The subset: [-]YYYY | [-]YYYX (a decade) | [-]YYXX (a century) | [-]YXXX (a millennium: Göbekli Tepe's
-- "-9XXX"), optionally -MM and -DD after a full year, and EDTF Level 1's long year, to the year
-- ('Y-538800000~', the Cambrian's start, past the day axis's 5.9 million years: a node's date, never a day);
-- optionally ending in ~ (about), ? (uncertain) or % (both: an estimate of medium or low confidence). A year is
-- never zero (ADR-0214 d2: 1 BC is -1, AD 1 is 1). A day must exist in its month: 2021-02-31 is refused, never read
-- as 3 March. The flags change what is printed, never the days.
CREATE OR REPLACE FUNCTION edtf_ok(t text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  s text;
  p text[];
  y int;
  m int;
BEGIN
  IF t IS NULL THEN RETURN true; END IF;
  IF t ~ '^Y-?[1-9][0-9]{4,}[~?%]?$' THEN RETURN true; END IF;
  IF t !~ '^-?([0-9]{1,5}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?|[0-9]{1,4}X|[0-9]{1,3}XX|[0-9]{1,2}XXX)[~?%]?$' THEN
    RETURN false;
  END IF;
  s := rtrim(t, '~?%');
  p := string_to_array(ltrim(s, '-'), '-');
  IF p[1] !~ 'X' AND p[1]::int = 0 THEN RETURN false; END IF;
  IF array_length(p, 1) = 3 THEN
    -- the day's leap year on civil_day()'s astronomical axis
    y := CASE WHEN left(s, 1) = '-' THEN 1 - p[1]::int ELSE p[1]::int END;
    m := p[2]::int;
    RETURN public.civil_day(y, m, p[3]::int) < public.civil_day(y + (m = 12)::int, m % 12 + 1, 1);
  END IF;
  RETURN true;
END $$;

-- The year a date names, as the subset numbers it: first = true, the first year it can be; false, the last ('19XX':
-- 1900 and 1999; '-06XX': -699 and -600; '000X': 1 and 9, there being no year zero).
CREATE OR REPLACE FUNCTION edtf_year(t text, first boolean) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  s text := rtrim(t, '~?%');
  ytxt text;
  lo bigint;
  hi bigint;
BEGIN
  IF NOT public.edtf_ok(t) THEN RAISE EXCEPTION 'not a date of the subset: %', t USING ERRCODE = 'check_violation'; END IF;
  IF left(s, 1) = 'Y' THEN RETURN substr(s, 2)::bigint; END IF;
  ytxt := split_part(ltrim(s, '-'), '-', 1);
  lo := greatest(replace(ytxt, 'X', '0')::bigint, 1);
  hi := replace(ytxt, 'X', '9')::bigint;
  IF left(s, 1) = '-' THEN RETURN CASE WHEN first THEN -hi ELSE -lo END; END IF;
  RETURN CASE WHEN first THEN lo ELSE hi END;
END $$;

-- first = true: the first day the date can be; false: the last. A long year is no day.
CREATE OR REPLACE FUNCTION edtf_day(t text, first boolean) RETURNS int
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  s text := rtrim(t, '~?%');
  parts text[];
  y int;
  m int;
BEGIN
  IF left(s, 1) = 'Y' THEN
    RAISE EXCEPTION 'a long year is no day: %', t USING ERRCODE = 'check_violation';
  END IF;
  -- civil_day() counts astronomically: 250 BC (-250) is its -249
  y := public.edtf_year(t, first)::int;
  IF y < 0 THEN y := y + 1; END IF;
  parts := string_to_array(ltrim(s, '-'), '-');
  IF array_length(parts, 1) >= 3 THEN
    RETURN public.civil_day(y, parts[2]::int, parts[3]::int);
  ELSIF array_length(parts, 1) = 2 THEN
    m := parts[2]::int;
    RETURN CASE WHEN first THEN public.civil_day(y, m, 1)
                ELSE public.civil_day(y + (m = 12)::int, m % 12 + 1, 1) - 1 END;
  END IF;
  RETURN CASE WHEN first THEN public.civil_day(y, 1, 1) ELSE public.civil_day(y + 1, 1, 1) - 1 END;
END $$;

-- A period's outer days, half-open. A NULL start is "since always as far as the source says", or not known; a NULL
-- or '..' end is "still so". An unknown end ('') ended by the day the source said so (known_by), so a place whose end
-- is unknown is not standing today and a trip before that day is never refused for it. Every pairing of two dates
-- into days is this function, so a period that ends before it starts is refused here, by name (a member dated to
-- leave before it joins), wherever it is paired.
CREATE OR REPLACE FUNCTION edtf_days(from_t text, until_t text, known_by int DEFAULT NULL) RETURNS int4range
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  lo int := CASE WHEN from_t IS NOT NULL THEN public.edtf_day(from_t, true) END;
  hi int := CASE WHEN until_t IS NULL OR until_t = '..' THEN NULL
                 WHEN until_t = '' THEN known_by + 1
                 ELSE public.edtf_day(until_t, false) + 1 END;
BEGIN
  IF lo >= hi THEN
    RAISE EXCEPTION 'a period ends before it starts: % to %', from_t, until_t USING ERRCODE = 'check_violation';
  END IF;
  RETURN int4range(lo, hi, '[)');
END $$;

-- A period's years, half-open, edtf_days()' counterpart on the axis of years, which a node of a map is dated on: a
-- NULL start is "since always", a NULL or '..' end "still so". A node with neither date has no years: it is drawn
-- undated and the date rule never reaches it.
CREATE OR REPLACE FUNCTION edtf_years(from_t text, until_t text) RETURNS int8range
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN from_t IS NULL AND until_t IS NULL THEN NULL
              ELSE int8range(CASE WHEN from_t IS NULL THEN NULL ELSE public.edtf_year(from_t, true) END,
                             CASE WHEN until_t IS NULL OR until_t = '..' THEN NULL ELSE public.edtf_year(until_t, false) + 1 END, '[)') END
$$;

-- Today is the latest day on Earth (UTC+14): a place that ended on 8 March 1966 stands nowhere on 9 March.
-- Readers pass a day; today_day() is only the default a reader of today passes, and the one reading of the clock for
-- "today" in the model (a write's own timestamp is the clock's, never a day a rule reads as today). The setting
-- tyr.today, an ISO date, pins it for a session whose login role is a member of tyr_clock that does not inherit it:
-- a suite states its day and runs the same on any calendar date (the suite logs in as such a role, granted tyr_clock
-- WITH INHERIT FALSE). A superuser holds every role and inherits all of them, so a superuser login moves no day; the
-- deployment grants tyr_clock to no login role of the application, so a session of tyr_app that sets it moves none
-- either; a grant that inherits it moves none (the rule fails closed). The login role is read (session_user), never
-- the role a definer runs as, so settle reads the day its caller reads. One expression, so the planner inlines it; a
-- statement reads it once, as (SELECT today_day()), which the planner evaluates once before the rows (an InitPlan),
-- and a function body once into a variable.
CREATE OR REPLACE FUNCTION today_day() RETURNS int
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT coalesce(CASE WHEN pg_has_role(session_user, 'tyr_clock', 'MEMBER') AND NOT pg_has_role(session_user, 'tyr_clock', 'USAGE')
                       THEN nullif(current_setting('tyr.today', true), '')::date END,
                  (now() AT TIME ZONE 'Etc/GMT-14')::date) - DATE '1970-01-01'
$$;

-- The UTC day of a timestamp (the day a source told us something), for an unknown end.
CREATE OR REPLACE FUNCTION utc_day(t timestamptz) RETURNS int
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT (t AT TIME ZONE 'UTC')::date - DATE '1970-01-01'      -- the proleptic Gregorian count civil_day() makes
$$;

-- The value rules a CHECK reads, declared once in @tyr/shared and emitted here by scripts/db-fields.mjs.
-- A picture is a Commons file, never the page about one, or a file we host (ADR-0043).
-- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/pictures: do not edit here
CREATE OR REPLACE FUNCTION is_picture_url(u text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT ((u ~ '^https://(commons\.wikimedia\.org|upload\.wikimedia\.org/wikipedia/commons)/' AND u !~* '^https://[^/]+/wiki/File(:|%3A)')
          OR (u ~ '^/images/[A-Za-z0-9._/-]+$' AND u !~ '(^|/)\.\.?(/|$)'))   -- no '.' or '..' segment leaves /images/
     AND lower(u) ~ '\.(jpg|jpeg|png|webp|gif|svg|tif|tiff|avif)(\?.*)?$'
$$;
-- END GENERATED
-- A held picture's credit: its author, its licence and the licence's link, the file's page, and whether the licence
-- asks for a credit at all, read from Commons where the picture is taken (ADR-0043), and nothing else. A place's, a
-- work's and a map node's picture carry one.
-- BEGIN GENERATED by scripts/db-fields.mjs from @tyr/shared/fields (picture credits): do not edit here
CREATE OR REPLACE FUNCTION is_picture_credit(c jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT jsonb_typeof(c) = 'object' AND c ?& ARRAY['author', 'license', 'licenseUrl', 'detailsUrl']
     AND c - ARRAY['author', 'license', 'licenseUrl', 'detailsUrl', 'attributionRequired'] = '{}'::jsonb
$$;
-- END GENERATED
-- The World Heritage list's typesetting defects mended (#1965, ADR-0147), over a text whose double quotes are straight
-- (untypeset of @tyr/shared/labels): a straight double quote that opens nothing goes, every run of them after a letter
-- before the first that opens (Southern Kamchatka" Regional Nature Park) and a last one after a letter at the very end
-- of a text holding an odd number of them, while one after a digit stays (Battery of 12" guns); a Latin ligature is
-- spelled out and the space the list put before it after a letter goes (Dionysian forti ﬁcations); a comma between
-- two letters gets one space after it (Shoal Tower,Kingston), a comma between digits none (Tombs No. 1,2,3). Read by
-- the gate's typography class (same_typography()), both to fold a text and to tell whether it holds a defect.
CREATE OR REPLACE FUNCTION untypeset(t text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(
           replace(replace(replace(replace(replace(replace(replace(
             regexp_replace(b.t, '([[:alpha:]]) +(?=\uFB00|\uFB01|\uFB02|\uFB03|\uFB04|\uFB05|\uFB06)', '\1', 'g'),
             U&'\FB00', 'ff'), U&'\FB01', 'fi'), U&'\FB02', 'fl'), U&'\FB03', 'ffi'), U&'\FB04', 'ffl'), U&'\FB05', 'st'), U&'\FB06', 'st'),
           '([[:alpha:]]),(?=[[:alpha:]])', '\1, ', 'g')
    FROM (SELECT CASE WHEN (length(u.t) - length(replace(u.t, '"', ''))) % 2 = 1 AND u.t ~ '[[:alpha:]]"$'
                      THEN left(u.t, -1) ELSE u.t END AS t
            FROM (SELECT replace(left(p.t, p.n), '"', '') || substr(p.t, p.n + 1) AS t
                    FROM (SELECT t, length(coalesce(substring(t FROM '^(?:[^"]|(?<=[[:alpha:]])"+)*'), '')) AS n) p) u) b
$$;

-- ADR-0139 d2, narrowed by ADR-0160 d2: whether a source's rewrite of a stored text changes only its typesetting, the
-- gate's typography class (sameTypography of @tyr/shared/labels; this is its one runtime). Both fold alike: canonically
-- composed, a trailing literal \t or \n escape dropped (the list once wrote Maltepe Tumulus\t at Pergamon), every
-- double quote, apostrophe and dash shape the plain one, the list's defects mended (untypeset()), runs of whitespace
-- one space and the ends trimmed; case and accents stay. One way only for the escape, the defects and the first
-- capital: a rewrite that drops an escape, mends a defect or gives a name's first letter its capital is the source's
-- correction and passes; one that adds an escape or a defect to a text clear of it, or lowercases a capital, is asked.
-- The capital is ADR-0160 d1's: after whatever punctuation opens the name, and never on a name whose first word carries
-- a capital of its own (al-Azhar Mosque, iSimangaliso Wetland Park) or whose first letter's capital is two letters
-- (ß, a ligature). Wieskirche restated with a trailing literal \n is asked; Place de la République over a stored place
-- de la République passes. NULL on either side is no rewrite.
CREATE OR REPLACE FUNCTION same_typography(stored text, incoming text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(stored <> incoming AND incoming !~ '\\[tn][[:space:]]*$'
                  AND NOT (bool_or(f.defective) FILTER (WHERE f.k = 'incoming') AND NOT bool_or(f.defective) FILTER (WHERE f.k = 'stored'))
                  AND min(f.fold) FILTER (WHERE f.k = 'incoming') IN (min(f.fold) FILTER (WHERE f.k = 'stored'),
                                                                     min(f.fold) FILTER (WHERE f.k = 'capital')), false)
    FROM (SELECT x.k, untypeset(x.q) <> x.q AS defective,
                 btrim(regexp_replace(untypeset(translate(regexp_replace(normalize(x.s, NFC), '([[:space:]]|\\[tn])+$', ''),
                                                          U&'\201C\201D\201E\201F\2033\00AB\00BB\2018\2019\201A\201B\02BC\2032\2010\2011\2012\2013\2014\2015\2212',
                                                          '"""""""''''''''''''-------')),
                                      '[[:space:]]+', ' ', 'g')) AS fold
            FROM (SELECT c.k, c.s, translate(c.s, U&'\201C\201D\201E\201F\2033\00AB\00BB', '"""""""') AS q
                    FROM (VALUES ('stored', stored), ('incoming', incoming),
                                 ('capital', CASE WHEN stored ~ '^[^[:alpha:][:digit:]]*[[:lower:]]'
                                                   AND stored !~ '^((?![[:space:]]|\u00A0|\u2007|\u202F).)*[[:upper:]]'
                                                   AND strpos(U&'\00DF\0149\01F0\0390\03B0\0587\1E96\1E97\1E98\1E99\1E9A\1F50\1F52\1F54\1F56\1F80\1F81\1F82\1F83\1F84\1F85\1F86\1F87\1F90\1F91\1F92\1F93\1F94\1F95\1F96\1F97\1FA0\1FA1\1FA2\1FA3\1FA4\1FA5\1FA6\1FA7\1FB2\1FB3\1FB4\1FB6\1FB7\1FC2\1FC3\1FC4\1FC6\1FC7\1FD2\1FD3\1FD6\1FD7\1FE2\1FE3\1FE4\1FE6\1FE7\1FF2\1FF3\1FF4\1FF6\1FF7\FB00\FB01\FB02\FB03\FB04\FB05\FB06\FB13\FB14\FB15\FB16\FB17',
                                                              substring(stored FROM '^[^[:alpha:][:digit:]]*(.)')) = 0
                                                  THEN substring(stored FROM '^[^[:alpha:][:digit:]]*')
                                                       || upper(substring(stored FROM '^[^[:alpha:][:digit:]]*(.)'))
                                                       || substring(stored FROM '^[^[:alpha:][:digit:]]*.(.*)$')
                                                  ELSE stored END)) c(k, s)) x) f
$$;


