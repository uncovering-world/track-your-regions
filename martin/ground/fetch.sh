#!/bin/sh
# Bring what Martin serves of the map's ground into the folder given: the relief
# and the names, each from the release this checkout names, checked against the
# sums beside its recipe. What is there and right is kept. A failure leaves the
# map without that file and is no reason to keep Martin down, so it is said and
# the exit is 0.
recipes="$(cd "$(dirname "$0")/.." && pwd)"
releases="${GROUND_URL:-https://github.com/uncovering-world/track-your-regions/releases/download}"
cd "$1" || exit 0

for recipe in ground names; do
  from="$releases/$(sh "$recipes/$recipe/name.sh")"
  while read -r sum file; do
    echo "$sum  $file" | sha256sum -c >/dev/null 2>&1 && continue
    echo "Fetching $from/$file"
    if curl -fsSL --retry 3 --max-time 600 -o "$file.part" "$from/$file" && echo "$sum  $file.part" | sha256sum -c >/dev/null 2>&1; then
      mv "$file.part" "$file"
    else
      rm -f "$file.part" "$file"
      echo "WARNING: $file was not fetched or is not the one $recipe.sha256 names: the map goes without it" >&2
    fi
  done <"$recipes/$recipe/$recipe.sha256"
done
