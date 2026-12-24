#!/usr/bin/env bash
# =============================================================================
# Database Management CLI for Track Your Regions
# =============================================================================
# Usage: ./scripts/db-cli.sh <command> [args]
#
# Commands:
#   create [name]     - Create new database and switch to it
#   list              - List all databases
#   use <name>        - Switch to a different database
#   drop <name>       - Drop a database (fails if golden)
#   mark-golden       - Mark current DB as protected
#   unmark-golden     - Remove golden protection
#   load-gadm         - Load GADM data into current DB (--continent NAME: a sample)
#   gadm-attributions - Write each base-layer leaf's country under GADM's point of view
#   migrate [args]    - Apply pending db/migrations/ files, then re-apply the
#                       domain files of db/init/ (see db-migrate.sh)
#   shell             - Open psql to current DB
#   status            - Show current DB info and row counts
#   dump [file]       - Dump current DB to file
#   restore <file>    - Restore DB from dump file
#   up                - Start the PostgreSQL container
#   down              - Stop the PostgreSQL container
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Colors, repository paths, load_env, get_active_db and the psql wrappers, so
# that this script and db-migrate.sh agree on which database is the active one.
# shellcheck source=scripts/lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"

GOLDEN_DB_FILE="$PROJECT_ROOT/.golden-db"

# Get golden database name (if set)
get_golden_db() {
    if [[ -f "$GOLDEN_DB_FILE" ]]; then
        cat "$GOLDEN_DB_FILE"
    else
        echo ""
    fi
}

# Check if a database is the golden one
is_golden() {
    local db_name="$1"
    local golden
    golden=$(get_golden_db)
    [[ -n "$golden" && "$golden" == "$db_name" ]]
}

# Update DB_NAME in .env file
update_env_db_name() {
    local db_name="$1"

    if [[ ! -f "$ENV_FILE" ]]; then
        # Create .env from example if it doesn't exist
        if [[ -f "$ENV_EXAMPLE" ]]; then
            cp "$ENV_EXAMPLE" "$ENV_FILE"
        else
            echo "DB_NAME=$db_name" > "$ENV_FILE"
            return
        fi
    fi

    # Update or add DB_NAME in .env
    if grep -q "^DB_NAME=" "$ENV_FILE"; then
        # Replace existing DB_NAME
        sed -i "s/^DB_NAME=.*/DB_NAME=$db_name/" "$ENV_FILE"
    else
        # Add DB_NAME if not present
        echo "DB_NAME=$db_name" >> "$ENV_FILE"
    fi
}

table_exists() {
    local db_name="$1"
    local table_name="$2"
    local exists
    exists=$(db_psql -d "$db_name" -tAc "SELECT to_regclass('public.${table_name}') IS NOT NULL" 2>/dev/null | tr -d '[:space:]')
    [[ "$exists" == "t" ]]
}

table_count() {
    local db_name="$1"
    local table_name="$2"
    if table_exists "$db_name" "$table_name"; then
        db_psql -d "$db_name" -tAc "SELECT COUNT(*) FROM ${table_name}" 2>/dev/null || echo "0"
    else
        echo "n/a"
    fi
}

table_count_where() {
    local db_name="$1"
    local table_name="$2"
    local where_clause="$3"
    if table_exists "$db_name" "$table_name"; then
        db_psql -d "$db_name" -tAc "SELECT COUNT(*) FROM ${table_name} WHERE ${where_clause}" 2>/dev/null || echo "0"
    else
        echo "n/a"
    fi
}

# A sample load says so on the database itself, so `db:status` can tell it
# from a full one wherever the database goes - a dump carries the comment.
GADM_SAMPLE_PREFIX="GADM sample:"

gadm_sample_label() {
    local db_name="$1"
    db_psql -d "$db_name" -tAc \
        "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = current_database()" \
        2>/dev/null | sed -n "s/^${GADM_SAMPLE_PREFIX} //p"
}

# What a finished load is checked for (#610), with the counts db:status
# prints: divisions at all, and every one of them with a geometry, which
# precalculate-geometries.py gives the levels above the leaves. A sample
# holds one continent as its one root; a full load holds GADM's continents
# and its hundreds of thousands of divisions - 392 198 under 8 roots on
# GADM 4.1 - so a few thousand under a full load is a run that stopped.
GADM_FULL_MIN_DIVISIONS=300000
GADM_FULL_MIN_ROOTS=7

