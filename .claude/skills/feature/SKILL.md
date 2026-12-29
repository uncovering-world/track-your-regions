---
name: feature
description: "Work on a Feature: Work on a feature or enhancement from a GitHub issue."
---

# Work on a Feature

Work on a feature or enhancement from a GitHub issue. Features require proper planning before implementation — this command reads the issue, explores the codebase, and plans before it builds.

## Arguments

$ARGUMENTS — required: GitHub issue number.

## Prerequisites

Before starting, read `docs/tech/development-guide.md` — it defines the project's code organization conventions, file size rules, reuse-first principle, commit format, and documentation requirements. All work must follow these rules.

## Instructions

### 1. Load the issue

```bash
gh issue view $ARGUMENTS --json number,title,body,labels,comments
```

If the issue doesn't exist or isn't open, tell the user and stop.

Also glance at its type, fields and place in the hierarchy — Size calibrates how much planning the work deserves, AI fit says whether product/design calls should be expected mid-way (Pair) or the issue is specced end-to-end (Agent-ready), and the type says whether this is a thing to build at all:

```bash
gh api repos/uncovering-world/track-your-regions/issues/$ARGUMENTS/issue-field-values \
  --jq '.[] | "\(.issue_field_name): \(.single_select_option.name)"'
gh issue view $ARGUMENTS --json state,issueType,parent,subIssues,blockedBy,milestone
```

The fields live on the issue itself (`repo` scope), so this read never depends on the project. `state` is the open-issue gate from step 1 made checkable: stop unless it is `OPEN`.

- **An Epic is decomposed, never worked on directly**, blocked or not, its slices carrying its blockers. Follow [epic.md](epic.md) in this skill's directory: it reads the slice list, reconciles the ledger marks (`→ #N`) with the sub-issues that exist, and files the slices still missing. Then stop: no branch and no code come from an Epic.
- **Any other issue with an entry `state == OPEN` in `blockedBy` is not ready**: name the blocker and stop.
- **A `parent`** means the work is one slice of a larger issue: read the parent's body too, since the shape of the whole decides the shape of the slice.

### 2. Understand the requirements

- Read the issue title, description, and **all comments** carefully — the thread is part of the issue, not decoration. A later comment can add a requirement, narrow the scope, or update the premise the body rests on; where the two disagree, the newest statement that names its evidence wins and the body is what went stale
- Extract specific requirements and acceptance criteria
- Note any subtasks or checkboxes in the issue body
- Identify which parts of the system are affected (frontend, backend, database, etc.)

### 3. Create a branch

First, read the issue's board Status (`project` scope; when it cannot be read, say so and go on as for a new start):

```bash
gh issue view $ARGUMENTS --json projectItems --jq '.projectItems[].status.name'
```

If it is ⏳ Waiting, the issue was started already and what it waited on has now arrived. Resume it, never re-start it: read the issue's thread and its queue item for where it stopped, reuse its branch when one is open (skip the new branch below), and move it back to 🏗 In progress. Otherwise:

```bash
git fetch origin main
git worktree add --no-track -b feature/$ARGUMENTS-<short-slug> ~/.cache/wt-$ARGUMENTS origin/main
cd ~/.cache/wt-$ARGUMENTS
for d in . packages/shared backend frontend; do npm ci --prefix "$d" --no-audit --no-fund || break; done
```

Work in that worktree, never by switching the branch of the main checkout: the dev stack serves it and other sessions read it. When the session already stands in a worktree of its own, create the branch there from `origin/main`.

**Start every later command with `cd ~/.cache/wt-$ARGUMENTS && …`**, and give file tools absolute paths in the worktree. Claude Code returns the shell to the session's own folder after each call, so a `cd` on its own does not last, and the next gate or commit would run in the main checkout.

What a new worktree lacks, and what follows from it:

- **Packages.** The gates need them, so each worktree gets its own `node_modules`, never links to another checkout's. A change to Python also needs `npm run setup:py:dev` there.
- **`docs/local/`**, which is ignored. The issue's plan is read and written in the main checkout, the first path `git worktree list` prints.
- **The dev stack.** A measurement `npm run gates -- run stack` marks `run here` needs the branch in the checkout the stack serves: ask the stack's keeper for it (`CLAUDE.md` § Task Board & Issues), never switch that checkout yourself.
- **An upstream.** `--no-track` keeps `origin/main` from becoming it; the first push sets the right one (`git push -u origin <branch>`).

Once the pull request has merged, remove the worktree with `git worktree remove ~/.cache/wt-$ARGUMENTS`.

