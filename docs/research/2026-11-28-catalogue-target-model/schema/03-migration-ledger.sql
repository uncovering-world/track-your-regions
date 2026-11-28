-- =============================================================================================
-- 3. The migration ledger (ADR-0041; #2132's baseline)
-- =============================================================================================
-- Which files of db/migrations/ this database has been through, written by scripts/db-migrate.sh and by nothing
-- else; kept as origin/main's db/init/01-schema.sql states it. ran = false records a file asserted applied without
-- running it here. A database built from this file starts at the baseline: the one row below says that every
-- migration folded into this schema is carried, so db:migrate applies only the files after it and
-- db:migrate:status reads the folded ones as carried. #2132 names the folded range and the row's checksum.
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   TEXT PRIMARY KEY,
    checksum   TEXT NOT NULL,
    ran        BOOLEAN NOT NULL DEFAULT TRUE,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations (filename, checksum, ran) VALUES ('baseline', 'catalogue-model-2634', false)
ON CONFLICT (filename) DO NOTHING;