verify_gadm_load() {
    local db_name="$1" continent="$2"
    local divisions with_geom roots without_geom
    divisions=$(table_count "$db_name" "administrative_divisions")
    with_geom=$(table_count_where "$db_name" "administrative_divisions" "geom IS NOT NULL")
    roots=$(table_count_where "$db_name" "administrative_divisions" "parent_id IS NULL")

    echo ""
    echo -e "${BLUE}Checking the load...${NC}"
    echo "  administrative_divisions: $divisions (with geometry: $with_geom, roots: $roots)"

    if [[ ! "$divisions" =~ ^[0-9]+$ ]]; then
        echo -e "${RED}Check failed: the administrative_divisions table does not exist in $db_name.${NC}"
        echo "The schema was never applied to this database (npm run db:create applies it)."
        return 1
    fi
    if [[ "$divisions" -eq 0 ]]; then
        echo -e "${RED}Check failed: no divisions were loaded - administrative_divisions is empty.${NC}"
        echo "The loader (db/init-db.py) read nothing into the database; its output above says why."
        return 1
    fi
    without_geom=$((divisions - with_geom))
    if [[ "$without_geom" -gt 0 ]]; then
        echo -e "${RED}Check failed: $without_geom of $divisions divisions have no geometry.${NC}"
        echo "The divisions are there but their shapes are not: the parent merge"
        echo "(db/precalculate-geometries.py) did not finish. The first of them:"
        db_psql -d "$db_name" -tAc \
            "SELECT '  ' || name || ' (' || id || ')' FROM administrative_divisions WHERE geom IS NULL ORDER BY id LIMIT 5"
        return 1
    fi
    local repeated
    repeated=$(table_count_where "$db_name" "administrative_divisions" \
        "parent_id IS NULL AND name IN (SELECT name FROM administrative_divisions WHERE parent_id IS NULL GROUP BY name HAVING COUNT(*) > 1)")
    if [[ "$repeated" -gt 0 ]]; then
        echo -e "${RED}Check failed: $repeated root divisions share a continent's name.${NC}"
        echo "Two loads went into one database; a load goes into an empty one (npm run db:create)."
        return 1
    fi
    if [[ -n "$continent" ]]; then
        if [[ "$roots" -ne 1 ]]; then
            echo -e "${RED}Check failed: a sample of one continent holds $roots root divisions, not 1.${NC}"
            echo "The loader read rows of more than one continent; its output above names what it loaded."
            return 1
        fi
    elif [[ "$divisions" -lt "$GADM_FULL_MIN_DIVISIONS" || "$roots" -lt "$GADM_FULL_MIN_ROOTS" ]]; then
        echo -e "${RED}Check failed: a full load holds $divisions divisions under $roots roots.${NC}"
        echo "GADM 4.1 gives about 392 000 under 8 continents; fewer than $GADM_FULL_MIN_DIVISIONS or"
        echo "$GADM_FULL_MIN_ROOTS is a load that stopped part-way."
        return 1
    fi
    echo -e "${GREEN}Every division has a geometry.${NC}"
}

# =============================================================================
# Commands
# =============================================================================

cmd_up() {
    echo -e "${BLUE}Starting PostgreSQL container...${NC}"
    cd "$PROJECT_ROOT"
    docker compose up -d db
    echo -e "${GREEN}PostgreSQL is running.${NC}"
}

cmd_down() {
    echo -e "${BLUE}Stopping PostgreSQL container...${NC}"
    cd "$PROJECT_ROOT"
    docker compose down
    echo -e "${GREEN}PostgreSQL stopped.${NC}"
}

