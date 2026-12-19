#!/bin/sh
# Points git at scripts/git-hooks, where the commit-msg hook lives (#3190). Run
# by the root `npm install`. A clone that already runs hooks of its own is left
# alone and told so: core.hooksPath would silently switch off both a hooks path
# set elsewhere (global included) and any hook in .git/hooks.
dir=scripts/git-hooks
git rev-parse --git-dir >/dev/null 2>&1 || exit 0
current=$(git config --get core.hooksPath || true)
[ "$current" = "$dir" ] && exit 0
if [ -n "$current" ]; then
  echo "core.hooksPath is already $current, so the commit-msg hook in $dir is not installed." >&2
  exit 0
fi
hooks="$(git rev-parse --git-common-dir)/hooks"
for hook in "$hooks"/*; do
  case "$hook" in
    *.sample | "$hooks/*") ;;
    *)
      echo "$hooks holds hooks of its own, so the commit-msg hook in $dir is not installed." >&2
      exit 0
      ;;
  esac
done
git config core.hooksPath "$dir"
