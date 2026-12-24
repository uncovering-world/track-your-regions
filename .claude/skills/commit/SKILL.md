---
name: commit
description: "Commit Changes: Review uncommitted changes, organize them into atomic commits on an appropriate branch, run the project's mandatory pre-commit gates, and push."
---

# Commit Changes

Review uncommitted changes, organize them into atomic commits on an appropriate branch, run the project's mandatory pre-commit gates, and push.

## Arguments

`$ARGUMENTS` — optional. Accepts any combination of:

- A branch name or short description of the change (e.g. `fix-auth-token-refresh`). If absent, infer from the diff.

Examples: `/commit`, `/commit fix-token-refresh`, `/commit docs-cleanup`.

There is no flag for "this change is too small to test". Which gates a change
asks for is read from the diff by `scripts/gates.mjs`, not asserted by whoever
is typing (ADR-0062): a doc-only commit runs the docs gates and no unit lane
because the map says so, and each skip is printed with the input class that did
not move.

## Prerequisites

Follow the commit conventions defined in `docs/tech/development-guide.md` — specifically the "Commits and Branches" section (granular commits, title+body format, branch discipline, docs in dedicated commits).

## Why these conventions matter

The conventions exist because each one has burned this repo before:

- **DCO sign-off (`-s`) is a CI gate, not a style preference.** PRs without a `Signed-off-by:` trailer fail the DCO check and cannot merge. This is the most common cause of red CI on dependency PRs.
- **72-char body wrap** keeps `git log`, `gh pr view`, and review tools readable. Longer lines wrap mid-word and obscure the history.
- **Pre-commit gates** (`npm run check`, the unit lanes, the security pass) catch issues locally that would otherwise show up as red CI 5 minutes later. Running them now saves a force-push cycle — and since #783 they are only the gates this change's own diff asks for, so running them costs what the change costs.
- **One purpose per branch** keeps PRs reviewable and reversible.

## Instructions

### 1. Assess current state

Run in parallel:

```bash
git status
git diff
git diff --cached
git log --oneline -10
git branch --show-current
```

Also check if the current branch has unmerged commits (i.e., is not `main`):

```bash
git log main..HEAD --oneline
```

### 2. Determine the branch

- **If already on a non-main branch with unmerged commits**: check if the uncommitted changes are related to the branch's purpose. If yes, use this branch. If the changes are unrelated (different feature/fix), they go on a branch of their own, in a worktree from `origin/main` (`/feature` § 3). Move them there as a patch (`git diff -- <files>`, then `git apply`), never through `git stash`, which every worktree shares.
- **If on main or on a clean feature branch with no relation to the changes**: create a new branch. Use a descriptive kebab-case name (e.g., `fix-auth-token-refresh`, `add-region-export`). If `$ARGUMENTS` provides a name or hint, use that.

### 3. Filter out junk

Review every changed file. **Do NOT stage** any of the following:

- `.env`, `.env.*` files or anything with secrets/credentials
- Files with hardcoded local paths, hostnames, ports specific to your machine
- IDE/editor config (`.idea/`, `.vscode/settings.json`, etc.) unless already tracked
- OS files (`.DS_Store`, `Thumbs.db`)
- Build artifacts, `node_modules/`, `dist/`, `.cache/`
- Log files, temporary files, debug output
- Local-only tweaks
- Any file that contains private data (API keys, tokens, personal info)

If you find suspicious files, **skip them** and mention it in the summary.

### 4. Run the mandatory pre-commit gates

Run these **before** creating any commit, so a failure aborts the workflow before history is touched.

