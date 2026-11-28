-- suite-login.sql: the suite's login role, applied by every runner as the database's superuser once model.sql is
-- loaded, before smoke.sql runs logged in as tyr_suite. The suite states its day (tyr.today, today_day() in
-- schema/01-time.sql), which only a login holding tyr_clock without inheriting it may, and no superuser can; its
-- fixtures write as the database's owner would, so its sessions take a superuser role, tyr_suite_root, by default
-- (RESET ROLE returns to it), and it may take every role of the model a case takes. Roles are the cluster's, so a
-- second run finds them made.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_suite_root') THEN
    CREATE ROLE tyr_suite_root SUPERUSER NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tyr_suite') THEN
    CREATE ROLE tyr_suite LOGIN NOSUPERUSER;
  END IF;
END $$;
GRANT tyr_clock TO tyr_suite WITH INHERIT FALSE;
GRANT tyr_suite_root, tyr_app, tyr_settle, tyr_tiles TO tyr_suite;
ALTER ROLE tyr_suite SET role = 'tyr_suite_root';
