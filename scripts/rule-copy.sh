#!/usr/bin/env bash
# A branch's copy of the database, on which a changed rule is run before it merges (#3459, ADR-0308).
#
#   scripts/rule-copy.sh status
#       the base and the copies that stand, with when each was made
#   scripts/rule-copy.sh make <name>
#       clone the base as track_regions_copy_<name>, with none of this checkout's migrations. A base
#       without a dump's copy the runs read, as after a crash of the database, is refused
#   scripts/rule-copy.sh migrate <name>
#       apply this checkout's migrations to the copy. The state before is read first, or what a migration
#       did to the lists is in both states and shows in neither
#   scripts/rule-copy.sh run <name> [--with-models] <source id>...
#       migrate the copy, then run the sources on it with this checkout's code, as the admin panel runs them, each with
#       its pass and its after-steps. The language models are not asked: what they answered before is
#       in the copy. --with-models asks them, which costs money
#   scripts/rule-copy.sh state <name> <file>
#       keep what the copy holds of the lists (scripts/catalogue-coverage.sh state)
#   scripts/rule-copy.sh drop <name>
#
# The stand's keeper alone, while the backend, the dump worker and martin are stopped:
#   scripts/rule-copy.sh base         make track_regions_base from the active database
#   scripts/rule-copy.sh drop-base    drop it, before the next dump build
#
# A copy shares its blocks with the base (PostgreSQL's file_copy_method = clone, on a file system
# that can), so it takes seconds and no more disk than what is written to it. Where the file system
# cannot, PostgreSQL refuses and nothing is copied: a whole copy would not fit beside the stand's.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"

BASE=track_regions_base
COPY_PREFIX=track_regions_copy_

die() {
    echo -e "${RED}$*${NC}" >&2
    exit 1
}

usage() {
    echo "Usage: scripts/rule-copy.sh status | make <name> | migrate <name> | run <name> [--with-models] <source id>... | state <name> <file> | drop <name> | base | drop-base" >&2
    exit 2
}

# The database a branch's copy stands in. The name goes into SQL as an identifier, so it is held to
# letters that need no quoting.
copy_of() {
    [[ "$1" =~ ^[a-z0-9_]{1,40}$ ]] || die "A copy's name is small letters, digits and underscores, e.g. 3365: $1"
    echo "$COPY_PREFIX$1"
}

# Clone <template> as <name>. PostgreSQL clones a template nobody else is connected to, and says who
# is where somebody is.
clone() {
    local template="$1" name="$2" others
    db_exists "$template" || die "$template does not stand: the stand's keeper makes it (scripts/rule-copy.sh base)."
    if db_exists "$name"; then die "$name stands already: drop it first."; fi
    others="$(db_psql_admin -tAc "SELECT string_agg(DISTINCT COALESCE(NULLIF(application_name, ''), backend_type), ', ') FROM pg_stat_activity WHERE datname = '$template'")"
    [[ -z "$others" ]] || die "$template is in use by: $others. It can be copied only while nobody is connected to it."
    db_psql_admin -v ON_ERROR_STOP=1 -q \
        -c "SET file_copy_method = 'clone'" \
        -c "SET statement_timeout = '5min'" \
        -c "CREATE DATABASE $name TEMPLATE $template STRATEGY file_copy" \
        -c "COMMENT ON DATABASE $name IS 'Copied from $template at $(date -u +%Y-%m-%dT%H:%MZ)'"
    MADE="$name"
    # What ALTER DATABASE set on the template (the search path, jit) is not copied with it. A search
    # path is a list of names, every other value one literal.
    db_psql_admin -tAc "SELECT format('ALTER DATABASE $name SET %I = %s;', split_part(setting, '=', 1),
                                      CASE WHEN starts_with(setting, 'search_path=') THEN substr(setting, 13) ELSE quote_literal(substr(setting, strpos(setting, '=') + 1)) END)
                          FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase, unnest(s.setconfig) AS setting
                         WHERE d.datname = '$template' AND s.setrole = 0" \
        | db_psql_admin -v ON_ERROR_STOP=1 -q
    echo "$name stands"
}

# Drop a database this script made, and no other.
drop() {
    local name="$1"
    [[ "$name" == "$BASE" || "$name" == "$COPY_PREFIX"* ]] || die "$name is not a copy."
    db_psql_admin -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $name"
    echo "$name is gone"
}

# Bring a branch's copy to this checkout's schema.
migrate() {
    "$SCRIPT_DIR/db-migrate.sh" apply --database "$1"
}

# The database this invocation has cloned: what a failure after that takes away again, and nothing else.
MADE=""

COMMAND="${1:-}"
shift || true
load_env
export DB_HOST DB_PORT DB_USER DB_PASSWORD

case "$COMMAND" in
    status)
        db_psql_admin -c "SELECT datname AS database, shobj_description(oid, 'pg_database') AS made FROM pg_database WHERE datname = '$BASE' OR starts_with(datname, '$COPY_PREFIX') ORDER BY datname"
        ;;
    make)
        [[ $# -eq 1 ]] || usage
        name="$(copy_of "$1")"
        # A copy half made is of no use, and holds back every dump build while it stands.
        trap '[[ -z "$MADE" ]] || drop "$MADE"' EXIT
        clone "$BASE" "$name"
        DB_NAME="$name" npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:run-on-copy -- --check
        trap - EXIT
        ;;
    migrate)
        [[ $# -eq 1 ]] || usage
        name="$(copy_of "$1")"
        migrate "$name"
        ;;
    run)
        [[ $# -ge 2 ]] || usage
        name="$(copy_of "$1")"
        shift
        migrate "$name"
        export DB_NAME="$name"
        if [[ "$1" == "--with-models" ]]; then shift; else unset ANTHROPIC_API_KEY OPENAI_API_KEY JEV_API_KEY; fi
        # The files kept between dry runs are the stand's.
        unset DUMPS_DIR
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:run-on-copy -- "$@"
        ;;
    state)
        [[ $# -eq 2 ]] || usage
        name="$(copy_of "$1")"
        exec "$SCRIPT_DIR/catalogue-coverage.sh" state "$2" --database "$name"
        ;;
    drop)
        [[ $# -eq 1 ]] || usage
        name="$(copy_of "$1")"
        drop "$name"
        ;;
    base)
        [[ $# -eq 0 ]] || usage
        clone "$(get_active_db)" "$BASE"
        ;;
    drop-base)
        [[ $# -eq 0 ]] || usage
        drop "$BASE"
        ;;
    *)
        usage
        ;;
esac
