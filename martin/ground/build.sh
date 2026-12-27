#!/bin/sh
# Draw the ground anew: fetch the sources, check them, and run draw.py.
#
#   martin/ground/build.sh <a folder for the sources, 8 GB> <a folder for the tiles>
#
# It needs Python 3.12 or later with requirements.txt installed, curl and unzip.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$1" "$2"
tiles="$(cd "$2" && pwd)"
cd "$1"

heights=https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif
shapes=https://naciscdn.org/naturalearth/10m/physical
while read -r _ file; do
  case "$file" in
    ETOPO*) from=$heights ;;
    *) from=$shapes ;;
  esac
  [ -f "$file" ] && continue
  curl -fsSL --retry 5 --retry-delay 10 -A TrackYourRegions-ground/1.0 -o "$file.part" "$from/$file"
  mv "$file.part" "$file"
done <"$here/sources.sha256"
sha256sum -c "$here/sources.sha256"
for file in ne_10m_*.zip; do unzip -qo "$file"; done

"${PYTHON:-python3}" "$here/draw.py" . "$tiles"
