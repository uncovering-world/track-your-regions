-- 338-a-tunnel-ridden-through-is-a-visit.sql
--
-- Jev's reading of what a visitor finds at a place now counts a bridge or tunnel a traveller
-- crosses or rides through as a visit, and reads as nothing to see only a tunnel no traveller
-- passes through: one for water, service or spying, or one never finished (#3166, the
-- maintainer's decision of 2026-12-20). The old wording read every tunnel "seen only from
-- inside" as nothing to see: on the development catalogue on 2026-12-20, 62 of the 105 open
-- questions read nothing were tunnels, the Lotschberg Base Tunnel among them.
--
-- The open questions read nothing are taken back, unanswered, so each kind's next run reads the
-- place again with the new question and asks what it asks now. Re-asked with the stored places
-- and leads, the new wording asks 7 of the 62 tunnels again and 30 of the 41 other places. An
-- answered question, and an open one of another reading, stays.
--
-- Re-runnable: a second run finds no open question read nothing that the first left.

BEGIN;

DELETE FROM experience_visit_questions WHERE answer IS NULL AND reading = 'nothing';

COMMIT;
