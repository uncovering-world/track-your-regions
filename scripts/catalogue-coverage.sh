#!/usr/bin/env bash
# The catalogue-coverage commands, run against the active database (ADR-0081).
#
#   scripts/catalogue-coverage.sh load [--dir <path>]
#       read db/catalogue-coverage/, refuse a wrong line, and replace the
#       coverage tables with it in one transaction
#   scripts/catalogue-coverage.sh report [--region <slug>]... [--json]
#       print what the catalogue holds of what is expected, which proposed kind
#       the surveys ask for most, and what each live kind lacks
#   scripts/catalogue-coverage.sh state <file> [--database <name>]
#       keep what the catalogue holds of the surveys, the calibration lists and
#       the gold standard in a file, before a change of a rule and after it
#       (#3459); --database names another one than the active, a branch's copy
#   scripts/catalogue-coverage.sh diff <before> <after> [--whole] [--other-data]
#       print what two such files differ in, as Markdown. Refused over other lists or another copy of
#       Wikidata; --other-data compares what both ask alike
#   scripts/catalogue-coverage.sh lookup wikivoyage <Title>... [--save <dir>]
#   scripts/catalogue-coverage.sh lookup search <phrase>...
#   scripts/catalogue-coverage.sh lookup facts <lat> <lon> <Qid>...
#   scripts/catalogue-coverage.sh lookup statements <Qid>...
#   scripts/catalogue-coverage.sh lookup unesco <CC|id>...
#       what a survey looks up while a list is compiled: what Wikivoyage names,
#       which Wikidata items a name could be, what Wikidata holds about an item,
#       and the World Heritage properties of a country with their components.
#       It reads and prints; only `unesco` reads the database, the catalogue's
#       own UNESCO rows (#1981)
#
# The backend's own scripts read the connection from the environment and
# nothing loads .env for them, so this sets it the way db-migrate.sh does: the
# connection from .env, the database from .active-db.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/db-env.sh
source "$SCRIPT_DIR/lib/db-env.sh"
# diff reads two files and no database.
if [[ "${1:-}" != "diff" ]]; then
    load_env
    DB_NAME="$(get_active_db)"
    export DB_HOST DB_PORT DB_USER DB_PASSWORD DB_NAME
fi

usage() {
    echo "Usage: scripts/catalogue-coverage.sh load [--dir <path>] | report [--region <slug>]... [--json] | state <file> [--database <name>] | diff <before> <after> [--whole] [--other-data] | lookup wikivoyage|search|facts|statements|unesco ..." >&2
}

case "${1:-}" in
    load)
        shift
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:coverage:load -- "$@"
        ;;
    report)
        shift
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:coverage -- "$@"
        ;;
    state)
        [[ $# -eq 2 || ( $# -eq 4 && "$3" == "--database" ) ]] || { usage; exit 2; }
        if [[ $# -eq 4 ]]; then export DB_NAME="$4"; fi
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:coverage:compare -- state "$(realpath -m "$2")"
        ;;
    diff)
        [[ $# -ge 3 ]] || { usage; exit 2; }
        for flag in "${@:4}"; do [[ "$flag" == "--whole" || "$flag" == "--other-data" ]] || { usage; exit 2; }; done
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:coverage:compare -- diff "$(realpath -m "$2")" "$(realpath -m "$3")" "${@:4}"
        ;;
    lookup)
        shift
        exec npm --prefix "$PROJECT_ROOT/backend" run --silent catalogue:coverage:lookup -- "$@"
        ;;
    *)
        usage
        exit 2
        ;;
esac
