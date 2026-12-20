-- 340-not-in-worship-is-a-condition.sql
--
-- A place of worship not in worship is a condition of the place (#3254, ADR-0274), no longer one of
-- its named uses: each span held as a use not in worship (says used, what not-in-worship, #3133)
-- becomes a secular period with its days and whose word it is, on the places a curator answered and
-- on the views the runs reported. db/init/05-time.sql then refuses not-in-worship on a use, a check
-- the rows meet before the domain files are re-applied.
--
-- Re-runnable: a span once moved is no longer a use.

BEGIN;

-- The places. A curator's word on a span is their word on the condition, which their claim keeps
-- against a run, as it kept the uses. Curators is source 11, seeded under that id by migration 246.
UPDATE experiences e SET curated_fields = array_append(e.curated_fields, 'secular'), updated_at = NOW()
 WHERE NOT 'secular' = ANY(e.curated_fields)
   AND EXISTS (SELECT 1 FROM place_periods p
                WHERE p.experience_id = e.id AND p.kind_id IS NULL AND p.says = 'used' AND p.what = 'not-in-worship'
                  AND (p.decided_by IS NOT NULL OR p.source_id = 11));

-- Each list of a place that holds a span is numbered out of the way first, its conditions past its
-- uses, so no row meets another of the same number while the spans move.
UPDATE place_periods p SET ordinal = p.ordinal + CASE WHEN p.says = 'secular' THEN 2000 ELSE 1000 END, updated_at = clock_timestamp()
 WHERE p.kind_id IS NULL AND p.says IN ('used', 'secular')
   AND EXISTS (SELECT 1 FROM place_periods s
                WHERE s.experience_id = p.experience_id AND s.kind_id IS NULL AND s.says = 'used' AND s.what = 'not-in-worship');

-- A span the place already holds as a condition, to the same days (a curator's Not in worship row
-- beside the same span as a use), is not moved: the condition already says it, and a second row
-- of the same days is a list the shared rule refuses.
DELETE FROM place_periods u
 WHERE u.kind_id IS NULL AND u.says = 'used' AND u.what = 'not-in-worship'
   AND EXISTS (SELECT 1 FROM place_periods s
                WHERE s.experience_id = u.experience_id AND s.kind_id IS NULL AND s.says = 'secular'
                  AND (s.from_year, s.from_month, s.from_day, s.from_span, s.from_circa, s.ended,
                         s.until_year, s.until_month, s.until_day, s.until_span, s.until_circa)
                     IS NOT DISTINCT FROM
                        (u.from_year, u.from_month, u.from_day, u.from_span, u.from_circa, u.ended,
                         u.until_year, u.until_month, u.until_day, u.until_span, u.until_circa));

UPDATE place_periods SET says = 'secular', what = NULL, use_class = NULL, updated_at = clock_timestamp()
 WHERE kind_id IS NULL AND says = 'used' AND what = 'not-in-worship';

-- Then each is numbered from 1 again: the uses in the order they held, the conditions by their
-- starts (a start not known first, then by year and first day), as the writers order a list.
UPDATE place_periods p SET ordinal = n.ordinal, updated_at = clock_timestamp()
  FROM (SELECT id, row_number() OVER (PARTITION BY experience_id, says ORDER BY
                 CASE WHEN says = 'secular' THEN from_year IS NOT NULL END, CASE WHEN says = 'secular' THEN from_year END,
                 CASE WHEN says = 'secular' THEN from_first END, ordinal)::smallint AS ordinal
          FROM place_periods WHERE kind_id IS NULL AND says IN ('used', 'secular') AND ordinal > 1000) n
 WHERE p.id = n.id;

-- The views the runs reported, the same way. A view of the uses that changed is a new view: the
-- question about the old one, and a curator's no to it, are cleared, so the next run asks again
-- where it holds the new one back (writeRecordPeriods in backend/src/db/placePeriodsWriter.ts).
DELETE FROM record_period_questions q
 WHERE NOT q.of_membership AND q.says IN ('used', 'secular')
   AND EXISTS (SELECT 1 FROM record_periods r
                WHERE r.record_id = q.record_id AND NOT r.of_membership AND r.says = 'used' AND r.what = 'not-in-worship');

UPDATE record_periods r SET ordinal = r.ordinal + CASE WHEN r.says = 'secular' THEN 2000 ELSE 1000 END
 WHERE NOT r.of_membership AND r.says IN ('used', 'secular')
   AND EXISTS (SELECT 1 FROM record_periods s
                WHERE s.record_id = r.record_id AND NOT s.of_membership AND s.says = 'used' AND s.what = 'not-in-worship');

DELETE FROM record_periods u
 WHERE NOT u.of_membership AND u.says = 'used' AND u.what = 'not-in-worship'
   AND EXISTS (SELECT 1 FROM record_periods s
                WHERE s.record_id = u.record_id AND NOT s.of_membership AND s.says = 'secular'
                  AND (s.from_year, s.from_month, s.from_day, s.from_span, s.from_circa, s.ended,
                         s.until_year, s.until_month, s.until_day, s.until_span, s.until_circa)
                     IS NOT DISTINCT FROM
                        (u.from_year, u.from_month, u.from_day, u.from_span, u.from_circa, u.ended,
                         u.until_year, u.until_month, u.until_day, u.until_span, u.until_circa));

UPDATE record_periods SET says = 'secular', what = NULL, use_class = NULL
 WHERE NOT of_membership AND says = 'used' AND what = 'not-in-worship';

UPDATE record_periods r SET ordinal = n.ordinal
  FROM (SELECT record_id, says, ordinal AS was,
               row_number() OVER (PARTITION BY record_id, says ORDER BY
                 CASE WHEN says = 'secular' THEN from_year IS NOT NULL END, CASE WHEN says = 'secular' THEN from_year END,
                 CASE WHEN says = 'secular' THEN from_first END, ordinal)::smallint AS ordinal
          FROM record_periods WHERE NOT of_membership AND says IN ('used', 'secular') AND ordinal > 1000) n
 WHERE r.record_id = n.record_id AND NOT r.of_membership AND r.says = n.says AND r.ordinal = n.was;

COMMIT;
