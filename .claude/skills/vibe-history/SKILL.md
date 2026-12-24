---
name: vibe-history
description: "Create Proper Commit History: Analyze a large diff and transform it into clean git history with proper feature branches, atomic commits, and PRs."
---

# Create Proper Commit History

Analyze a large diff and transform it into clean git history with proper feature branches, atomic commits, and PRs.

**Precondition:** Code should already be cleaned up and compliant. This command does NOT fix code — it only organizes it into git history. Run `/vibe-cleanup` and `/vibe-compliance` first (or use `/vibe-ship` for the full pipeline).

**Critical rule:** The planning phase (steps 1-4) is entirely READ-ONLY. Do NOT create branches, stash changes, switch branches, or modify the working tree in any way until the user has approved the plan. The current code may be running in production.

## Prerequisites

Read the project's commit conventions:
- `docs/tech/development-guide.md` — commit format, branch naming, granularity rules
- `CLAUDE.md` — commit and PR conventions

## Instructions

### 1. Analyze the full diff (read-only)

Compare current state against the base branch (usually `main`) using only read-only git commands:

```bash
git fetch origin main
git diff origin/main --stat
git diff origin/main --name-status
git log origin/main..HEAD --oneline
```

Read every changed file's diff to understand WHAT each change does. For each file, note:
- What feature/fix/refactor it belongs to
- Whether it's backend, frontend, database, docs, or config
- Dependencies on other changes (does it use a function added in another file?)

**Do NOT run any commands that modify the working tree, index, or branches.**

### 2. Identify logical units

Group changes into coherent branches. Each branch must be:
- **Self-contained**: Compiles and tests pass with just those changes applied to main
- **Single-purpose**: One feature, one fix, or one refactor
- **Dependency-ordered**: If branch B uses code from branch A, A must be created first

Common groupings:
- Backend API endpoint + its route + validation schemas
- Frontend component + its hook + its API integration
- Database schema change + backend migration code
- Refactoring of shared utilities (often a prerequisite branch)
- Documentation updates (can be a separate branch or included per-feature)

**Handle cross-cutting files carefully:** When multiple features modify the same file:
1. Create a "shared infrastructure" branch that goes first, containing the shared file changes
2. Or assign the file to the primary feature and have other branches build on top

### 3. Propose the plan

Present to the user:

**Branch list** (in dependency/merge order):

For each branch:
- Branch name (e.g., `feature/add-hull-editor`, `refactor/shared-image-utils`)
- One-line description
- Files included (list each file)
- Commits it will contain (e.g., "1. Add backend endpoint, 2. Add frontend hook, 3. Wire up UI, 4. Update docs")
- Dependencies (which branches must exist/merge first)
- Any cross-cutting concerns or tricky splits

**Merge order:** Which branch merges to main first, second, etc.

**Flagged items:** Changes that don't fit cleanly anywhere — ask the user where they belong.

**Wait for user approval and adjustments before proceeding.** Nothing has been modified yet — the user can safely cancel at this point.

### 4. Safety checkpoint

**Only after the user approves the plan**, create safety nets before any git modifications:

```bash
# Backup branch: the current commit plus every uncommitted change to a tracked file.
# `git stash create` only writes that commit: the working tree stays as it is, and the
# stash, which every worktree shares, gets no entry.
git branch backup/vibe-history-$(date +%Y%m%d-%H%M) $(git stash create)

# New files are in neither the backup branch nor the patch: list them
git ls-files --others --exclude-standard

# Patch file as last resort
git diff origin/main > /tmp/vibe-history-backup-$(date +%Y%m%d-%H%M).patch
```

Print all backup references so the user knows exactly how to restore:
- Backup branch name
- The new files, which stay in this checkout
- Patch file path

Confirm: **"Safety backups created. Starting branch creation now."**

### 5. Execute branch-by-branch

For each branch in dependency order:

**a. Create the branch:**
```bash
git fetch origin main
git worktree add --no-track -b <branch-name> ~/.cache/wt-<branch-name> origin/main  # or the dependency branch
cd ~/.cache/wt-<branch-name>
```

