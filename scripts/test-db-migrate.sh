#!/usr/bin/env bash
# =============================================================================
# Tests for the migration runner (scripts/db-migrate.sh)
# =============================================================================
# Drives the runner against a throwaway database and a handful of fixture
# migrations written for the occasion -- including one written to fail, because
# the case this ledger exists for is the one where a migration does not finish
# and must not be recorded as though it had (#435, ADR-0041).
#
# Needs a running Postgres (npm run db:up), and a host psql for its own setup --
# it builds throwaway databases from the canonical schema by path. The runner
# under test needs neither: it falls back to the db container. So this is a
# local gate rather than a CI one, like the E2E smoke lane.
#
#   npm run test:db-migrate
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Colors and the psql wrappers, so these tests reach the same server the runner
# under test reaches.
# shellcheck source=scripts/lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"

RUNNER="$SCRIPT_DIR/db-migrate.sh"
TEST_DB="tyr_migrate_test_$$"
FIXTURES=""
DOMAIN=""
FAILURES=0
CHECKS=0

load_env

# Take the fixtures and the throwaway database away, however the run ends.
cleanup() {
    if [[ -n "$FIXTURES" && -d "$FIXTURES" ]]; then
        rm -rf "$FIXTURES"
    fi
    if [[ -n "$DOMAIN" && -d "$DOMAIN" ]]; then
        rm -rf "$DOMAIN"
    fi
    psql_admin -q -c "DROP DATABASE IF EXISTS \"$TEST_DB\"" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# Record a check that held.
pass() {
    CHECKS=$((CHECKS + 1))
    echo -e "  ${GREEN}ok${NC}   $1"
}

# Record a check that did not, with what was expected where that helps.
fail() {
    CHECKS=$((CHECKS + 1))
    FAILURES=$((FAILURES + 1))
    echo -e "  ${RED}FAIL${NC} $1"
    [[ $# -gt 1 ]] && echo "       $2"
}

# Assert two values are the same.
check_eq() {
    local expected="$1" actual="$2" what="$3"
    if [[ "$expected" == "$actual" ]]; then
        pass "$what"
    else
        fail "$what" "expected [$expected], got [$actual]"
    fi
}

# Assert some output says a particular thing.
check_contains() {
    local haystack="$1" needle="$2" what="$3"
    if [[ "$haystack" == *"$needle"* ]]; then
        pass "$what"
    else
        fail "$what" "[$needle] is not in the output"
    fi
}

# The runner, over the fixtures and the fixture domain files, against the test
# database. Never fails the script itself: every case here asserts on the exit
# code it gets back.
run_migrate() {
    DB_MIGRATIONS_DIR="$FIXTURES" DB_INIT_DIR="$DOMAIN" "$RUNNER" "$@" --database "$TEST_DB" 2>&1
}

# A fresh test database, built from every schema file of db/init/ in name
# order, as db:create and a fresh container build one (ADR-0227).
build_test_db() {
    local schema_file
    psql_admin -q -c "DROP DATABASE IF EXISTS \"$TEST_DB\"" > /dev/null
    psql_admin -q -c "CREATE DATABASE \"$TEST_DB\"" > /dev/null
    for schema_file in "$PROJECT_ROOT"/db/init/*.sql; do
        psql_cmd -d "$TEST_DB" -q -v ON_ERROR_STOP=1 -f "$schema_file" > /dev/null
    done
}

# One scalar out of the test database, whitespace stripped.
q() {
    psql_cmd -d "$TEST_DB" -tAc "$1" | tr -d '[:space:]'
}

# =============================================================================
# Fixtures
# =============================================================================

# Three migrations that each create a table, in a directory of their own, and
# an empty directory for the domain files a case writes.
write_fixtures() {
    FIXTURES="$(mktemp -d)"
    if [[ -z "$DOMAIN" ]]; then
        DOMAIN="$(mktemp -d)"
    fi

    cat > "$FIXTURES/001-first-table.sql" <<'SQL'
BEGIN;
CREATE TABLE IF NOT EXISTS migrate_test_first (id INTEGER PRIMARY KEY);
COMMIT;
SQL

    cat > "$FIXTURES/002-second-table.sql" <<'SQL'
BEGIN;
CREATE TABLE IF NOT EXISTS migrate_test_second (id INTEGER PRIMARY KEY);
COMMIT;
SQL

    cat > "$FIXTURES/003-third-table.sql" <<'SQL'
BEGIN;
CREATE TABLE IF NOT EXISTS migrate_test_third (id INTEGER PRIMARY KEY);
COMMIT;
SQL
}

# A migration that aborts on purpose, in the shape 006 uses: it decides the
# database is not in a state it can work on and raises. Numbered 002 so there
# is a later file to leave unattempted.
write_failing_second() {
    cat > "$FIXTURES/002-second-table.sql" <<'SQL'
BEGIN;
CREATE TABLE IF NOT EXISTS migrate_test_second (id INTEGER PRIMARY KEY);
DO $$ BEGIN
    RAISE EXCEPTION 'refusing to run: this database is not in the expected state';
END $$;
COMMIT;
SQL
}

# =============================================================================
# The test database
# =============================================================================

echo -e "${BLUE}Migration runner tests${NC}"
echo ""

if ! psql_admin -tAc "SELECT 1" > /dev/null 2>&1; then
    echo -e "${RED}Cannot reach Postgres at $DB_HOST:$DB_PORT. Start it with 'npm run db:up'.${NC}" >&2
    exit 1
fi

echo -e "${BLUE}Building $TEST_DB from the schema files of db/init/...${NC}"
build_test_db
write_fixtures
echo ""

# =============================================================================
# Cases
# =============================================================================

echo "the ledger comes from the canonical schema"
check_eq "t" "$(q "SELECT to_regclass('public.schema_migrations') IS NOT NULL")" \
    "01-schema.sql creates schema_migrations"
check_eq "0" "$(q "SELECT count(*) FROM schema_migrations")" \
    "a database built from it records nothing yet"

echo ""
echo "status names what is pending"
out="$(run_migrate status)" || true
check_contains "$out" "pending: 3" "three fixture migrations are pending"
check_contains "$out" "001-first-table.sql" "and they are listed by name"

echo ""
echo "an empty ledger on a schema that already has what the files create is refused"
# The shape a fresh build is in when it skips setup.sh (#2073): built from the
# canonical schema, which already creates every table the migrations do, and
# holding no row yet -- so replaying them would take hours for nothing.
cat > "$FIXTURES/004-a-canonical-table.sql" <<'SQL'
BEGIN;
CREATE TABLE IF NOT EXISTS curator_assignments (id INTEGER PRIMARY KEY);
COMMIT;
SQL
if out="$(run_migrate apply < /dev/null)"; then
    fail "apply refuses an empty ledger over a schema past the files" "it exited 0"
else
    check_contains "$out" "has no ledger entries at all" "apply refuses an empty ledger over a schema past the files"
    check_contains "$out" "npm run db:baseline" "and it names the answer"
fi
check_eq "0" "$(q "SELECT count(*) FROM schema_migrations")" "nothing was recorded"
check_eq "f" "$(q "SELECT to_regclass('public.migrate_test_first') IS NOT NULL")" "and nothing was applied"
rm "$FIXTURES/004-a-canonical-table.sql"

echo ""
echo "apply runs them in order and records each one"
out="$(run_migrate apply)" || fail "apply exits 0" "$out"
check_eq "3" "$(q "SELECT count(*) FROM schema_migrations")" "three rows recorded"
check_eq "3" "$(q "SELECT count(*) FROM schema_migrations WHERE ran")" "recorded as run, not baselined"
check_eq "t" "$(q "SELECT to_regclass('public.migrate_test_third') IS NOT NULL")" "the last migration took effect"
check_eq "64" "$(q "SELECT length(checksum) FROM schema_migrations WHERE filename = '001-first-table.sql'")" \
    "the checksum is a SHA-256"

echo ""
echo "a second run is inert"
out="$(run_migrate apply)" || fail "a second apply exits 0" "$out"
check_contains "$out" "Nothing pending" "it says there is nothing to do"
check_eq "3" "$(q "SELECT count(*) FROM schema_migrations")" "and records nothing further"

echo ""
echo "apply re-applies the domain files of db/init/ after the pending migrations"
# A slice's shape (ADR-0227): the old table of the area, under a name the new
# domain file reuses; the slice's migration drops it, and the re-apply after
# the migration creates the new one. The legacy file is never re-applied, so a
# 01-schema.sql among the domain files that would fail proves it is skipped.
psql_cmd -d "$TEST_DB" -q -c "CREATE TABLE domain_test_things (id INTEGER, old_shape TEXT)" > /dev/null
cat > "$FIXTURES/004-drop-old-things.sql" <<'SQL'
BEGIN;
DROP TABLE IF EXISTS domain_test_things;
COMMIT;
SQL
cat > "$DOMAIN/10-things.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS domain_test_things (id INTEGER PRIMARY KEY, new_shape TEXT);
SQL
echo "SELECT 1 / 0;" > "$DOMAIN/01-schema.sql"
out="$(run_migrate apply)" || fail "apply with a domain file exits 0" "$out"
check_contains "$out" "re-applying 10-things.sql" "it re-applies the domain file"
check_eq "t" "$(q "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'domain_test_things' AND column_name = 'new_shape')")" \
    "the migration's drop ran first, so the re-apply created the new shape"
check_eq "f" "$(q "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'domain_test_things' AND column_name = 'old_shape')")" \
    "and the old shape is gone"
if [[ "$out" == *"re-applying 01-schema.sql"* ]]; then
    fail "the legacy schema is not re-applied" "$out"
else
    pass "the legacy schema is not re-applied"
fi
out="$(run_migrate apply)" || fail "a second apply with a domain file exits 0" "$out"
check_contains "$out" "Nothing pending" "with nothing pending"
check_contains "$out" "re-applying 10-things.sql" "the domain file is re-applied all the same"

cat > "$DOMAIN/20-broken.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS domain_test_broken (id INTEGER);
SELECT 1 / 0;
SQL
if out="$(run_migrate apply)"; then
    fail "apply exits non-zero when a domain file fails" "it exited 0"
else
    check_contains "$out" "20-broken.sql failed to re-apply" "apply exits non-zero when a domain file fails"
fi
check_eq "f" "$(q "SELECT to_regclass('public.domain_test_broken') IS NOT NULL")" \
    "and its transaction was rolled back"
rm "$DOMAIN/20-broken.sql"

echo ""
echo "a domain file that loses a lock race is retried, and nothing else is"
# A backend left running during the migrate can deadlock with a re-apply
# (#2923). Each file counts its own tries on a sequence, which a rolled-back
# transaction does not take back, and the first raises what Postgres raises on
# the losing side of a deadlock.
psql_cmd -d "$TEST_DB" -q -c "CREATE SEQUENCE domain_test_deadlock_tries; CREATE SEQUENCE domain_test_locked_tries; CREATE SEQUENCE domain_test_syntax_tries; CREATE SEQUENCE domain_test_lost_tries" > /dev/null
cat > "$DOMAIN/30-deadlocks-once.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS domain_test_after_deadlock (id INTEGER);
DO $$ BEGIN
    IF nextval('domain_test_deadlock_tries') = 1 THEN
        RAISE EXCEPTION 'deadlock detected' USING ERRCODE = 'deadlock_detected';
    END IF;
END $$;
SQL
out="$(run_migrate apply)" || fail "a domain file that deadlocks once is re-applied on its second try" "$out"
check_contains "$out" "30-deadlocks-once.sql deadlocked with another session (40P01) and was rolled back; retrying in 2 s, attempt 2 of 3" \
    "the retry is printed, naming the file, the pause and the try"
check_eq "2" "$(q "SELECT last_value FROM domain_test_deadlock_tries")" "it was tried twice"
check_eq "t" "$(q "SELECT to_regclass('public.domain_test_after_deadlock') IS NOT NULL")" \
    "and its second try committed"

# A lock timeout every time: the tries are bounded, and the run then stops.
cat > "$DOMAIN/40-always-locked.sql" <<'SQL'
DO $$ BEGIN
    PERFORM nextval('domain_test_locked_tries');
    RAISE EXCEPTION 'canceling statement due to lock timeout' USING ERRCODE = 'lock_not_available';
END $$;
SQL
if out="$(run_migrate apply)"; then
    fail "a domain file that keeps timing out on a lock stops the run" "it exited 0"
else
    check_contains "$out" "40-always-locked.sql failed to re-apply (55P03) on attempt 3" \
        "a domain file that keeps timing out on a lock stops the run after three tries"
fi
check_contains "$out" "40-always-locked.sql timed out waiting for a lock (55P03) and was rolled back; retrying in 2 s, attempt 2 of 3" \
    "a lock timeout is retried too"
check_contains "$out" "40-always-locked.sql timed out waiting for a lock (55P03) and was rolled back; retrying in 4 s, attempt 3 of 3" \
    "and the pause doubles before each retry after the first"
check_eq "3" "$(q "SELECT last_value FROM domain_test_locked_tries")" "it was tried three times, no more"
rm "$DOMAIN/40-always-locked.sql"

cat > "$DOMAIN/50-syntax-error.sql" <<'SQL'
SELECT nextval('domain_test_syntax_tries');
SELEC 1;
SQL
if out="$(run_migrate apply)"; then
    fail "a domain file with a syntax error stops the run" "it exited 0"
else
    check_contains "$out" "50-syntax-error.sql failed to re-apply (42601) on attempt 1" \
        "a domain file with a syntax error stops the run on its first try"
fi
if [[ "$out" == *"retrying"* ]]; then
    fail "a syntax error is never retried" "$out"
else
    pass "a syntax error is never retried"
fi
check_eq "1" "$(q "SELECT last_value FROM domain_test_syntax_tries")" "it was tried once"
rm "$DOMAIN/50-syntax-error.sql"

# A run that stops on a message with no code, as a lost connection does, is
# not named by a notice printed before it, even one under a race's code: psql
# is killed after the notice, so nothing coded follows it.
cat > "$DOMAIN/60-lost-connection.sql" <<'SQL'
DO $$ BEGIN
    PERFORM nextval('domain_test_lost_tries');
    RAISE NOTICE 'not a deadlock' USING ERRCODE = 'deadlock_detected';
END $$;
\! kill -9 $PPID
SQL
if out="$(run_migrate apply)"; then
    fail "a domain file whose connection is lost stops the run" "it exited 0"
else
    check_contains "$out" "60-lost-connection.sql failed to re-apply on attempt 1" \
        "a domain file whose connection is lost stops the run, with no code named"
fi
if [[ "$out" == *"retrying"* ]]; then
    fail "a lost connection is not retried on a notice's code" "$out"
else
    pass "a lost connection is not retried on a notice's code"
fi
check_eq "1" "$(q "SELECT last_value FROM domain_test_lost_tries")" "it was tried once"
rm "$FIXTURES/004-drop-old-things.sql" "$DOMAIN/10-things.sql" "$DOMAIN/30-deadlocks-once.sql" \
    "$DOMAIN/60-lost-connection.sql" "$DOMAIN/01-schema.sql"

echo ""
echo "a domain file waits for the pairing drain's batch instead of racing it"
# The cycle #2995 met on 09-placement.sql, on real locks: a drain's batch holds
# the pairing key (backend/src/db/locks.ts, PAIRING_LOCK) and has read
# source_records, whose triggers the file drops and re-creates; once the
# re-apply waits on something, the batch reads whole_leaves, whose triggers the
# file drops earlier. A re-apply that took whole_leaves first would wait on the
# batch while the batch waits on it. One that takes the key waits before it
# takes anything, and the batch commits.
cp "$PROJECT_ROOT/db/init/09-placement.sql" "$DOMAIN/"
# The key read as the runner reads it, so the stand-in batch takes the drain's
# key whatever its number.
PAIRING_KEY="$(sed -nE 's/^export const PAIRING_LOCK = ([0-9]+);$/\1/p' "$PROJECT_ROOT/backend/src/db/locks.ts")"
if [[ "$PAIRING_KEY" =~ ^[0-9]+$ ]]; then
    pass "the drain's key is read from backend/src/db/locks.ts"
else
    fail "the drain's key is read from backend/src/db/locks.ts" "read [$PAIRING_KEY]"
fi
BATCH_OUT="$FIXTURES/batch.out"
psql_cmd -d "$TEST_DB" -qtA -v ON_ERROR_STOP=1 -v key="$PAIRING_KEY" > "$BATCH_OUT" 2>&1 <<'SQL' &
BEGIN;
SELECT pg_advisory_xact_lock(:key, 0);
SELECT count(*) > 0 FROM source_records;
DO $$ BEGIN
    FOR i IN 1..600 LOOP
        EXIT WHEN EXISTS (SELECT 1 FROM pg_locks l
                           WHERE l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
                             AND NOT l.granted AND l.pid <> pg_backend_pid());
        PERFORM pg_sleep(0.05);
    END LOOP;
END $$;
SELECT 'waited on: ' || string_agg(l.locktype || coalesce(':' || l.classid || ':' || l.objid, ''), ',')
  FROM pg_locks l
 WHERE l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
   AND NOT l.granted AND l.pid <> pg_backend_pid();
CREATE TEMP TABLE found ON COMMIT DROP AS SELECT * FROM whole_leaves;
COMMIT;
SQL
batch_pid=$!
for _ in $(seq 1 100); do
    [[ "$(q "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = $PAIRING_KEY AND objid = 0 AND granted")" == "1" ]] && break
    sleep 0.1
done
out="$(run_migrate apply)" || fail "the re-apply succeeds once the batch has committed" "$out"
batch_state=0
wait "$batch_pid" || batch_state=$?
check_eq "0" "$batch_state" "the batch committed, and was not the one rolled back"
check_contains "$(cat "$BATCH_OUT")" "waited on: advisory:$PAIRING_KEY:0" \
    "the re-apply waited on the drain's key while the batch held it"
if [[ "$out" == *"retrying"* ]]; then
    fail "the re-apply never deadlocked with the batch" "$out"
else
    pass "the re-apply never deadlocked with the batch"
fi
check_contains "$out" "Re-applied 1 domain file(s)" "and 09-placement.sql was re-applied"
rm "$BATCH_OUT" "$DOMAIN/09-placement.sql"

echo ""
echo "a migration that fails is not recorded"
# Rebuild the database so 002 is pending again, this time in its failing shape.
build_test_db
write_failing_second

if out="$(run_migrate apply)"; then
    fail "apply exits non-zero when a migration fails" "it exited 0"
else
    pass "apply exits non-zero when a migration fails"
fi
check_contains "$out" "is NOT recorded as applied" "it says the migration was not recorded"
check_eq "1" "$(q "SELECT count(*) FROM schema_migrations")" "only the migration before it is recorded"
check_eq "0" "$(q "SELECT count(*) FROM schema_migrations WHERE filename = '002-second-table.sql'")" \
    "the failed migration has no ledger row"
check_eq "f" "$(q "SELECT to_regclass('public.migrate_test_third') IS NOT NULL")" \
    "the migration after it was not attempted"
check_contains "$out" "1 later migration(s) were not attempted" "and it says so"

echo ""
echo "baseline records without running"
write_fixtures
out="$(run_migrate baseline --through 002)" || fail "baseline exits 0" "$out"
check_eq "2" "$(q "SELECT count(*) FROM schema_migrations")" "--through 002 stops at 002"
check_eq "1" "$(q "SELECT count(*) FROM schema_migrations WHERE NOT ran")" \
    "the baselined row is marked as not run here"
check_eq "f" "$(q "SELECT to_regclass('public.migrate_test_third') IS NOT NULL")" \
    "003 was neither run nor recorded"
out="$(run_migrate status)" || true
check_contains "$out" "pending: 1" "status still reports 003 as pending"

echo ""
echo "a file edited after it was recorded is reported"
echo "-- a later edit" >> "$FIXTURES/001-first-table.sql"
out="$(run_migrate status)" || true
check_contains "$out" "edited since it was recorded" "status reports the drift"
check_contains "$out" "001-first-table.sql" "and names the file"

echo ""
echo "a checksum that cannot be taken stops the run"
# Root reads a file whatever its mode, so there is no way to make the checksum
# fail for it; the case is skipped rather than passed on a run that never
# exercised it.
if [[ $EUID -eq 0 ]]; then
    echo "  skip  running as root: a mode of 000 would still be readable"
else
    chmod 000 "$FIXTURES/001-first-table.sql"
    if out="$(run_migrate status)"; then
        fail "status stops rather than calling it drift" "it exited 0"
    else
        check_contains "$out" "Could not checksum" "status stops rather than calling it drift"
    fi
    chmod 644 "$FIXTURES/001-first-table.sql"

    chmod 000 "$FIXTURES/003-third-table.sql"
    if out="$(run_migrate baseline)"; then
        fail "baseline stops rather than recording an empty checksum" "it exited 0"
    else
        check_contains "$out" "Could not checksum" "baseline stops rather than recording an empty checksum"
    fi
    chmod 644 "$FIXTURES/003-third-table.sql"
    check_eq "2" "$(q "SELECT count(*) FROM schema_migrations")" "and nothing was recorded"
    check_eq "0" "$(q "SELECT count(*) FROM schema_migrations WHERE checksum !~ '^[0-9a-f]{64}\$'")" \
        "every recorded checksum is a SHA-256"
fi

echo ""
echo "an empty ledger on a database that holds a catalogue is refused, not applied"
# The shape a Compose-provisioned database is in after a first import: built
# from the canonical schema, so it already carries what the migrations do, and
# now holding rows that 015 would delete by volume.
psql_cmd -d "$TEST_DB" -q -c "DELETE FROM schema_migrations" > /dev/null
psql_cmd -d "$TEST_DB" -q -c "
    INSERT INTO experiences (name, location)
    VALUES ('migrate-test-1', ST_SetSRID(ST_MakePoint(11.2553, 43.7678), 4326))" > /dev/null
if out="$(run_migrate apply < /dev/null)"; then
    fail "apply refuses a database with an empty ledger and a catalogue" "it exited 0"
else
    check_contains "$out" "has no ledger entries at all" "apply refuses a database with an empty ledger and a catalogue"
    check_contains "$out" "npm run db:baseline" "and it names the answer"
fi
out="$(run_migrate status)" || true
check_contains "$out" "Record what it already has" "status advises baseline, never migrate, on an empty ledger"
psql_cmd -d "$TEST_DB" -q -c "DELETE FROM experiences WHERE name = 'migrate-test-1'" > /dev/null

echo ""
echo "--only-if-empty leaves a database that has already spoken alone"
out="$(run_migrate baseline --through 001)" || fail "baseline --through 001 exits 0" "$out"
check_eq "1" "$(q "SELECT count(*) FROM schema_migrations")" "one migration recorded"
out="$(run_migrate baseline --only-if-empty)" || fail "--only-if-empty exits 0" "$out"
check_contains "$out" "leaving it alone" "it declines to add to a ledger that is not empty"
check_eq "1" "$(q "SELECT count(*) FROM schema_migrations")" "and records nothing further"
psql_cmd -d "$TEST_DB" -q -c "DELETE FROM schema_migrations" > /dev/null
out="$(run_migrate baseline --only-if-empty)" || fail "--only-if-empty on an empty ledger exits 0" "$out"
check_eq "3" "$(q "SELECT count(*) FROM schema_migrations")" "on an empty ledger it records every pending file"
if out="$(run_migrate apply --only-if-empty)"; then
    fail "--only-if-empty on apply is refused, not ignored" "it exited 0"
else
    check_contains "$out" "--only-if-empty applies to baseline" "--only-if-empty on apply is refused, not ignored"
fi

echo ""
echo "the runner refuses what it cannot order"
mv "$FIXTURES/003-third-table.sql" "$FIXTURES/3-third-table.sql"
if out="$(run_migrate status)"; then
    fail "a name outside NNN-slug.sql is refused" "it exited 0"
else
    check_contains "$out" "does not fit NNN-slug.sql" "a name outside NNN-slug.sql is refused"
fi
mv "$FIXTURES/3-third-table.sql" "$FIXTURES/003-third-table.sql"

cp "$FIXTURES/003-third-table.sql" "$FIXTURES/003-third-table-again.sql"
if out="$(run_migrate status)"; then
    fail "two migrations sharing a number are refused" "it exited 0"
else
    check_contains "$out" "share the number 003" "two migrations sharing a number are refused"
fi
rm "$FIXTURES/003-third-table-again.sql"

if out="$(run_migrate apply --through 002)"; then
    fail "--through on apply is refused, not ignored" "it exited 0"
else
    check_contains "$out" "--through applies to baseline" "--through on apply is refused, not ignored"
fi

if out="$(run_migrate baseline --through 2)"; then
    fail "--through takes a three-digit number" "it exited 0"
else
    check_contains "$out" "three-digit migration number" "--through takes a three-digit number"
fi

echo ""
echo "the runner refuses a database it cannot record against"
psql_cmd -d "$TEST_DB" -q -c "DROP TABLE schema_migrations" > /dev/null
if out="$(run_migrate status)"; then
    fail "a database without the ledger is refused" "it exited 0"
else
    check_contains "$out" "has no schema_migrations table" "a database without the ledger is refused"
    check_contains "$out" "01-schema.sql" "and it says how to get one"
fi

if out="$(DB_MIGRATIONS_DIR="$FIXTURES" "$RUNNER" status --database "no_such_database_here" 2>&1)"; then
    fail "a database that does not exist is refused" "it exited 0"
else
    check_contains "$out" "does not exist" "a database that does not exist is refused"
fi

# The name reaches a SQL string in db_exists, so it is held to the shape of an
# unquoted identifier before it gets there.
if out="$(DB_MIGRATIONS_DIR="$FIXTURES" "$RUNNER" status --database "x'; DROP DATABASE y; --" 2>&1)"; then
    fail "a name that is not an identifier is refused" "it exited 0"
else
    check_contains "$out" "Not a database name" "a name that is not an identifier is refused"
fi

# =============================================================================
# Result
# =============================================================================

echo ""
if [[ $FAILURES -eq 0 ]]; then
    echo -e "${GREEN}All $CHECKS checks passed.${NC}"
else
    echo -e "${RED}$FAILURES of $CHECKS checks failed.${NC}"
    exit 1
fi
