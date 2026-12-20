#!/usr/bin/env bash
# Put a pull request in main's merge queue, bound to the head that was checked.
#
# Usage:
#   scripts/pr-enqueue.sh <pr-number> <head-sha>
#
# <head-sha> is the full head commit the merge decision was made on: the one
# `/pr-create` § 8 *Done* read green and clean. GitHub refuses the entry when
# the pull request's head has moved since, so a push that lands between the
# check and the merge is never merged unread.
#
# This is how a pull request merges here, not `gh pr merge`: on a branch with a
# merge queue gh goes through auto-merge, and auto-merge is off on this
# repository, so it fails. The queue rebases the pull request onto main with
# whatever is queued ahead of it, runs the required checks on that commit and
# merges it when they pass (docs/tech/gates.md § Before merging). The merge is
# done when `gh pr view <pr-number> --json state` says MERGED; the merged sha is
# then `gh pr view <pr-number> --json mergeCommit --jq .mergeCommit.oid`.
set -euo pipefail

usage() {
  echo "usage: scripts/pr-enqueue.sh <pr-number> <head-sha>" >&2
  exit 2
}

[[ $# -eq 2 ]] || usage
pr="$1"
sha="$2"
[[ "$pr" =~ ^[1-9][0-9]*$ ]] || { echo "pr-enqueue: not a pull request number: $pr" >&2; usage; }
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "pr-enqueue: not a full commit sha: $sha" >&2; usage; }

id=$(gh pr view "$pr" --json id --jq .id)

# The single quotes are deliberate: $id and $oid are GraphQL variables, bound by -f below.
# shellcheck disable=SC2016
query='mutation($id: ID!, $oid: GitObjectID!) {
  enqueuePullRequest(input: {pullRequestId: $id, expectedHeadOid: $oid}) {
    mergeQueueEntry { position state }
  }
}'

gh api graphql -f query="$query" -f id="$id" -f oid="$sha" \
  --jq '.data.enqueuePullRequest.mergeQueueEntry | "#'"$pr"' queued at position \(.position) (\(.state))"'
