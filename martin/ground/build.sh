#!/bin/sh
# Draw the ground anew: fetch the sources, check them, and run draw.py.
#
#   martin/ground/build.sh <a folder for the sources, 12 GB> <a folder for the tiles>
#
# It needs Python 3.12 or later with requirements.txt installed, curl and unzip.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$1" "$2"
tiles="$(cd "$2" && pwd)"
cd "$1"

heights=https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/15s/15s_surface_elev_gtif
shapes=https://naciscdn.org/naturalearth/10m/physical
# The heights are 288 files, 5 GB, from a slow server: three at a time, and a file that
# broke off goes on from where it stopped.
#
# What is in single quotes is expanded by the shell xargs starts.
# shellcheck disable=SC2016
while read -r _ file; do
  case "$file" in
    ETOPO*) echo "$heights/$file" ;;
    *) echo "$shapes/$file" ;;
  esac
done <"$here/sources.sha256" | xargs -P 3 -n 1 sh -c '
  file="${1##*/}"
  [ -f "$file" ] && exit 0
  for _ in 1 2 3 4 5 6; do
    if curl -fsSL -C - --speed-limit 5000 --speed-time 60 -A TrackYourRegions-ground/1.0 -o "$file.part" "$1"; then
      mv "$file.part" "$file"
      exit 0
    fi
    sleep 10
  done
  echo "$file was not fetched" >&2
  exit 1
' fetch
sha256sum -c "$here/sources.sha256"
for file in ne_10m_*.zip; do unzip -qo "$file"; done

"${PYTHON:-python3}" "$here/draw.py" . "$tiles"
