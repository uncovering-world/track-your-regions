#!/usr/bin/env bash
#
# Trivy CVE scan of every image the stack builds (#3013). CI's image-scan job
# runs this same script, so the two cannot drift.
#
#   scripts/scan-image.sh               every image
#   scripts/scan-image.sh backend ...   the named ones
#   SBOM_DIR=sbom scripts/scan-image.sh ...
#                                       also write what each image holds, as
#                                       CycloneDX, to sbom/<image>.cdx.json
#
# The images docker-compose.yml only pulls (PostGIS, Martin) are not scanned
# here: their publishers patch them, and a red check on one would hold every
# pull request on a release nobody here can make. docs/security/container-checklist.yaml
# § D09_scanning says how they stand.
#
# An image is handed over as a tar rather than through the Docker socket.
# Mounting /var/run/docker.sock would give the scanner root-equivalent control
# of the host daemon, and on SELinux hosts it only works with the confinement
# turned off (--security-opt label=disable) — a lot of authority to grant a
# scanner that only needs to read one image. `docker save` gives it exactly
# that and nothing else.
#
# `--ignore-unfixed` is the load-bearing flag: without it the gate blocks on
# CVEs with no released patch, which a Dockerfile cannot act on.
#
# What is read of an image: its system packages, and in cv-python its libraries
# too. The Node images' libraries are `npm audit`'s (security:deps), and the
# loader's Python packages are pip-audit's (security:py:deps); what Trivy would
# add in them is npm's own bundled code, which moves with the base image and
# with nothing here.
#
# The script builds each image it scans, under its own tag. `--pull` takes the
# base image's current digest and PATCHES_AS_OF reruns the step that takes the
# distribution's patches, so the scan reads the patches the archive offers
# today rather than the ones a cached layer kept (#565).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

# Pinned by digest: a tag can be repointed, a digest cannot. The trailing
# version is what makes the pin bumpable — a digest alone says nothing about
# what it currently is. The tag is in the comment and not in the reference.
TRIVY_IMAGE="aquasec/trivy@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e"  # v0.70.0

ALL_IMAGES=(backend dump-worker frontend cv-python db-loader)

# The build of each image, as docker-compose.yml builds it.
build() {
  local tag="$2"
  local args=(--pull --build-arg "PATCHES_AS_OF=$(date -u +%s)" -t "$tag")
  case "$1" in
    backend) docker build "${args[@]}" --build-context shared=./packages/shared ./backend ;;
    dump-worker) docker build "${args[@]}" --build-context shared=./packages/shared --build-arg BASE=node-osm ./backend ;;
    frontend) docker build "${args[@]}" --build-context shared=./packages/shared ./frontend ;;
    cv-python) docker build "${args[@]}" ./cv-python ;;
    db-loader) docker build "${args[@]}" ./db ;;
    *) echo "scan-image: no image called '$1' (${ALL_IMAGES[*]})" >&2; return 2 ;;
  esac
}

# Disk-backed, not /tmp. An image is up to ~2.1 GB (cv-python, whose torch is
# its CPU build, cv-python/constraints-cpu.txt), and on Fedora /tmp is a
# RAM-backed tmpfs capped at half of memory, so the tarball would sit in RAM for
# the length of the scan. /var/tmp is on real disk on both Fedora and Debian; an
# explicit TMPDIR still wins.
tarball="$(mktemp --tmpdir="${TMPDIR:-/var/tmp}" tyr-image-scan.XXXXXX.tar)"
# The vulnerability database, fetched once for the run and shared by its scans.
# A volume and not a folder: Trivy writes as root, and the host's user could
# not take its files away again.
cache="tyr-image-scan-$$"
cleanup() {
  rm -f "$tarball"
  docker volume rm -f "$cache" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# What an image holds, development packages and the base's own included: the
# software bill of materials (docs/security/scvs-checklist.yaml, #3014). Read
# from the image the scan reads, so the list and the verdict are about one build.
# The tarball is mounted under the image's name because Trivy names the list's
# subject after the file it is given.
bill() {
  local file="$SBOM_DIR/$1.cdx.json"
  mkdir -p "$SBOM_DIR" || return 1
  docker run --rm -v "$cache:/root/.cache/trivy" -v "$tarball:/$1.tar:ro,z" "$TRIVY_IMAGE" image \
    --quiet --input "/$1.tar" --format cyclonedx > "$file" || { rm -f "$file"; return 1; }
  echo "scan-image: what $1 holds is in $file"
}

scan() {
  local packages="os"
  [[ "$1" == cv-python ]] && packages="os,library"
  # The caller tests this function, which turns `set -e` off inside it: without
  # the return, a failed save would leave the image before it to be scanned.
  docker save "$2" -o "$tarball" || return 1
  if [[ -n "${SBOM_DIR:-}" ]]; then bill "$1" || return 1; fi
  # :ro,z — read-only because the scanner has no reason to write to it, and z so
  # the mount carries a label SELinux will let the container read.
  docker run --rm -v "$cache:/root/.cache/trivy" -v "$tarball:/scan.tar:ro,z" "$TRIVY_IMAGE" image \
    --input /scan.tar \
    --scanners vuln \
    --pkg-types "$packages" \
    --severity HIGH,CRITICAL \
    --exit-code 1 \
    --ignore-unfixed
}

# Every image is scanned whatever the one before it answered, so one run names
# all there is to patch.
images=("$@")
[[ $# -eq 0 ]] && images=("${ALL_IMAGES[@]}")
failed=()
for name in "${images[@]}"; do
  tag="track-your-regions/$name:scan"
  echo "▶ $name"
  # A list kept from an earlier run would pass for this one's when a build fails.
  [[ -z "${SBOM_DIR:-}" ]] || rm -f "$SBOM_DIR/$name.cdx.json"
  if ! build "$name" "$tag"; then failed+=("$name (build)"); continue; fi
  scan "$name" "$tag" || failed+=("$name")
done
if [[ ${#failed[@]} -gt 0 ]]; then
  echo "scan-image: a HIGH or CRITICAL CVE with a fix, or no answer, in: ${failed[*]}" >&2
  exit 1
fi
echo "scan-image: no HIGH or CRITICAL CVE with a fix in ${images[*]}"