Use a short slug derived from the issue title (e.g., `feature/200-dark-mode`).

Mark the issue as being worked on:

```bash
scripts/board.sh status $ARGUMENTS "In progress"
```

The board update is best-effort: if it fails because the token lacks the `project` scope, run `gh auth refresh -s project` (or note the miss and continue) — it must not block the work itself.

### 4. Plan

Plan before any code, and without the harness's plan mode, since leaving it asks for the plan's approval. To plan:

- **Read `docs/tech/development-guide.md`** to understand where new code should live and how to organize it
- **Read the area docs** `CLAUDE.md` § Required Reading by Area names for what the feature touches, and `docs/tech/geometry-columns.md` for geometry, triggers or simplification. Read **all** that apply: most features touch 2-3 areas

- **Find the ADRs this issue is built to.** The issue names them in its body's `**Built to:**` line (`docs/decisions/README.md` § An ADR names the issues built to it). Ask for the issue, and for its parent when it has one:

  ```bash
  scripts/adr-issues.sh for <issue> <parent>   # with no parent: scripts/adr-issues.sh for <issue>
  ```

  It prints two lists, each ADR with its Status, and they are read differently:
  - **"is built to"** is the issue's line: these ADRs are its design, a Draft included (the pull request that finds a Draft wrong amends it).
  - **"is mentioned by"** is a search of the ADRs' text for the number. It finds an ADR the line forgot, and also every ADR that names the issue in passing. An ADR that only mentions the issue is not its design: read why it names it before following it.

  **Read each ADR's Status before its decisions.** A `Superseded by ADR-XXXX` one is followed through to the ADR that replaced it, and is not the design. One whose Status says a decision is narrowed or replaced by another ADR is read together with that one, and the later ADR stands for the decisions it names (ADR-0214 is printed for #2128, and its Status hands decisions 1 and 3 to ADR-0217). Then look through the index (`docs/decisions/README.md`) for any other ADR about the area. Name each in the plan ("This follows ADR-0217 decisions 1 to 3").

  **A disagreement stops the work until it is decided.** Compare the issue's body and its comments with each ADR it is built to. Neither outranks the other: the issue may hold an argument, a measurement or a named case the ADR never saw, and the ADR a reason the issue never read. Where they say different things, do not pick one, and do not rewrite either to match the other:
  1. analyse it before raising it (`docs/decisions/README.md` § An ADR names the issues built to it; the same four steps hold for any mismatch between two records of intent):
     - walk it on a real named case, and say what each side would show the person;
     - look for what decides it: the code, the linked issues, the ADR's alternatives, the vision, a read-only measurement where a number settles it;
     - judge it from each role that bears on it: at least the seasoned traveller, the product manager and the engineer (`CLAUDE.md` § Three Chairs), plus the curator or privacy where they matter;
     - give one verdict, with its confidence and the strongest argument against it;
  2. post it as a comment on the issue, so the question outlives this session: the issue's sentence and the ADR's decision, both quoted, then that analysis and the verdict;
  3. ask it now, in the chat, as `docs/tech/work-tracking.md` § How it is explained says: the named case, what each side would do there, your verdict, one question;
  4. wait for the user's decision. Then change the side it names: correct the issue's body, or put the ADR's amendment (a Draft, in place) or an ADR that narrows or supersedes it (an Accepted one) into this work's plan and pull request. Record the decision and its reason on the issue and, where the ADR changes, in the ADR.

  Where the two agree and only the link is missing, add the issue's `**Built to:**` line without asking. The ADR is not edited for it.
