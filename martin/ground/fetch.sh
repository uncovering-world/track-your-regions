#!/bin/sh
# Bring the ground Martin serves into the folder given: the two files of the
# release this checkout names, checked against ground.sha256. What is there and
# right is kept. A failure leaves the map without its relief and is no reason
# to keep Martin down, so it is said and the exit is 0.
here="$(cd "$(dirname "$0")" && pwd)"
from="${GROUND_URL:-https://github.com/uncovering-world/track-your-regions/releases/download}/$(sh "$here/name.sh")"
cd "$1" || exit 0

while read -r sum file; do
  echo "$sum  $file" | sha256sum -c >/dev/null 2>&1 && continue
  echo "Fetching $from/$file"
  if curl -fsSL --retry 3 --max-time 600 -o "$file.part" "$from/$file" && echo "$sum  $file.part" | sha256sum -c >/dev/null 2>&1; then
    mv "$file.part" "$file"
  else
    rm -f "$file.part"
    echo "WARNING: $file was not fetched or is not the one ground.sha256 names: the map has no fresh relief" >&2
  fi
done <"$here/ground.sha256"
