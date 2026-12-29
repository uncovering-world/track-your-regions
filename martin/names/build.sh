#!/bin/sh
# Work out the names of the water, the land's shapes and the towns, and the water's lines, anew, in about a minute.
#
#   martin/names/build.sh <a folder for the sources, 40 MB> <a folder for the tiles>
#
# It needs Python 3.12 or later with martin/ground/requirements.txt installed,
# the backend's node_modules, curl and unzip.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$1" "$2"
sources="$(cd "$1" && pwd)"
tiles="$(cd "$2" && pwd)"

(
  cd "$sources"
  mkdir -p physical cultural
  while read -r _ file; do
    [ -f "$file" ] && continue
    curl -fsSL --retry 5 --retry-delay 10 -A TrackYourRegions-ground/1.0 -o "$file.part" "https://naciscdn.org/naturalearth/10m/$file"
    mv "$file.part" "$file"
  done <"$here/sources.sha256"
  sha256sum -c "$here/sources.sha256"
  for file in physical/*.zip cultural/*.zip; do unzip -qo "$file"; done
)

"${PYTHON:-python3}" "$here/names.py" lands "$sources" "$sources/lands.json"
"$here/../../backend/node_modules/.bin/tsx" "$here/spots.mts" "$sources/lands.json" "$sources/spots.json"
"${PYTHON:-python3}" "$here/names.py" tiles "$sources" "$sources/spots.json" "$tiles/names.mbtiles"