- Explore the relevant parts of the codebase
- Understand existing patterns and architecture
- **Search for existing code to reuse** — check shared utilities, hooks, and components before planning new ones (see "Reuse Before You Create" in the development guide)
- Check `docs/local/plans/<N>-*.md` for this issue's plan (`<N>` is the issue number). When the plan is worth writing down, write it there under that name, never anywhere else and never committed (`docs/README.md` § Where things live)
- Check `docs/vision/vision.md` for relevant user stories
- Check `frontend/src/components/shared/` for reusable components
- Design the implementation approach
- Identify files to create/modify — **flag any file that would exceed ~500 lines** and plan how to split it
- Consider edge cases and security implications
- **If the feature involves an architectural choice** (new library, schema pattern, API convention, or hard-to-reverse decision) — include a new ADR in the plan (see `CLAUDE.md` § Architecture Decision Records)
- **If the feature gives a rule a new owner** (a slice of #788, or any shared module, route declaration, writer module, generated type or trigger that now states a rule other code stated on its own) — the plan names the guard it deletes: a parity test that reads source, a duplicated constant or type, a handwritten adapter, a lint rule, a line of the review bot's twin list. Where one cannot go yet, the plan names the follow-up issue that owns it and the dependency that blocks it now. A plan that deletes nothing is adding a layer, not a migration — say so to the user before proceeding (`docs/tech/development-guide.md` § A migration deletes what its owner replaced)

**Who the plan waits for** (`docs/tech/work-tracking.md` § What the maintainer looks at):

- **An issue labelled `maintainer-check` (or whose parent Epic is), in a queue or not**: the maintainer's yes, before any code.
- **A feature started outside a queue**: the yes of the user who started it, before any code.
- **Any other item of the queue this session works**: nobody. Go on to § 5.

Where it waits, say in the chat what will be built, the way that section's *How it is explained* states. The plan is your own notes: never paste it, and never ask anybody to read its file.

### 5. Implement

**Wikidata silent or wrong**, met while measuring or building, is written down with `node scripts/wikidata-finding.mjs add` (`docs/tech/work-tracking.md` § What Wikidata lacks or has wrong).

- **If a screen that exists will change, take its *before* picture first** (`docs/tech/development-guide.md` § Screenshots in a pull request) and keep it in a scratch directory of your own, outside the checkout, where `/pr-create` finds it
- **If the look of a screen is still to be chosen**, choose it first, as step 1 of § The screen is checked before the pull request there says
- **If a rule of the catalogue changes** (what a run admits, matches, joins or writes, or what a reader is offered), the plan names the sources it reaches and the comparison with the lists, `/lists-compare`, which is made before the pull request opens (ADR-0308)
- Implement the feature following the plan
- Follow the code organization conventions in `docs/tech/development-guide.md`:
  - **Reuse first** — use existing utilities, hooks, and shared components
  - **Keep files small** — extract hooks/sub-components proactively if a file approaches ~500 lines
  - **Barrel exports** — if adding to a controller directory, update `index.ts`
  - **Co-locate** — keep extracted hooks/types near the component they serve
- Add proper input validation (Zod schemas for new endpoints)
- Add auth middleware where needed

### 6. Verify

**If a screen changes, check it on its own pictures** (`docs/tech/development-guide.md` § The screen is checked before the pull request): awkward real data, looked at with your own eyes, then the design skills that section names, and fix what they find.

Run the gates this change asks for — `npm run check` is the fast tier, and it
reads `scripts/gates.mjs` to decide which of them the diff touched (ADR-0062):

```bash
npm run check                  # the fast gates this change asks for
TEST_REPORT_LOCAL=1 npm run gates -- run test --affected   # the unit lanes it asks for, narrowed to the specs it reaches
```

Fix any lint or type errors. `npm run gates` on its own lists every gate with
the reason each skipped one was skipped, so "nothing ran" is a sentence you can
check rather than a silence.

### 7. Update documentation

Features always require doc updates:

- **`docs/tech/`** — create or update technical documentation for the feature
- **`docs/vision/vision.md`** — update if the feature is user-facing
- **`docs/local/plans/<N>-*.md`** — the plan is not committed; what it holds and this branch does not build is filed as issues when the PR is reported (`/pr-create` § Done)
- **`docs/security/`** — update if the feature touches auth, new endpoints, or input surfaces
- **`docs/decisions/`** — if the plan included a new ADR, create the file and update the index

### 8. Commit and summarize

Commit the changes following the conventions in `docs/tech/development-guide.md`:
- **Granular commits** — split into multiple well-scoped commits (backend, frontend, docs separately)
- **Title + body** — every commit needs an imperative title and a body explaining what and why
- **Docs in dedicated commits** — documentation updates are separate from code commits

Then summarize what was built and suggest:
- **If the branch gave a rule a new owner**: run `/refactor-check` first — it finds the guards the owner made obsolete and drafts the paragraph of the pull request that names what was deleted
- **To create a PR**: run `/pr-create` — it writes the description, references the issue (`Closes #$ARGUMENTS`, or `Part of #$ARGUMENTS` if partial), enforces the clean-history gate, and moves every referenced issue to 👀 In review on the board
- **To continue work**: list any remaining items from the issue that weren't addressed

### 9. Babysit the PR

Once a PR exists, the work is not done until it is mergeable. Follow `/pr-create` § "Babysit the PR until it is mergeable": watch the checks, answer every review thread, fold fixes into their owning commits via `/pr-changes-amend`, and rebase when main conflicts with the branch (§ Conflicts and staleness) — until checks are green and reviews are addressed.