Work in that worktree, with its packages installed as `/feature` § 3 does: the branch of the main checkout is never switched, since the dev stack serves it. Start every later command with `cd ~/.cache/wt-<branch-name> && …`, as `/feature` § 3 says why.

**b. Apply relevant changes:**
Cherry-pick the specific files/hunks that belong to this branch. Use `git checkout <backup branch> -- <file>` for whole files, copy a new file from the checkout the work started in, and edit by hand for partial file changes. That checkout keeps its uncommitted changes: clean it only when the user says so.

**c. Structure into atomic commits:**
Follow the project's commit conventions:
- Imperative mood title, max 72 characters
- Body explains "what" and "why"
- Granular by layer: backend, frontend, docs as separate commits
- Documentation in dedicated commits
- Sign all commits (`-s` flag)
- Add `Co-Authored-By: Claude <noreply@anthropic.com>` trailer (substitute the actual model name at runtime, e.g. `Claude Sonnet 4.6`)

**d. Verify the branch:**
```bash
npm run check
```
Must pass — the branch must compile on its own. If it fails because the branch depends on another branch's changes, that signals the grouping or dependency order is wrong. Fix it.

**e. Push and create PR:**
```bash
git push -u origin <branch-name>
```

For the chain's **root** branch (based on main), run `/pr-create` — it writes the description from the actual changes, enforces the clean-history gate, and moves referenced issues to 👀 In review on the board. A **dependent** chain member must not go through `/pr-create`'s rebase-onto-main: open its PR by hand with `gh pr create --base <dependency-branch> --head <branch>` (so the PR shows only its own commits), after applying `/pr-create` § 2.5 to that branch too — clean history inspected against **its own base** (`git log <dependency-branch>..HEAD`, and any folding per the stacked-chains rule in `/pr-changes-amend`, never against `main`), and the per-commit tier confirmed on it, measured against its own base — `npm run check -- --base <dependency-branch>` and `TEST_REPORT_LOCAL=1 npm run gates -- run test --affected --base <dependency-branch>`, plus whatever `npm run gates -- run stack --base <dependency-branch>` marks `run here` (#783, #1379; against `main`, the default, the diff would carry the dependency's changes too and ask for lanes this branch never touched). Its slow lanes are CI's, and CI runs only for a pull request based on `main`: a dependent gets them when it is opened or retargeted against `main` after the PR under it merges, and it merges only once every check that ran there is green (`/commit` § 8, with its one exemption) — then fill the same template and do the board move yourself (`scripts/board.sh status <N> "In review"`). In every PR body, reference the related PRs in the chain. Defer `/pr-create` § 8's babysit loop until after § 6's nothing-lost verification — open the whole chain first, then babysit the PRs together.

### 6. Final verification — nothing lost

After all branches are created, verify the combined changes equal the original diff:

```bash
git diff backup/vibe-history-YYYYMMDD-HHMM <top branch of the chain>
```

Compare two commits, never the working tree: the checkout the work started in still holds every change, so against it the diff is always empty. Where the branches are independent, compare each with `origin/main` and check that together they cover the backup's own diff against `origin/main`.

The diff should be empty (or only contain expected ordering differences). The new files § 4 listed are not in the backup: check that each one is in a branch. If changes were lost, identify what's missing and fix it.

### 7. Babysit the chain

The deferral in step 5e resumes here: with the nothing-lost verification done, enter `/pr-create` § "Babysit the PR until it is mergeable" for **every** PR in the chain — watch their checks, answer every review thread, fold fixes into owning commits, and keep the chain's dependency order in mind when rebasing (a fix in the root ripples into the dependents). The command is not finished while any PR in the chain has red checks or unanswered reviewers.

### 8. Summary

Report:
- List of branches and PRs created (with URLs)
- Merge order
- Any items that couldn't be cleanly split
- Backup branch name (can be deleted once all PRs are merged)
- Suggested next steps: "Merge in the suggested order" (the review conversation is already being babysat per step 7)
