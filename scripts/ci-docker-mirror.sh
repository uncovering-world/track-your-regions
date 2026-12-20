#!/usr/bin/env bash
# Point a CI runner's Docker daemon at Google's Docker Hub mirror, mirror.gcr.io,
# before the job pulls or builds anything (#3123).
#
# Every Docker Hub image a CI job pulls - the node and python bases, postgis, the
# scanners and the linters - draws on one account's pull budget when it comes from
# Docker Hub, since the jobs log in (docs/tech/gates.md § How CI applies the
# map). One full run spends a large share of that budget, so a busy hour spent it
# all and failed whole runs on 429. With the mirror set, the daemon asks
# mirror.gcr.io first, which holds the same manifests under the same digests and
# counts against no budget of ours, and falls back to Docker Hub for anything the
# mirror does not answer. The builds take it too: ci.yml sets up no buildx builder,
# so `docker compose build` resolves each FROM through this daemon.
#
# The image references do not change and their digests stay pinned: a digest names
# the content, whichever registry serves it.
#
# Runs on a GitHub-hosted runner only: it rewrites /etc/docker/daemon.json and
# restarts the daemon, so it is never run on a host whose containers matter.
set -euo pipefail

if [[ "${GITHUB_ACTIONS:-}" != "true" ]]; then
  echo "ci-docker-mirror: runs on a CI runner only (it restarts the Docker daemon)" >&2
  exit 2
fi

conf=/etc/docker/daemon.json
mirror=https://mirror.gcr.io

current='{}'
if sudo test -s "$conf"; then
  current=$(sudo cat "$conf")
fi
jq --arg m "$mirror" '.["registry-mirrors"] = (((.["registry-mirrors"] // []) + [$m]) | unique)' <<<"$current" \
  | sudo tee "$conf" >/dev/null
sudo systemctl restart docker

# The daemon reports its mirrors with a trailing slash; a restart that did not take
# the setting leaves the job on Docker Hub's budget, which is the failure this
# exists to end, so it stops the job rather than carrying on quietly.
mirrors=$(docker info --format '{{json .RegistryConfig.Mirrors}}')
if [[ "$mirrors" != *"mirror.gcr.io"* ]]; then
  echo "::error::the Docker daemon did not take mirror.gcr.io as its registry mirror (mirrors: $mirrors)"
  exit 1
fi
echo "Docker Hub pulls go through $mirror first (mirrors: $mirrors)"
