---
name: split-work
description: "Split Piled-Up Work: Turn a pile of uncommitted or tangled changes in one checkout into separate branches and pull requests, with nothing lost."
---

# Split Piled-Up Work

For the rare case when several things were built in one checkout without a branch each. Work that starts from an issue never needs this: `/feature` and `/fix` give it a branch and a worktree from the first line.

This skill holds only what the others do not: saving the pile, dividing it, and proving nothing was lost. The commits, the gates and the pull requests are `/commit`'s and `/pr-create`'s.

## Arguments

$ARGUMENTS — optional: the paths or the topic to take out of the pile. With none, the whole pile.

## Instructions

### 1. Look, and change nothing

```bash
git fetch origin main
git status --short
git log --oneline origin/main..HEAD
git diff --stat $(git merge-base origin/main HEAD)
```

Read the whole diff and the new files. The checkout may hold another session's work or local data: what you cannot place is a question for the user, never a thing to move or delete.

### 2. Divide it

Group the changes by what they do, one purpose to a branch, each of which builds and passes its tests alone on `main` or on the branch under it. A file two groups need goes into the branch that comes first. Name what is left over: debug output, dead code, experiments.

Tell the user the division in the chat, as `docs/tech/work-tracking.md` § How it is explained states: what each pull request will do, their order, and what you would throw away. **Wait for the yes.** Until then nothing is written.

### 3. Save the pile

```bash
STAMP=$(date +%Y%m%d-%H%M)
git branch "backup/split-work-$STAMP" $(git stash create)   # HEAD plus every uncommitted change to a tracked file
git ls-files --others --exclude-standard                    # new files are not in it: they stay in this checkout
```

`git stash create` only writes a commit: the checkout stays as it is, and the stash every worktree shares gets no entry. Tell the user the branch's name. Leave the checkout alone until § 5 has passed.

### 4. Build each branch

In the order of § 2, for each branch:

1. Open a worktree and install its packages as `/feature` § 3 does, from `origin/main`, or from the branch it depends on.
2. Bring its changes: a whole file by `git checkout <backup branch> -- <file>` where `main` has not changed that file since, and by hand otherwise; a new file by copying it from the pile's checkout.
3. Leave out what § 2 agreed to throw away, and add what the pile skipped: the tests, the docs of the area, the ADR where one is due.
4. `/commit`, then `/pr-create`. A branch that depends on another is opened as `/pr-create` § 5 *A stacked chain* says.

### 5. Prove nothing was lost

Compare the two changes, not the two trees, since `main` has moved meanwhile:

```bash
git diff --name-only $(git merge-base origin/main <backup branch>) <backup branch>   # what the pile changed
git diff --name-only origin/main...<branch>                                          # for each branch
```

Every file of the pile, and every new file § 3 listed, is in a branch or on the list the user agreed to throw away. For a file split between branches or edited by hand, read both diffs side by side.

Then tell the user what went where. The pile's checkout is cleaned, and the backup branch deleted, only when the user says so.
