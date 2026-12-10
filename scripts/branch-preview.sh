#!/usr/bin/env bash
# A branch's screens, served from its own backend and frontend beside the dev
# stack's (#2966): for a branch whose frontend reads a field or a shape only its
# own backend sends, which the stack's backend, serving main, does not.
#
# The backend runs read-only (PREVIEW_READ_ONLY=1) against the stack's
# database: it starts none of the boot's writers, and its pool cannot write, so
# it never closes the stack's runs, builds or computations nor drains the
# stack's pairing with the branch's code. It runs with no AI key, since a call
# it made could not be recorded against the spending limit. Signing in and
# refreshing the session go to the stack's own backend, which can write them.
#
#   scripts/branch-preview.sh     backend on 3091, frontend on 5181; Ctrl-C stops both
#
# Run from a checkout or worktree of the branch on the stack's machine, with
# its backend and frontend dependencies installed. The stack's settings are
# read from the main checkout's .env (STACK_ENV_FILE names another);
# BRANCH_API_PORT moves the backend off 3091, BRANCH_PORT the frontend off 5181.
# See docs/tech/development-guide.md § Looking at a branch's screens.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
stack=$(git worktree list --porcelain | awk 'NR == 1 { print $2 }')
env_file=${STACK_ENV_FILE:-$stack/.env}
api_port=${BRANCH_API_PORT:-3091}

if [ ! -f "$env_file" ]; then
  echo "No $env_file: the stack's database settings are read from it (STACK_ENV_FILE names another)." >&2
  exit 1
fi
case $api_port in
  3000 | 3001 | 5173 | 5174 | 5181)
    echo "Port $api_port belongs to the stack, the test stack or the branch's frontend; choose another BRANCH_API_PORT." >&2
    exit 1
    ;;
esac

cd "$root/backend"
PREVIEW_READ_ONLY=1 BACKEND_PORT="$api_port" NODE_ENV=development \
  OPENAI_API_KEY='' JEV_API_KEY='' ANTHROPIC_API_KEY='' \
  npx tsx --env-file="$env_file" src/index.ts &
backend=$!
trap 'kill "$backend" 2>/dev/null || true' EXIT INT TERM

for _ in $(seq 90); do
  if curl -sf "http://localhost:$api_port/health" > /dev/null; then break; fi
  if ! kill -0 "$backend" 2> /dev/null; then
    echo "The branch's backend stopped before it answered; its log is above." >&2
    exit 1
  fi
  sleep 1
done
if ! curl -sf "http://localhost:$api_port/health" > /dev/null; then
  echo "The branch's backend did not answer on $api_port within 90 s." >&2
  exit 1
fi

cd "$root"
BRANCH_API="http://localhost:$api_port" BRANCH_AUTH_API="${BRANCH_AUTH_API:-http://localhost:3001}" \
  npm run dev:frontend:branch
