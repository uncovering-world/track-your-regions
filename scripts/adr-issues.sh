#!/usr/bin/env bash
# Holds the ADRs and the issues built to them to each other
# (docs/decisions/README.md § An ADR names the issues built to it).
#
# It checks the links and nothing else. A missing link says that nobody has
# compared the issue with the ADR yet: the answer is to compare them, and where
# they disagree to decide with the maintainer which of the two changes. It is
# never a reason to rewrite either to match the other.
#
# The link is one line, in the issue: an issue built to an ADR has, at the top
# of its Description, `**Built to:** ADR-NNNN decisions …`. The ADR keeps no
# list of its issues: `show` reads it from those lines, so two pull requests
# built to one ADR never edit the same line of it (#3230).
#
# Usage:
#   scripts/adr-issues.sh show ADR-NNNN...
#       The issues built to each ADR, open and closed, each with its state and
#       title: every issue whose `**Built to:**` line names it.
#   scripts/adr-issues.sh for <issue#>...
#       Which ADRs govern these issues, each with its Status: first the ADRs
#       the issue's `**Built to:**` line names, then the ADRs that only mention
#       it in their text.
#   scripts/adr-issues.sh check [ADR-NNNN | #N]...
#       Over the open issues: every ADR a `**Built to:**` line names is in
#       docs/decisions/; and no ADR carries a `**Built by:**` list, which
#       would go stale beside the lines it copies. With arguments, only the
#       mismatches that involve one of them are printed and counted.
#
# Exit status: 0 when the answer is complete (for `check`, when nothing is
# wrong), 1 on a mismatch, 2 when GitHub could not be read (no gh, no token, no
# network). 2 is "not read", never "clean" or "none".
#
# All three read GitHub, so they need the network and a token, and none is a
# gate in scripts/gates.mjs: a gate reads the change's own files and answers
# the same on every machine. The skills call them at the moments drift is made
# or met (/pr-create, /feature, /fix, /queue check, /docs-sweep), and
# `npm run adr:issues` is `check`.
#
# Requires: jq, gh authenticated with `repo`.
# ADR_ISSUES_DIR names another decisions directory (the spec's fixture).

set -euo pipefail

ORG="uncovering-world"
REPO="track-your-regions"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ADR_DIR="${ADR_ISSUES_DIR:-$SCRIPT_DIR/../docs/decisions}"

die() { echo "adr-issues.sh: $*" >&2; exit 2; }

usage() {
  sed -n '/^# Usage:/,/^# Exit status/p' "${BASH_SOURCE[0]}" | sed '$d' | sed 's/^# \{0,1\}//' >&2
  exit 2
}

# The paragraph a header field opens: from its line to the next blank line or
# the next field.
field_text() {
  awk -v field="**$2:**" '
    index($0, field) == 1 { on = 1; print; next }
    on && (/^[[:space:]]*$/ || /^\*\*/) { exit }
    on { print }
  ' "$1"
}

status_of() {
  field_text "$1" "Status" | tr '\n' ' ' | sed 's/^\*\*Status:\*\* *//; s/ *$//'
}