cmd_create() {
    local db_name="$1"

    # Generate name if not provided
    if [[ -z "$db_name" ]]; then
        db_name="track_regions_$(date +%Y%m%d_%H%M)"
    fi

    echo -e "${BLUE}Creating database: ${NC}$db_name"

    if db_exists "$db_name"; then
        echo -e "${RED}Error: Database '$db_name' already exists.${NC}"
        exit 1
    fi

    # Create database. The name is an operator's argument going into a quoted
    # identifier, so any quote in it is doubled first -- the same care db_exists
    # and cmd_make_admin take with a string literal.
    local ident="${db_name//\"/\"\"}"
    db_psql_admin -c "CREATE DATABASE \"$ident\"" || {
        echo -e "${RED}Error: Failed to create database.${NC}"
        exit 1
    }

    # Every schema file of db/init/, in name order, as a fresh container's
    # initdb applies them: 01-schema.sql, then the domain files (ADR-0227).
    # A file that fails stops the build.
    echo -e "${BLUE}Initializing schema...${NC}"
    local schema_file
    for schema_file in "$PROJECT_ROOT"/db/init/*.sql; do
        db_psql -d "$db_name" -v ON_ERROR_STOP=1 < "$schema_file" > /dev/null || {
            echo -e "${RED}Error: $(basename "$schema_file") failed.${NC}"
            exit 1
        }
    done

    # Switch to this database
    echo "$db_name" > "$ACTIVE_DB_FILE"
    update_env_db_name "$db_name"

    # A database built from db/init/ starts at the baseline, and the backfills
    # of the migrations past it have no rows to repair, so it records that
    # rather than standing with an empty ledger, which db:migrate refuses.
    #
    # After the switch, not before: this is the last step, and a database that
    # is created but not pointed at is a worse thing to leave behind than one
    # whose ledger is empty. If it does fail, db:status says so and
    # npm run db:baseline finishes the job.
    "$SCRIPT_DIR/db-migrate.sh" baseline --database "$db_name"

    echo -e "${GREEN}Created and switched to database: $db_name${NC}"
    echo -e "${YELLOW}Next step: npm run db:load-gadm${NC}"
}

cmd_list() {
    echo -e "${BLUE}Databases:${NC}"
    echo ""

    local active golden
    active=$(get_active_db)
    golden=$(get_golden_db)

    # List all non-system databases (exclude postgres, template0, template1)
    db_psql_admin -tAc "SELECT datname FROM pg_database WHERE datname NOT IN ('postgres', 'template0', 'template1') ORDER BY datname" | while read -r db; do
        local marker=""
        if [[ "$db" == "$active" ]]; then
            marker="${GREEN}* (active)${NC}"
        fi
        if [[ "$db" == "$golden" ]]; then
            marker="$marker ${YELLOW}[GOLDEN]${NC}"
        fi
        echo -e "  $db $marker"
    done

    echo ""
    if [[ -z "$active" ]]; then
        echo -e "${YELLOW}No active database set. Use 'npm run db:use <name>' or 'npm run db:create'${NC}"
    fi
}

cmd_use() {
    local db_name="$1"

    if [[ -z "$db_name" ]]; then
        echo -e "${RED}Error: Database name required.${NC}"
        echo "Usage: npm run db:use <name>"
        exit 1
    fi

    if ! db_exists "$db_name"; then
        echo -e "${RED}Error: Database '$db_name' does not exist.${NC}"
        echo "Use 'npm run db:list' to see available databases."
        exit 1
    fi

    echo "$db_name" > "$ACTIVE_DB_FILE"
    update_env_db_name "$db_name"
    echo -e "${GREEN}Switched to database: $db_name${NC}"

    if is_golden "$db_name"; then
        echo -e "${YELLOW}Note: This is the golden (protected) database.${NC}"
    fi

    # Recreate Martin if it's running, so it reads the new DB: a restart keeps
    # the environment the container was created with, DB_NAME included. The
    # name is passed explicitly: load_env exported the old one, and Compose
    # takes the shell's value over .env's.
    if docker ps --format '{{.Names}}' 2>/dev/null | grep -q "tyr-ng-martin"; then
        echo -e "${BLUE}Recreating Martin tile server...${NC}"
        cd "$PROJECT_ROOT"
        DB_NAME="$db_name" docker compose up -d --no-deps martin > /dev/null 2>&1
        echo -e "${GREEN}Martin recreated with new database.${NC}"
    fi
}

cmd_drop() {
    local db_name="$1"

    if [[ -z "$db_name" ]]; then
        echo -e "${RED}Error: Database name required.${NC}"
        echo "Usage: npm run db:drop <name>"
        exit 1
    fi

    # Check if golden
    if is_golden "$db_name"; then
        echo -e "${RED}Error: Cannot drop golden database '$db_name'.${NC}"
        echo "Use 'npm run db:unmark-golden' first if you really want to drop it."
        exit 1
    fi

    if ! db_exists "$db_name"; then
        echo -e "${RED}Error: Database '$db_name' does not exist.${NC}"
        exit 1
    fi

    # Confirm
    echo -e "${YELLOW}Warning: This will permanently delete database '$db_name'.${NC}"
    read -p "Are you sure? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "Cancelled."
        exit 0
    fi

    # Terminate connections
    local esc_name="${db_name//\'/\'\'}" ident="${db_name//\"/\"\"}"
    db_psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$esc_name'" > /dev/null 2>&1 || true

    # Drop database
    db_psql_admin -c "DROP DATABASE \"$ident\"" || {
        echo -e "${RED}Error: Failed to drop database.${NC}"
        exit 1
    }

    # Clear active if it was the dropped one
    local active
    active=$(get_active_db)
    if [[ "$active" == "$db_name" ]]; then
        rm -f "$ACTIVE_DB_FILE"
        # Reset DB_NAME in .env to default
        update_env_db_name "track_regions"
        echo -e "${YELLOW}Note: Active database was unset. DB_NAME reset to 'track_regions'.${NC}"
        echo -e "${YELLOW}Use 'npm run db:use <name>' to set a new one.${NC}"
    fi

    echo -e "${GREEN}Dropped database: $db_name${NC}"
}

cmd_mark_golden() {
    local active
    active=$(get_active_db)

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi

    echo "$active" > "$GOLDEN_DB_FILE"
    echo -e "${GREEN}Marked '$active' as golden (protected).${NC}"
}

cmd_unmark_golden() {
    local golden
    golden=$(get_golden_db)

    if [[ -z "$golden" ]]; then
        echo -e "${YELLOW}No golden database is currently set.${NC}"
        exit 0
    fi

    rm -f "$GOLDEN_DB_FILE"
    echo -e "${GREEN}Removed golden protection from '$golden'.${NC}"
}

# The dumps directory as the containers see it: DUMPS_DIR from .env, or the
# directory .env.example suggests where it is empty. It must lie under
# /app/data, the data directory every container of the stack mounts. Written
# as node's path.join writes the copy's path, with no doubled or trailing
# separator, so the path the backend prints is found under it; a . or ..
# segment is refused, since it could lead out of /app/data. So is the
# directory the backend serves at /images, where GADM's file would be handed
# to anyone (the backend refuses it too, links followed: dumpsDir()).
gadm_dumps_dir() {
    local dir="${DUMPS_DIR:-/app/data/dumps}"
    dir=$(printf '%s' "$dir" | tr -s /)
    dir="${dir%/}"
    if [[ "$dir" != /app/data/* || "$dir/" == */./* || "$dir/" == */../* || "$dir/" == /app/data/images/* ]]; then
        echo -e "${RED}DUMPS_DIR is $dir: set it to a directory under /app/data, outside /app/data/images, with no . or .. in it (.env.example).${NC}" >&2
        return 1
    fi
    echo "$dir"
}

# The data directory on this machine, mounted at /app/data: DATA_DIR from
# .env, resolved against the repository as compose resolves it.
host_data_dir() {
    local dir="${DATA_DIR:-./data}"
    [[ "$dir" == /* ]] || dir="$PROJECT_ROOT/${dir#./}"
    echo "$dir"
}

# The verified copy of GADM's GeoPackage zip in the dumps directory, fetched
# first by the dump pipeline's own code where none is there, with or without
# a terminal (backend/src/scripts/holdGadmCopy.ts, #2075). Echoes its path as
# the containers see it; progress goes to stderr.
hold_gadm_copy() {
    local dumps="$1" active="$2"
    docker compose run --rm -T --no-deps \
        -e DB_NAME="$active" -e DUMPS_DIR="$dumps" \
        backend npx tsx src/scripts/holdGadmCopy.ts | tail -n 1
}

# GADM's GeoPackage as the loader container reads it. Sets GADM_LOADER_GPKG to
# its path and GADM_DATA_MOUNT to the mount that reaches it, as the container
# sees them, and GADM_LOADER_USER to the user that may read it: the operator for
# a file of the operator's own, which may be closed to everybody else, and the
# image's user for the copy it extracts itself. Called in the script's own shell, never in a $(...), whose exit
# would fire the trap at once.
#
# A GeoPackage of the release already on this machine is read first (#2961):
# the file GADM_GPKG names, else deployment/gadm_410.gpkg, else gadm_410.gpkg
# in the dumps directory, each checked to be the release by its size and its
# layer (scripts/gadm-gpkg.mjs) and mounted read-only. A file that is not the
# release stops the command; only where none is there is the zip held,
# downloaded first if missing. GADM's terms (https://gadm.org/license.html)
# forbid redistributing the file, so either is read where it is kept: the zip
# is extracted beside it for the one command alone.
extract_gadm_gpkg() {
    local active="$1" dumps zip local_gpkg
    dumps=$(gadm_dumps_dir) || exit 1
    local host_dumps
    host_dumps="$(host_data_dir)/${dumps#/app/data/}"
    mkdir -p "$host_dumps"

    cd "$PROJECT_ROOT"
    local rc=0
    local_gpkg=$(node "$SCRIPT_DIR/gadm-gpkg.mjs" "$PROJECT_ROOT" "$host_dumps") || rc=$?
    if [[ $rc -eq 3 ]]; then
        echo -e "${RED}Error: the GeoPackage above is not GADM's release; move it aside or name the right one with GADM_GPKG.${NC}"
        exit 1
    elif [[ $rc -ne 0 ]]; then
        echo -e "${RED}Error: looking for a GeoPackage on this machine failed (exit $rc); the message above says why.${NC}"
        exit 1
    fi
    echo -e "${BLUE}Building the loader image (first run only)...${NC}"
    docker compose build db-loader

    if [[ -n "$local_gpkg" ]]; then
        echo -e "${BLUE}Using the GeoPackage on this machine: $local_gpkg${NC}"
        GADM_LOADER_GPKG=/app/gadm/gadm_410.gpkg
        GADM_DATA_MOUNT="$local_gpkg:$GADM_LOADER_GPKG:ro,z"
        GADM_LOADER_USER="$(id -u):$(id -g)"
        return
    fi

    echo -e "${BLUE}Holding the GADM copy in $dumps (downloaded first if missing)...${NC}"
    zip=$(set -o pipefail; hold_gadm_copy "$dumps" "$active") || {
        echo -e "${RED}Error: the GADM copy could not be held; the message above says why.${NC}"
        exit 1
    }
    if [[ "$zip" != "$dumps"/* ]]; then
        echo -e "${RED}Error: the copy's path ($zip) is not in $dumps.${NC}"
        exit 1
    fi
    echo -e "${BLUE}Using GADM copy: $zip${NC}"

    # Extracted into a directory of its own beside the zip, on the same disk
    # and inside the dumps directory, and removed when the command ends.
    local work="$dumps/.gadm-load-$$"
    GADM_DATA_MOUNT="$(host_data_dir):/app/data:z"
    GADM_LOADER_USER=ubuntu
    # Expanded now, since the trap runs after this function's locals are gone,
    # and quoted by printf %q, so a path with a quote in it still parses.
    local cleanup
    printf -v cleanup 'docker compose run --rm -T --no-deps -v %q db-loader rm -rf %q >/dev/null 2>&1 || true' \
        "$GADM_DATA_MOUNT" "$work"
    # shellcheck disable=SC2064
    trap "$cleanup" EXIT
    echo -e "${BLUE}Extracting the GeoPackage...${NC}"
    GADM_LOADER_GPKG=$(set -o pipefail; docker compose run --rm -T --no-deps -v "$GADM_DATA_MOUNT" db-loader python3 -c \
        'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); [g] = [n for n in z.namelist() if n.endswith(".gpkg")]; print(z.extract(g, sys.argv[2]))' \
        "$zip" "$work" | tail -n 1) || {
        echo -e "${RED}Error: the GeoPackage could not be extracted from $zip.${NC}"
        exit 1
    }
}

cmd_load_gadm() {
    local active continent=""
    active=$(get_active_db)

    while [[ $# -gt 0 ]]; do
        case "$1" in
            --continent)
                if [[ -z "${2:-}" ]]; then
                    echo -e "${RED}Error: --continent needs a name, e.g. --continent Oceania${NC}"
                    exit 1
                fi
                continent="$2"
                shift 2
                ;;
            *)
                echo -e "${RED}Error: unknown option '$1' (load-gadm takes --continent NAME)${NC}"
                exit 1
                ;;
        esac
    done

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' or 'npm run db:create' first.${NC}"
        exit 1
    fi

    # The loader appends, and nothing in the table refuses a second copy of a
    # division, so a load over an earlier one - a full load over a sample, or
    # a second full load - leaves a duplicated continent that every check
    # after it would read as a larger world. Refused before the half hour,
    # rather than discovered after it.
    local existing
    existing=$(table_count "$active" "administrative_divisions")
    if [[ "$existing" =~ ^[0-9]+$ && "$existing" -gt 0 ]]; then
        echo -e "${RED}Error: $active already holds $existing administrative divisions.${NC}"
        echo "A load goes into a database with none: npm run db:create makes one."
        exit 1
    fi

    echo -e "${BLUE}Loading GADM data into: $active${NC}"

    extract_gadm_gpkg "$active"
    local gpkg="$GADM_LOADER_GPKG" data_mount="$GADM_DATA_MOUNT"

    local loader_args=(-s "$gpkg" -g --skip-schema)
    if [[ -n "$continent" ]]; then
        echo -e "${YELLOW}Sample load: $continent only - not a full load, and db:status will say so.${NC}"
        loader_args+=(--continent "$continent")
    else
        echo -e "${YELLOW}This will take approximately 30 minutes...${NC}"
    fi
    echo ""

    # The loaders run inside the db-loader container (GDAL + psycopg2 +
    # shapely), so the host needs no Python or GDAL. The data directory is
    # mounted in, and DB_HOST=db reaches the Postgres service over the compose
    # network.

    # Step 1: Load leaf division geometries from GADM
    echo -e "${BLUE}Step 1/2: Loading leaf division geometries from GADM...${NC}"
    docker compose run --rm -T \
        -e DB_NAME="$active" -e DB_HOST=db -e DB_PORT=5432 \
        -v "$data_mount" --user "$GADM_LOADER_USER" \
        db-loader python3 /app/db/init-db.py "${loader_args[@]}"

    # Step 2: Compute parent geometries (countries, continents, etc.)
    echo ""
    echo -e "${BLUE}Step 2/2: Computing geometries for all GADM levels...${NC}"
    echo -e "${YELLOW}Merging child geometries into parents (continents, countries, states...)${NC}"
    docker compose run --rm -T \
        -e DB_NAME="$active" -e DB_HOST=db -e DB_PORT=5432 \
        db-loader python3 /app/db/precalculate-geometries.py

    if ! verify_gadm_load "$active" "$continent"; then
        exit 1
    fi

    # Said on the database, so db:status never mistakes a sample for a full
    # load; a full load clears what an earlier sample said. The continent is
    # named as GADM spells it - the sample's one root, which the check above
    # found - rather than as it was typed. The database name is the
    # operator's argument, quoted the way cmd_create quotes it.
    local ident="${active//\"/\"\"}" label="NULL"
    if [[ -n "$continent" ]]; then
        continent=$(db_psql -d "$active" -tAc "SELECT name FROM administrative_divisions WHERE parent_id IS NULL")
        label="'${GADM_SAMPLE_PREFIX} ${continent//\'/\'\'}'"
    fi
    db_psql -d "$active" -qc "COMMENT ON DATABASE \"${ident}\" IS ${label}"

    echo ""
    if [[ -n "$continent" ]]; then
        echo -e "${GREEN}GADM sample loaded: $continent only.${NC}"
    else
        echo -e "${GREEN}GADM data loaded successfully!${NC}"
    fi
}

# Each base-layer leaf's country under GADM's point of view (attributions,
# #2135): GADM's reading of its own codes, from the GID_0 of the GeoPackage's
# rows under each leaf's division, written for every leaf of every base-layer
# world view. The database holds GADM's row ids but not its codes, so no
# migration can derive them; it runs after the base-layer view is built, and
# again after it is rebuilt. Re-runnable: it replaces what GADM's point of view
# held on those views.
cmd_gadm_attributions() {
    local active
    active=$(get_active_db)
    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi
    echo -e "${BLUE}Writing the base-layer leaves' countries under GADM's point of view into: $active${NC}"
    extract_gadm_gpkg "$active"
    docker compose run --rm -T \
        -e DB_NAME="$active" -e DB_HOST=db -e DB_PORT=5432 \
        -v "$GADM_DATA_MOUNT" --user "$GADM_LOADER_USER" \
        db-loader python3 /app/db/init-db.py -s "$GADM_LOADER_GPKG" --attributions
    echo -e "${GREEN}Countries written.${NC}"
}

# Hand the migration commands to the runner that owns them.
cmd_migrate() {
    "$SCRIPT_DIR/db-migrate.sh" "$@"
}

cmd_shell() {
    local active
    active=$(get_active_db)

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi

    echo -e "${BLUE}Connecting to: $active${NC}"
    # A session at a terminal keeps it: db_psql's fallback runs the
    # container's psql with -T, which reads stdin as a script and draws no prompt.
    if command -v psql > /dev/null 2>&1 || [[ ! -t 0 ]]; then
        db_psql -d "$active" "$@"
    else
        (cd "$PROJECT_ROOT" && docker compose exec db psql -U "$DB_USER" -d "$active" "$@")
    fi
}

cmd_make_admin() {
    local active email
    active=$(get_active_db)
    email="$1"

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi

    if [[ -z "$email" ]]; then
        echo -e "${RED}Usage: npm run db:make-admin <email>${NC}"
        exit 1
    fi

    # Run inside the db container so no host psql is required. SQL-escape the
    # operator-supplied email by doubling single quotes, then embed it directly
    # (psql variable interpolation via -c proved unreliable across versions).
    local esc_email result
    esc_email="${email//\'/\'\'}"
    result=$(docker compose exec -T db psql -U "$DB_USER" -d "$active" -t -A -v ON_ERROR_STOP=1 \
        -c "UPDATE users SET role = 'admin' WHERE email = '${esc_email}' RETURNING email, display_name;")

    if [[ -z "$result" ]]; then
        echo -e "${RED}No user found with email: $email${NC}"
        exit 1
    fi

    echo -e "${GREEN}Promoted to admin: $result${NC}"
}

cmd_dump() {
    local active dump_file
    active=$(get_active_db)
    dump_file="$1"

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi

    # Generate filename if not provided
    if [[ -z "$dump_file" ]]; then
        dump_file="${active}_$(date +%Y%m%d_%H%M%S).dump"
    fi

    # Get container name
    local container="tyr-ng-db"

    # Check if container is running
    if ! docker ps --format '{{.Names}}' | grep -q "^${container}$"; then
        echo -e "${RED}Error: Database container '$container' is not running.${NC}"
        echo "Start it with: npm run db:up"
        exit 1
    fi

    echo -e "${BLUE}Dumping database '$active' to: $dump_file${NC}"
    echo -e "${YELLOW}This may take a while for large databases...${NC}"

    # Run pg_dump inside container, output to host
    docker exec "$container" pg_dump \
        -U "$DB_USER" \
        -d "$active" \
        -Fc \
        > "$dump_file" || {
        rm -f "$dump_file"
        echo -e "${RED}Error: Failed to dump database.${NC}"
        exit 1
    }

    local size
    size=$(du -h "$dump_file" | cut -f1)
    echo -e "${GREEN}Dump complete: $dump_file ($size)${NC}"
}

cmd_restore() {
    local dump_file active
    dump_file="$1"
    active=$(get_active_db)

    if [[ -z "$dump_file" ]]; then
        echo -e "${RED}Error: Dump file required.${NC}"
        echo "Usage: npm run db:restore <file.dump>"
        exit 1
    fi

    if [[ ! -f "$dump_file" ]]; then
        echo -e "${RED}Error: File not found: $dump_file${NC}"
        exit 1
    fi

    if [[ -z "$active" ]]; then
        echo -e "${RED}Error: No active database. Use 'npm run db:use <name>' first.${NC}"
        exit 1
    fi

    # Safety check for golden
    if is_golden "$active"; then
        echo -e "${RED}Error: Cannot restore into golden database '$active'.${NC}"
        echo "Use 'npm run db:unmark-golden' first if you really want to overwrite it."
        exit 1
    fi

    # Get container name
    local container="tyr-ng-db"

    # Check if container is running
    if ! docker ps --format '{{.Names}}' | grep -q "^${container}$"; then
        echo -e "${RED}Error: Database container '$container' is not running.${NC}"
        echo "Start it with: npm run db:up"
        exit 1
    fi

    echo -e "${YELLOW}Warning: This will REPLACE all data in '$active' with the dump.${NC}"
    read -p "Are you sure? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "Cancelled."
        exit 0
    fi

    echo -e "${BLUE}Restoring $dump_file into '$active'...${NC}"
    echo -e "${YELLOW}This may take a while for large databases...${NC}"

    # Drop and recreate database for a clean restore (avoids FK dependency issues with --clean)
    echo -e "${BLUE}Preparing clean database...${NC}"
    docker exec -i "$container" psql -U "$DB_USER" -d postgres -c \
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$active' AND pid <> pg_backend_pid();" \
        > /dev/null 2>&1 || true
    docker exec -i "$container" psql -U "$DB_USER" -d postgres -c \
        "DROP DATABASE \"$active\";" > /dev/null 2>&1
    docker exec -i "$container" psql -U "$DB_USER" -d postgres -c \
        "CREATE DATABASE \"$active\";" > /dev/null 2>&1
    # The dump's own database settings (ALTER DATABASE ... SET, such as
    # jit = off from migration 057) are restored only with --create, which
    # this restore does not use, since the dump may come from a database of
    # another name. Without them the restored ledger would say 057 ran on a
    # database that has JIT back. pg_restore -C writes them already quoted
    # (a list, a quote inside a value); only the name is swapped for this one.
    # No ON_ERROR_STOP: a setting this server does not know prints its error
    # and the rest still land, rather than stopping the restore here and
    # leaving the database just created empty.
    docker exec -i "$container" pg_restore -C -s -f - < "$dump_file" \
        | sed -nE 's/^ALTER DATABASE ("([^"]|"")+"|[^ ]+) SET /ALTER DATABASE "'"$active"'" SET /p' \
        | docker exec -i "$container" psql -U "$DB_USER" -d postgres -q

    # Restore into the clean database
    docker exec -i "$container" pg_restore \
        -U "$DB_USER" \
        -d "$active" \
        --no-owner \
        --no-acl \
        < "$dump_file" 2>&1 | grep -v "does not exist, skipping" || true

    echo -e "${GREEN}Restore complete!${NC}"
}

cmd_status() {
    local active golden env_db
    active=$(get_active_db)
    golden=$(get_golden_db)
    env_db=""

    # Read DB_NAME from .env
    if [[ -f "$ENV_FILE" ]]; then
        env_db=$(grep "^DB_NAME=" "$ENV_FILE" 2>/dev/null | cut -d= -f2)
    fi

    echo -e "${BLUE}Database Status${NC}"
    echo "==============="
    echo ""

    if [[ -z "$active" ]]; then
        echo -e "Active DB:   ${YELLOW}(not set)${NC}"
    else
        echo -e "Active DB:   ${GREEN}$active${NC}"
    fi

    if [[ -n "$env_db" ]]; then
        if [[ "$env_db" == "$active" ]]; then
            echo -e ".env DB_NAME: $env_db ${GREEN}(synced)${NC}"
        else
            echo -e ".env DB_NAME: $env_db ${RED}(out of sync!)${NC}"
        fi
    fi

    if [[ -z "$golden" ]]; then
        echo -e "Golden DB:   ${YELLOW}(not set)${NC}"
    else
        echo -e "Golden DB:   ${YELLOW}$golden${NC}"
    fi

    echo ""

    if [[ -n "$active" ]] && db_exists "$active"; then
        # What this database has been through, alongside what is in it. The
        # runner speaks for itself here, including when it has to say the
        # ledger is missing, so status never claims a state it cannot read.
        "$SCRIPT_DIR/db-migrate.sh" status || true
        echo ""

        echo -e "${BLUE}Core entities:${NC}"

        local div_count div_geom wv_count reg_count reg_leaf reg_geom view_count
        div_count=$(table_count "$active" "administrative_divisions")
        div_geom=$(table_count_where "$active" "administrative_divisions" "geom IS NOT NULL")
        wv_count=$(table_count "$active" "world_views")
        reg_count=$(table_count "$active" "regions")
        reg_leaf=$(table_count_where "$active" "regions" "is_leaf = true")
        reg_geom=$(table_count_where "$active" "regions" "geom IS NOT NULL")
        view_count=$(table_count "$active" "views")

        echo "  administrative_divisions: $div_count (with geometry: $div_geom)"
        local sample
        sample=$(gadm_sample_label "$active")
        if [[ -n "$sample" ]]; then
            echo -e "  ${YELLOW}GADM: a sample load, $sample only - not the whole world${NC}"
        fi
        echo "  world_views:              $wv_count"
        echo "  regions:                  $reg_count (leaf: $reg_leaf, with geometry: $reg_geom)"
        echo "  views:                    $view_count"

        if table_exists "$active" "world_views" && table_exists "$active" "regions"; then
            echo ""
            echo -e "${BLUE}Regions by world view:${NC}"
            local wv_breakdown
            wv_breakdown=$(db_psql -d "$active" -tAc "
                SELECT w.id, w.name, COUNT(r.id)
                FROM world_views w
                LEFT JOIN regions r ON r.world_view_id = w.id
                GROUP BY w.id, w.name
                ORDER BY w.id
            " 2>/dev/null || true)
            if [[ -n "$wv_breakdown" ]]; then
                while IFS='|' read -r wv_id wv_name wv_regions; do
                    [[ -z "$wv_id" ]] && continue
                    echo "  - [$wv_id] $wv_name: $wv_regions regions"
                done <<< "$wv_breakdown"
            fi
        fi

        echo ""
        echo -e "${BLUE}Experience data:${NC}"
        local exp_count exp_reg_count exp_content_count exp_treasure_link_count exp_reject_count exp_curation_count
        exp_count=$(table_count "$active" "experiences")
        exp_reg_count=$(table_count "$active" "experience_regions")
        exp_content_count=$(table_count "$active" "treasures")
        exp_treasure_link_count=$(table_count "$active" "experience_treasures")
        exp_reject_count=$(table_count "$active" "experience_rejections")
        exp_curation_count=$(table_count "$active" "experience_curation_log")

        echo "  experiences:              $exp_count"
        echo "  experience_regions:       $exp_reg_count"
        echo "  treasures:                $exp_content_count"
        echo "  experience_treasures:     $exp_treasure_link_count"
        echo "  experience_rejections:    $exp_reject_count"
        echo "  experience_curation_log:  $exp_curation_count"

        if table_exists "$active" "experience_sources" && table_exists "$active" "experiences"; then
            local source_breakdown
            source_breakdown=$(db_psql -d "$active" -tAc "
                SELECT c.name, COUNT(DISTINCT r.experience_id)
                FROM experience_sources c
                LEFT JOIN source_records r ON r.source_id = c.id
                GROUP BY c.id, c.name, c.display_priority
                ORDER BY c.display_priority, c.id
            " 2>/dev/null || true)

            if [[ -n "$source_breakdown" ]]; then
                echo "  by source:"
                while IFS='|' read -r source_name source_count; do
                    [[ -z "$source_name" ]] && continue
                    echo "    - $source_name: $source_count"
                done <<< "$source_breakdown"
            fi
        fi

        echo ""
        echo -e "${BLUE}Users & activity:${NC}"
        local user_count visit_count trip_count curator_assignment_count
        user_count=$(table_count "$active" "users")
        visit_count=$(table_count "$active" "user_visits")
        trip_count=$(table_count "$active" "user_visit_trips")
        curator_assignment_count=$(table_count "$active" "curator_assignments")

        echo "  users:                    $user_count"
        echo "  curator_assignments:      $curator_assignment_count"
        echo "  user_visits:              $visit_count"
        echo "  user_visit_trips:         $trip_count"

        if table_exists "$active" "users"; then
            local role_breakdown
            role_breakdown=$(db_psql -d "$active" -tAc "
                SELECT role::text, COUNT(*)
                FROM users
                GROUP BY role
                ORDER BY role::text
            " 2>/dev/null || true)
            if [[ -n "$role_breakdown" ]]; then
                echo "  users by role:"
                while IFS='|' read -r role_name role_count; do
                    [[ -z "$role_name" ]] && continue
                    echo "    - $role_name: $role_count"
                done <<< "$role_breakdown"
            fi
        fi
    fi
}

# =============================================================================
# Main
# =============================================================================

load_env

command="${1:-help}"
shift || true

case "$command" in
    up)
        cmd_up
        ;;
    down)
        cmd_down
        ;;
    create)
        cmd_create "$@"
        ;;
    list)
        cmd_list
        ;;
    use)
        cmd_use "$@"
        ;;
    drop)
        cmd_drop "$@"
        ;;
    mark-golden)
        cmd_mark_golden
        ;;
    unmark-golden)
        cmd_unmark_golden
        ;;
    load-gadm)
        cmd_load_gadm "$@"
        ;;
    gadm-attributions)
        cmd_gadm_attributions
        ;;
    migrate)
        cmd_migrate "$@"
        ;;
    shell)
        cmd_shell "$@"
        ;;
    make-admin)
        cmd_make_admin "$@"
        ;;
    status)
        cmd_status
        ;;
    dump)
        cmd_dump "$@"
        ;;
    restore)
        cmd_restore "$@"
        ;;
    help|--help|-h)
        echo "Database Management CLI"
        echo ""
        echo "Usage: $0 <command> [args]"
        echo ""
        echo "Commands:"
        echo "  up              Start the PostgreSQL container"
        echo "  down            Stop the PostgreSQL container"
        echo "  create [name]   Create new database and switch to it"
        echo "  list            List all databases"
        echo "  use <name>      Switch to a different database"
        echo "  drop <name>     Drop a database (fails if golden)"
        echo "  mark-golden     Mark current DB as protected"
        echo "  unmark-golden   Remove golden protection"
        echo "  load-gadm [--continent NAME]  Load GADM data into current DB (one continent: a sample)"
        echo "  gadm-attributions  Write each base-layer leaf's country under GADM's point of view"
        echo "  migrate [args]  Apply pending db/migrations/ files, then re-apply the domain files of db/init/ (status | apply | baseline)"
        echo "  make-admin <email>  Promote a user to admin"
        echo "  shell           Open psql to current DB"
        echo "  status          Show current DB info and row counts"
        echo "  dump [file]     Dump current DB to file (default: dbname_timestamp.dump)"
        echo "  restore <file>  Restore DB from dump file (replaces all data)"
        echo ""
        ;;
    *)
        echo -e "${RED}Unknown command: $command${NC}"
        echo "Use '$0 help' for usage."
        exit 1
        ;;
esac
