#!/usr/bin/env bash
#
# Writes cv-python's two lockfiles, or checks that they still answer their
# sources (ADR-0297).
#
#   npm run py:lock                    after a change in a requirements*.in file:
#                                      the versions already locked stay, unless a
#                                      new pin cannot live with one
#   npm run py:lock -- --upgrade       every transitive library at its newest
#   npm run py:lock -- --upgrade-package <name>
#                                      one of them, as an advisory asks
#   scripts/lock-python.sh --check     fails when a lockfile names other versions
#                                      than its source resolves to
#
# A lockfile holds the wheels of every platform the project is worked on, so a
# laptop and the image install from one file. Only wheels are locked: a source
# package is built on the machine that installs it, by tools nothing pins.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$SCRIPT_DIR/require-py-tools.sh" uv
cd "$(dirname "$SCRIPT_DIR")/cv-python"

check=false
if [[ "${1:-}" == --check ]]; then check=true; shift; fi

# resolve <source> <lockfile> [uv's options]: the lockfile's own versions are
# what uv prefers, so nothing moves that the source did not move.
#
# unsafe-best-match reads both indexes for each package, as pip does; uv's
# default would take the few libraries PyTorch's index also carries from there
# alone. What the name warns of, a package of the same name planted in the other
# index, is what the hashes written here are held against at every install.
resolve() {
  local source="$1" lockfile="$2"; shift 2
  "${PY_TOOLS_BIN:-.venv/bin}/uv" pip compile "$source" -o "$lockfile" \
    --python-version 3.12 --universal --generate-hashes --only-binary :all: \
    --index-strategy unsafe-best-match --emit-index-url \
    --custom-compile-command "npm run py:lock" --quiet "$@"
}

if [[ "$check" == false ]]; then
  resolve requirements.in requirements.txt -c constraints-cpu.txt "$@"
  resolve requirements-dev.in requirements-dev.txt -c requirements.txt "$@"
  exit 0
fi

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
cp requirements.txt requirements-dev.txt "$scratch/"
resolve requirements.in "$scratch/requirements.txt" -c constraints-cpu.txt
resolve requirements-dev.in "$scratch/requirements-dev.txt" -c requirements.txt

# Versions alone: a publisher may add a wheel to a release that is already
# locked, and that new hash is no drift of ours.
versions() { sed -n 's/^\([A-Za-z0-9_.-]*==[^\\]*[^\\ ]\) *\\*$/\1/p' "$1"; }
drift=0
for lockfile in requirements.txt requirements-dev.txt; do
  if ! diff <(versions "$lockfile") <(versions "$scratch/$lockfile"); then
    echo "lock-python: cv-python/$lockfile (<) is not what its source resolves to (>): run npm run py:lock" >&2
    drift=1
  fi
done
exit "$drift"