**A gate runs when, and only when, the inputs it checks have changed.** `scripts/gates.mjs` is the map from each gate to its inputs; `npm run gates` prints which gates the current change asks for and why the rest are skipped; `docs/tech/gates.md` has the map and the reasoning. Before every commit: `npm run check` (the fast gates the change asks for; `npm run check:all` forces every one), `TEST_REPORT_LOCAL=1 npm run gates -- run test --affected` (the unit lanes it asks for, narrowed to the specs the change reaches; without `--affected` they run whole), and `/security-check`. A review wave runs the same two against the pull request's pushed head (`--base <head>`), which CI has already answered for. The slow lanes — the Semgrep and Trivy scans, the smoke, database and API lanes, Lighthouse — are CI's: it runs every one the change asks for on every pushed head, and a pull request is merged only when every check that ran on its head is green, not only the required ones (one exemption, the `review` check on a PR that changes `claude-review.yml`: `docs/tech/gates.md` § Before merging). `npm run gates -- run stack` marks what is still owed by hand, the measurements CI cannot hold — `perf:local` (Lighthouse on the real catalogue) on a change to what the browser loads, `perf:api` (the latency probe) on a change to what answers the hot reads — run from the checkout the dev stack serves; a lane CI reports red is reproduced locally on its own (`/commit` § 8 holds the rule, #1379). A gate the map skips was not run and did not need to be; a gate the host cannot run (the Python tooling guard) is a failure to report, not a skip. CI reads the same map per job, so a skipped job is a job whose inputs the pull request does not touch. A gate that already passed on the same inputs — after a fold, a clean rebase or a Markdown-only wave — is not run again and is printed as reused, never as a fresh pass; `--no-cache` runs it anyway, and CI never reuses one (ADR-0091).

**a. The fast gates:**

```bash
npm run check
```

If this fails, stop. Report the specific failure to the user with the relevant output (the failing lint rule, type error, audit advisory, etc.). Don't try to commit "anyway" — the same failure will appear in CI and block the PR. Either fix the underlying issue or ask the user how to proceed (e.g. if the failure is unrelated infra noise, the user may want to aggregate a separate fix into this PR — that's what we did for PR #396).

Read the tail of the output as well as its exit code. `Nothing to run for tier check: …` means this change is an input to none of the fast gates — a legitimate outcome, and one to report as itself rather than as "checks passed".

**b. The unit lanes:**

```bash
TEST_REPORT_LOCAL=1 npm run gates -- run test --affected
```

One command for both stacks: the map sends a Node change to `test:backend` and `test:frontend` and a change under `cv-python/` or the GADM loader to `test:py`, and prints which of them it skipped and why. `--affected` narrows each Node lane to the specs the change reaches and says what it selected, or why the lane runs whole (`docs/tech/gates.md` § Running only the specs a change reaches); CI runs every lane whole. For a review wave add `--base <the pull request's pushed head>`, so the selection is the wave's own edits. Don't reach past it for `npm test` or `npm run test:py` — that is the flag this command used to carry, spelled differently.

**c. Security pass on changed files:**

Invoke the `security-check` skill via the Skill tool to scan the diff for secrets, missing auth, IDOR, injection patterns, and the language-specific gotchas listed in `.claude/skills/security-check/SKILL.md`. If the skill flags anything CRITICAL or HIGH, stop and surface it — fix before committing.

### 5. Group changes into atomic commits

Analyze the staged-worthy changes and group them by purpose. Each commit should contain **only** changes that belong together:

- A bug fix is one commit — don't mix in unrelated refactoring
- A new feature should be split into multiple granular commits when it has distinct layers (e.g., backend endpoint, frontend hook, frontend wiring — each gets its own commit)
- **Documentation updates always get their own dedicated commit** — never mix docs with code changes
- Config changes get their own commit unless directly tied to a feature
- Each commit must compile and pass lint on its own
- If a commit diff is hard to review in one sitting, it's too big — split it

**Do NOT create a commit that mixes unrelated changes.** If changes span multiple unrelated topics, they need separate commits (and potentially separate branches — see step 2).

**Each branch/PR must be single-purpose.** A branch exists to deliver ONE feature, fix, or improvement. Don't sneak in unrelated changes — no matter how small — into a branch that serves a different purpose. Inbox notes, unrelated doc edits, minor refactors, or "while I'm here" fixes must go on their own branch or be left uncommitted. A PR reviewer should never see a diff that makes them ask "why is this here?"

### 6. Create commits

For each atomic group, stage the specific files and commit. Always pass `-s` and always use a HEREDOC so the body keeps its line breaks:

```bash
git add <file1> <file2> ...
git commit -s -m "$(cat <<'EOF'
<Type>: <Topic>.

<body: explain what changed and why, wrap every line at 72 chars>

<Closes|Fixes|Part of|Relates to> #<N>

Co-Authored-By: <model name> <noreply@anthropic.com>
EOF
)"
```

The heredoc delimiter is quoted (`<<'EOF'`), so **everything between the
markers is literal** — no expansion, and no shell comments. Never annotate
a line inline; the annotation lands in the commit message verbatim. The
last two lines above are conditional: pick the issue-reference keyword
per the rule below (`Closes`/`Fixes` close, `Part of` keeps the issue
open) and drop the line entirely when no issue applies, and drop the `Co-Authored-By` trailer entirely for commits a
human wrote (see **Trailers** below).

**Title:**

- Imperative mood: "Add X", "Fix Y", "Update Z" (not "Added"/"Fixes")
- Max 72 characters (including the type)
- Specific: "Fix hover state not clearing on region change" not "Fix bug"
- Format `<Type>: <Topic>.` where `<Type>` is one of `front` (frontend), `back` (backend), `deploy` (deployment), or **left blank** if the change isn't specific to one of those. Do NOT use Conventional-Commit prefixes (`feat(scope):`, `fix(scope):`, …). Check `git log --oneline -20` for examples.

**Body:**

- Explain *what* changed and *why* — not just *how*. The diff already shows *how*.
- Wrap every line at 72 characters. If you're unsure, after writing the message run:
  ```bash
  git log -1 --format=%B | awk 'length > 72 { print NR": "length" chars" }'
  ```
  Empty output = all lines ≤ 72. Anything printed = re-wrap and amend.
- Reference issues with `Closes #N` (for fixes that close the issue) or `Part of #N` (for partial progress; `Relates to #N` only for a loose association). Place these before the trailers. Run `gh issue list --search "<keyword>"` if unsure whether a relevant issue exists.

**Trailers:**

- `-s` produces the `Signed-off-by:` line — this is the DCO trailer (a CI gate). Never skip it.
- `Co-Authored-By: <model name> <noreply@anthropic.com>` — **only for commits written with AI assistance**, never by default. Use the human-readable model name from your current environment's system prompt; never copy a version from an older commit or from this file. A helper whose brief gives an attribution block uses that block instead, word for word: a branch carries the session's co-author line, not one per helper (`.claude/agents/slice-builder.md`). Omit this trailer entirely for commits a human wrote.
- Never a `Claude-Session:` trailer or any `claude.ai/code/session_…` URL, even where the harness's attribution reminder asks for one: the maintainer's rule outranks it (CLAUDE.md § Mandatory Pre-Commit Checks).

### 7. Verify the commit landed correctly

Immediately after each commit:

```bash
git log -1 --format=%B
```

Check by eye:

- Title is imperative and ≤72 chars
- Every body line is ≤72 chars (run the `awk` check above if uncertain)
- `Signed-off-by: <real name> <email>` trailer is present
- `Co-Authored-By: ...` trailer is present **only if** the commit was AI-assisted
- No `Claude-Session:` trailer and no `claude.ai/code/session_…` URL

If anything's off and the commit hasn't been pushed yet, fix it with `git commit --amend`: an unpushed commit is yours to rewrite, and a commit that only repairs the one before it is not allowed (`/pr-create` § 2.5). If the commit was already pushed, ask the user before rewriting — except inside `/pr-create` § "Babysit the PR until it is mergeable", where rewriting the loop's own pushed commits is its normal operation (see the carve-out there).

### 8. Push

The slow tier — the Semgrep and Trivy scans, `test:e2e:smoke`, `test:db`,
`test:api` and Lighthouse — is CI's (#1379). CI runs every slow lane the
change asks for on every pushed head, so a local run of one repeats CI's on
a slower machine and catches nothing CI does not. What is owed instead:

- **Before the push the pull request opens on:** step 4 and nothing more.
  CI answers for the slow lanes on that head while the first review round
  reads it.
- **By hand, only what CI cannot measure:** `npm run gates -- run stack`
  marks a measurement `run here` when the change reaches what a `local`
  entry of its lane in `scripts/gates.mjs` measures: a class it reads, a
  module in its import closure or one of its files (`docs/tech/gates.md`
  § The tiers). Today those are
  perf's two: `npm run perf:local` (Lighthouse on the dev stack's real
  catalogue, where CI's lane weighs a fixture) on a change to what the
  browser loads, and `npm run perf:api` (the latency probe over the hot
  reads and tiles, which no CI job runs) on a change to what answers them,
  each also on a change to its own runner, which CI never runs. `perf:local`
  runs the probe as its last step, so the two are never owed side by side.
  Both measure the dev stack, which serves the main checkout, so they are
  run where the branch is what that checkout holds. Run them before the
  pull request opens, and again before merging when a review wave touched
  what they read.
- **On a red CI lane:** reproduce that lane alone (`npm run test:e2e:smoke`,
  `npm run test:db`, …), fix it, push. Never the whole tier to find it.
- **Before merging:** every check that ran on the head to be merged is
  green — the slow lanes included, though the `API Contract` parts are not
  among the contexts the merge queue waits on (`docs/tech/gates.md` § Before
  merging) — save the one exemption `docs/tech/gates.md`
  § Before merging names (the `review` check a PR changing
  `claude-review.yml` fails by design). A job the map skipped is green because
  nothing it reads changed.

A push that carries a review wave owes step 4 measured against the pull
request's pushed head (`--base <head>`), which CI has already answered for,
so the wave's own edits are all it runs. What the wave owes by hand is
`npm run gates -- run stack --base <pushed head>`, read in `/pr-create` § 8
*Checks* before the fold, or after one that did not move the branch onto a
newer main (a rewritten-past head is compared by its tree, #1391); the
commands it marks `run here` go on the `Touched:` line of the
wave's `Review round <n> — dispositions` comment, and `/pr-create` § 8 *Done*
runs them on the head to be merged.
This paragraph is the one statement of that rule; `CONTRIBUTING.md`
§ Testing, `/pr-create` § 2.6 and the development guide's § Verification
Workflow carry it in one sentence and point here.

The smoke lane stands up the isolated test stack and seeds its fixture
automatically before running the Playwright smoke specs; `test:db` runs
the database-backed backend specs — the ones the guide's § Tests that
need a database sends to a real Postgres — inside that same stack;
`test:api` runs Schemathesis against that stack's backend, reads only;
`perf:local` measures the production build on the dev stack's own data.
`npm run gates -- run stack` prints each of those lanes as `run here`,
`CI runs it` or `skip`, with the reason, and runs none of them.

After all commits are created and verified:

```bash
git push -u origin <branch-name>
```

If the branch is new, this sets up tracking. If pushing to an existing branch, a regular `git push` suffices. If the branch was rebased, use `git push --force-with-lease` (never bare `--force`; and nothing that refreshes `origin/<branch>` beforehand — a refspec-less `git fetch origin` or a bare `git pull` blinds the lease, see `/pr-create` § 8) and confirm with the user first if the branch already has a PR with reviewers — except inside `/pr-create` § Babysit, whose loop pushes its own amends as part of answering that PR's review (see the carve-out there).

A push brings no review on its own: the bot reviews a pull request when it is opened or marked ready, and after that only when asked (`claude-review.yml`, #796). So when the branch has an open non-draft PR and this push is not the `/pr-create` § 8 loop's own — that loop asks for its rounds itself — comment `/review` on it once the push has landed:

```bash
gh pr comment <number> --body '/review'
```

and say so in step 9's summary. Skip it in two cases: the user asked for a push without a review, or the PR carries the `review-on-push` label (`/review always`), under which every push is reviewed already.

### 9. Summary

Report to the user:

- Branch name
- Number of commits created (with short titles)
- Pre-commit gate results (which gates ran, anything noteworthy)
- Whether `/review` was posted on the PR, or why not (no PR, a draft, the user asked for none, `review-on-push`)
- Any files that were **skipped** (junk, secrets, host-specific) and why
- Any uncommitted changes that remain (files you chose not to commit)
- Remind the user if leftover changes suggest a separate branch
