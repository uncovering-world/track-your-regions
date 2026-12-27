#!/usr/bin/env bash
#
# What `npm run security:py:deps` asks of the Python libraries (ADR-0297): the
# lockfiles answer their sources, and no library one names has a known
# vulnerability. cv-python's own and its tools are read from the lockfiles; what
# the GADM loader's image carries, from db/requirements.txt (#1782), and what
# draws the map's relief, from martin/ground/requirements.txt.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
./scripts/require-py-tools.sh pip-audit uv
./scripts/lock-python.sh --check

cd cv-python
pip_audit="${PY_TOOLS_BIN:-.venv/bin}/pip-audit"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
failed=0
for lockfile in requirements.txt requirements-dev.txt; do
  # pip-audit asks PyPI, which knows torch 2.14.1 and not its CPU build
  # 2.14.1+cpu: it would skip that line and pass. An advisory against the
  # release holds for the build alike.
  sed 's/+cpu / /' "$lockfile" > "$scratch/$lockfile"
  # The ignored advisory is Pillow's (#3356; docs/security/SECURITY.md § Known Gaps).
  "$pip_audit" --strict --disable-pip -r "$scratch/$lockfile" --ignore-vuln GHSA-rr9w-vmjp-9cg9 || failed=1
done
"$pip_audit" --no-deps --disable-pip -r ../db/requirements.txt || failed=1
# It draws pictures of its own with Pillow and opens none, so the ignore holds here too.
"$pip_audit" --no-deps --disable-pip -r ../martin/ground/requirements.txt --ignore-vuln GHSA-rr9w-vmjp-9cg9 || failed=1
exit "$failed"