# The ADR numbers the first `**Built to:**` line of a body names, space-separated.
BUILT_TO_JQ='(.body // "") | gsub("\r"; "") | split("\n")
  | map(select(test("^\\*\\*Built to:\\*\\*"))) | (.[0] // "")
  | [scan("ADR-([0-9]{4})") | .[0]] | unique | join(" ")'

adr_file_of() { # <NNNN>: the ADR's file, or nothing
  local file
  for file in "$ADR_DIR/$1"-*.md; do [[ -e "$file" ]] && echo "$file"; done
  return 0
}

cmd_show() {
  [[ $# -ge 1 ]] || usage
  local arg adr found
  for arg in "$@"; do
    [[ "$arg" =~ ^ADR-([0-9]{4})$ ]] || die "show takes ADR-NNNN, not: $arg"
    adr="${BASH_REMATCH[1]}"
    # The search narrows to the bodies that mention the ADR; the line decides.
    found="$(gh issue list --repo "$ORG/$REPO" --state all --limit 1000 \
      --search "\"ADR-$adr\" in:body" --json number,state,title,body)" \
      || die "could not search the issues (network, or gh auth status): ADR-$adr was not read"
    echo "ADR-$adr is built by:"
    jq -r --arg adr "$adr" "
      [.[] | select(($BUILT_TO_JQ) | split(\" \") | index(\$adr))]
      | sort_by(.state != \"OPEN\", .number)
      | if length == 0 then \"  no issue's Built to line names it\"
        else .[] | \"  #\\(.number)  \\(.state | ascii_downcase)  \\(.title)\" end" <<<"$found"
  done
}

cmd_for() {
  [[ $# -ge 1 ]] || usage
  local issue body adrs adr file number found
  for issue in "$@"; do
    issue="${issue#\#}"
    [[ "$issue" =~ ^[1-9][0-9]*$ ]] || die "not an issue number: $issue"
    body="$(gh issue view "$issue" --repo "$ORG/$REPO" --json body)" \
      || die "could not read #$issue (network, or gh auth status)"
    adrs="$(jq -r "$BUILT_TO_JQ" <<<"$body")"
    echo "#$issue is built to:"
    [[ -n "$adrs" ]] || echo "  no ADR: its body has no Built to line"
    for adr in $adrs; do
      file="$(adr_file_of "$adr")"
      if [[ -n "$file" ]]; then
        echo "  ADR-$adr  Status: $(status_of "$file")"
        echo "      docs/decisions/$(basename "$file")"
      else
        echo "  ADR-$adr  (docs/decisions/ holds no ADR-$adr)"
      fi
    done
    found=0
    for file in "$ADR_DIR"/[0-9][0-9][0-9][0-9]-*.md; do
      [[ -e "$file" ]] || continue
      number="$(basename "$file" | cut -c1-4)"
      [[ " $adrs " == *" $number "* ]] && continue
      if grep -q -E "#${issue}([^0-9]|\$)" "$file"; then
        [[ $found -eq 1 ]] || echo "#$issue is mentioned, and not named as built to it, by:"
        found=1
        echo "  ADR-$number  Status: $(status_of "$file")"
      fi
    done
  done
}

cmd_check() {
  local -A only_adr=() only_issue=()
  local arg filtered=0
  for arg in "$@"; do
    filtered=1
    if [[ "$arg" =~ ^ADR-([0-9]{4})$ ]]; then
      only_adr["${BASH_REMATCH[1]}"]=1
    elif [[ "$arg" =~ ^#?([1-9][0-9]*)$ ]]; then
      only_issue["${BASH_REMATCH[1]}"]=1
    else
      die "check takes ADR-NNNN or #N, not: $arg"
    fi
  done

  # One read of every open issue: its number and the ADRs its Built to line names.
  local issues
  issues="$(gh issue list --repo "$ORG/$REPO" --state open --limit 10000 --json number,body)" \
    || die "could not list the open issues (network, or gh auth status): nothing was checked"
  local -A issue_adrs=()
  local number adrs
  while IFS=$'\t' read -r number adrs; do
    issue_adrs["$number"]="$adrs"
  done < <(jq -r ".[] | [.number, ($BUILT_TO_JQ)] | @tsv" <<<"$issues")
  [[ ${#issue_adrs[@]} -gt 0 ]] || die "the list of open issues came back empty: nothing was checked"

  local adr issue file links=0
  local -a no_adr=() listed=()
  for issue in $(printf '%s\n' "${!issue_adrs[@]}" | sort -n); do
    for adr in ${issue_adrs[$issue]}; do
      [[ $filtered -eq 0 || -n "${only_adr[$adr]:-}" || -n "${only_issue[$issue]:-}" ]] || continue
      links=$((links + 1))
      [[ -n "$(adr_file_of "$adr")" ]] || no_adr+=("#$issue names ADR-$adr, and docs/decisions/ holds no ADR-$adr")
    done
  done
  for file in "$ADR_DIR"/[0-9][0-9][0-9][0-9]-*.md; do
    [[ -e "$file" ]] || continue
    adr="$(basename "$file" | cut -c1-4)"
    [[ $filtered -eq 0 || -n "${only_adr[$adr]:-}" ]] || continue
    grep -q '^\*\*Built by:\*\*' "$file" && listed+=("ADR-$adr carries a Built by list")
  done

  local mismatches=$(( ${#no_adr[@]} + ${#listed[@]} ))
  if [[ $mismatches -eq 0 ]]; then
    echo "adr-issues: every Built to line of an open issue names an ADR that exists, and no ADR keeps a list ($links link(s) read)."
    return 0
  fi
  if [[ ${#no_adr[@]} -gt 0 ]]; then
    printf '%s\n' "${no_adr[@]}"
    echo "  Do: find the ADR the line means and name it; the line points at nothing."
  fi
  if [[ ${#listed[@]} -gt 0 ]]; then
    printf '%s\n' "${listed[@]}"
    echo "  Do: take the field out. The issues built to an ADR are read from their Built to lines (scripts/adr-issues.sh show ADR-NNNN); an issue the field names that lacks the line gets it."
  fi
  echo "adr-issues: $mismatches mismatch(es) between the ADRs and the open issues."
  return 1
}

command -v jq >/dev/null || die "jq is required"
command -v gh >/dev/null || die "gh is required"
[[ -d "$ADR_DIR" ]] || die "no decisions directory at $ADR_DIR"

case "${1:-}" in
  show) shift; cmd_show "$@" ;;
  for) shift; cmd_for "$@" ;;
  check) shift; cmd_check "$@" ;;
  *) usage ;;
esac
