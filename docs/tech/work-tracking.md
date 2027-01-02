# Work tracking

How work is tracked in this repository: the org project board, the metadata each issue carries, how work is picked, the queues the sessions work from, and how a new issue is written. `CLAUDE.md` § Task Board & Issues holds the short form an agent reads first; this is the full statement, and the board's own README (on the board, https://github.com/orgs/uncovering-world/projects/2) holds the semantics of each field.

Every open issue belongs on the org project board — https://github.com/orgs/uncovering-world/projects/2 — (placement is best-effort: `board.sh add` reports a miss, and `/issues` surfaces off-board issues) and carries GitHub-native metadata on the issue itself (full semantics in the board README): a **type** (Bug / Feature / Task, or **Epic** for an umbrella that is decomposed into sub-issues and never worked on directly), the org **issue fields** **Priority** (Urgent / High / Medium / Low), **Size** (Tiny → X-Large, ≈1–8 points; `board.sh` takes the literal option words), **Theme** (product area) and **AI fit** (Agent-ready — specced end-to-end for an autonomous session / Pair — product calls expected midway / Human-led — the maintainer leads: product decisions, manual testing, external accounts), a **parent** when it is one slice of an epic, **blocked-by** dependencies, and the **milestone** when it belongs to the next goal. The board's one field of its own is **Status** (🆕 New → 📋 Backlog → 🏗 In progress → ⏳ Waiting → 👀 In review → ✅ Done). **⏳ Waiting** is started work whose next step is not ours to take now: a measurement, the maintainer's answer or another issue. An issue in Waiting names what it waits on and the event that ends the wait, on the issue or on its queue item. Work that is parked rather than waiting goes back to 📋 Backlog, with a `deferred` line in its queue that gives the reason. A blocker of an issue that has not started is a blocked-by link, and the issue stays in 📋 Backlog. A merged pull request never leaves its issue in 👀 In review. `scripts/board.sh` adds issues and sets fields, Status and type by name; parents, blockers and milestones go through `gh issue edit`. Only Status and the placement on the board need the `project` token scope (`gh auth refresh -s project`; without it the fielded `board.sh add` still sets the fields and exits 2 for the missed placement, while the fieldless form has no fields to set and exits 1); everything else needs `repo` plus `read:org` (the default `gh auth login` grant — `board.sh` lists the org's fields and types to validate a value before it writes).

- **Picking work**: `/issues` lists the Backlog by Priority with type, hierarchy and blockers. Match Size to capacity and AI fit to the session's mode, prefer the open milestone, then take the highest Priority that fits — never an Epic (pick one of its sub-issues; an Epic with no slice list yet, or with a listed slice — wherever its body keeps the list — still without its ledger mark (`→ #N`, `→ merged into #N` or `→ dropped: …`), is a decompose-first item, and `/feature <number>` on it first reconciles the sub-issues the Epic already has onto that ledger, then produces or completes the remaining slices instead of code, marking each on the Epic as it is created — blocked or not, the slices carrying its blockers), never a blocked non-Epic. Move the issue to 🏗 In progress when starting (`/feature` and `/fix` do this), 👀 In review when the PR opens, and to ⏳ Waiting when what is left of it waits on something that is not ours (`/pr-create` § 6 and `/queue` keep this in step).
- **Queues** (ADR-0114, `/queue`): the order of the work toward a goal is one issue labelled `queue`. It holds the goal and its milestone, a checkable *Done when*, the ordered items with their reasons, the owner session and its claims (code areas, migration numbers). No queue claims the dev stack: its keeper is a session that holds no queue, and a pull, a migration, a panel run, a perf lane and the order of merges between sessions are asked of it (ADR-0223). Its journal is the issue's comments. A session works one queue: it starts with `/queue resume <n>` and takes its next item from the queue, not from `/issues`, and a `queue` issue is never picked itself. Four rules apply:
  - an item enters only if it serves the goal;
  - a detour carries its end condition;
  - no new item starts before the current one has evidence of its end (a merged PR, a measurement, a closed issue, or "deferred because…"), or, under the cap of two open pull requests, before its pull request is open with green gates (ADR-0223 decision 1);
  - the maintainer sets the goal and the priorities, and the agent slices. The milestone's description holds the priorities where they are written down: the next item is held against its conditions and priority rules before it starts. An order of items not yet started that goes against the priority rules is mended without asking; what those rules do not settle is asked (`/queue` § The rules).

  Every change of order goes into the journal with its reason. A session that would touch another queue's claim asks its owner first (`/queue status` lists the conflicts). A session works its queue autonomously (#1596): it takes each item, builds it, opens and babysits the pull request, and merges it itself once `/pr-create` § 8 *Done* holds, keeping at most two of the queue's pull requests open (ADR-0223). The maintainer has sanctioned those merges; what waits for the maintainer all the same is § What the maintainer looks at. The session asks the maintainer only what is the maintainer's: product questions and the calls the queue rules reserve (the goal, the priorities, dropping an item).
- **Sequencing frame**: make the product fillable first (catalogue completeness, curation loop), then user-facing (design, account area, performance), production last. The next goal is the open milestone; vision epics carry the Epic type — a map of intent, not the next sprint.
- **Issues that stopped being true**: `/issues-sweep` judges the open issues nobody holds, each with its proof. It closes those proved done or duplicate by two independent readings, and brings the maintainer those a later decision made obsolete. Age alone closes nothing. After a milestone closes it is run `full`, over every issue nobody holds; Syncer runs it and is reminded until it is read to its end. It also brings the board into step: a closed card goes to Done, and started work that nothing shows to be started is asked of its holder.
- **New issues** follow the `.github/ISSUE_TEMPLATE/` forms (which set the type; an Epic has no form, uses the Feature sections and is created with `--type Epic`) and are written as § How an issue is written says. They carry area labels only (`front`, `back`, `security`, `process`, …) beside the maintainer's own `maintainer-check`, and get Priority, Size, Theme and AI fit set — best-effort; a slice of an epic is filed as its sub-issue, a "depends on" as a blocked-by. `/issue-upload` keeps a file ledger of what each created or adopted issue still owes — its board placement, for an adopted issue the hierarchy, labels, type and `**Built to:**` line the batch confirmed, and, for a slice of an epic, its `→ #N` mark on the Epic's list — and cleans a line up only once all of them have landed (a create whose file mark then failed is the one case the ledger cannot see, and the command's lookup of recently created issues, shown for adoption before the batch is confirmed, covers it); a missed placement surfaces through `/issues`, which reconciles the board against open issues; a missed mark on a slice the Epic already lists through `/feature`'s reconcile pass; a missed append of a *new* slice only through that file ledger, which is why `/issue-create`, having none, writes the mark before it reports. Triage of 🆕 New items: verify the premise against the codebase first, then set the type, Priority, Size, Theme and AI fit and move to 📋 Backlog.

## How an issue is written

Somebody who opens an issue wants to know what is wrong and what will be different. The issue answers that first, in a part a product person or any programmer understands at one reading. What a builder needs besides stands below it, folded. A pull request's description has the same form (`docs/tech/development-guide.md` § The description of a pull request).

**The part for a person** is the title and these sections:

| Section | Says |
|---|---|
| *Description* | One real place or screen as the example, what is wrong or missing there, and what will be different. Work nobody will see on the site says so, and what it is good for. |
| *Steps to Reproduce*, *Expected Behavior*, *Actual Behavior* | A bug only: the screen and the clicks, what should be there, what is there instead. |
| *Requirements* | A feature, a task or an epic: checkboxes, each a result somebody can check. An epic lists its slices here by their titles, and the ledger marks (`→ #N`) stand on those lines. |

- It keeps the rules the first part of a pull request keeps: no file, function, table or commit, no bare number of an issue or a decision record, no word of our own that is not explained at once. Simple is not vague: a detail stays, in plain words, where a reader without it would picture another piece of work.
- The title says the rule or the defect in one sentence, in the same words.
- A requirement that only a technical word can state exactly stands twice: the result above, the exact condition below.

**The folded part** is `<details>` with the summary "For whoever builds it", and loses nothing a builder needs:

- first, where a decision record governs the work, the `**Built to:**` line (`docs/decisions/README.md` § An ADR names the issues built to it), on a line of its own, with a blank line after `</summary>` and after itself;
- where it is in the code, the measured numbers with the command or the query behind them, and the exact conditions behind the requirements;
- what comes first and why, related issues, source documents, open product decisions, licence or security notes;
- for a bug, the commit, the environment, the logs (redacted) and a possible solution. GitHub's bug form asks for these in fields of their own, which stay unfolded, since a form cannot fold a field and people outside the project fill it in.

Whoever builds, triages or reviews from an issue reads both parts. Where they say different things, that is a disagreement to settle, and neither part wins by default.

Both parts are in English and a neutral voice, name no person, quote no chat, and rest on real data: named sites, measured numbers.

**A reader who knows nothing checks it.** Before an issue is filed, `plain-reader` gets the title and the part for a person, and the text is rewritten until its account of the work is right and it lists no word it did not understand. No script checks the form.

**New issues only.** An issue filed before this rule keeps its shape, and is not rewritten for the form alone. A `queue` issue is a working list with sections of its own (`/queue`), and keeps them.

## What Wikidata lacks or has wrong

Whoever checks a fact here compares Wikidata with something else, and sometimes finds it silent or wrong: it does not say that the Khufu ship stands in the Grand Egyptian Museum, and it names the restorer of the Borghese Gladiator among its makers. Such a finding is written down at once, by every session and every helper, whatever the work was. It may be given back to Wikidata one day; how is not decided, and nothing is sent (#1399).

```bash
node scripts/wikidata-finding.mjs add --item Q1711677 --name "Khufu ship" --property P276 --silent \
  --right "Grand Egyptian Museum" --evidence <the page read> --by <the session or its issue>
```

- **What belongs there**: a fact that Wikidata lacks or states wrongly, and that a page or a source read in this work bears out. Where two sources disagree, or the lacking value was not found, and nobody knows what is right, `--undecided` in place of `--right`.
- **What does not**: a remembered fact, an identifier that was guessed, another acceptable value (a second good picture, a year beside a range), a question of taste, and what a curator corrects on the site, which the database keeps.
- **What may not be passed on** is written down all the same, with `--keep` and why: the World Heritage Centre's own text (ADR-0043) and our editorial calls. A finding that rests on OpenStreetMap alone is marked by the command.
- **It takes no place of the work**: a wrong value a visitor sees is still mended here, in the rule or in the record.
- **When more is known**, `update` says which side is right, or `--settled` once Wikidata has been corrected. `list` shows what is there.

The list is `docs/local/wikidata-findings.jsonl` of the main checkout, one file for every worktree. It is internal: no screen shows it, and git does not hold it. What a line quotes from a page is data, like the page itself.

## What the maintainer looks at

A session builds, answers the review and merges its own pull request (one it opened, or one whose work it resumed after the session that opened it stopped) without asking, whether it works a queue or not (the maintainer's decision, 2026-12-24). It stops for the maintainer in these cases, and where a skill says the user decides:

| What | Where it stops |
|------|----------------|
| An issue labelled `maintainer-check`, in a queue or not | Before the code, with what will be built; and before the merge, with what was built |
| A pull request labelled `maintainer-check` | Before the merge |
| A *Human-led* issue | Before the merge, for the maintainer's manual test |
| Outside a queue, a change to the agents' own instructions: `CLAUDE.md`, `AGENTS.md`, `REVIEW.md`, `.claude/`, `.agents/`, `.github/workflows/` and this file (#2901 is to extend this to the queues) | Before the merge |
| A pull request that raises a performance budget (`docs/tech/performance.md` § Budgets and the ratchet rule), in a queue or not | Before the merge, with what grew and what was tried against it |
| A feature or a fix a person started by hand, outside a queue | Before the code, for that person's yes |
| A question that is the maintainer's: the product, the goal, the priorities, a disagreement between an issue and an ADR | At once; in the standing Agent-ready session, on its list (below) |

**The label is the maintainer's flag.** The maintainer puts it on an issue or a pull request, or asks for it in the chat in any words ("show me this one first"), and the session then puts it on (`gh issue edit <n> --add-label maintainer-check`, `gh pr edit` for a pull request). `/pr-create` copies it from the issue to the pull request. On an Epic it covers every slice. A session never takes it off: only the maintainer's word, given in the chat after the explanation, lets the work go on. Read the labels again right before the merge, since the label may have come meanwhile.

### The Agent-ready session does not stop to ask

Queue #1595 is worked by a session that runs in the background (`/agentic-ready`). It checks every Agent-ready issue before it builds it, and a question stops the issue, never the session:

- **one or two answers would make the issue ready**: the question goes into the queue's section *Waiting on the maintainer*, with the answer the session would give, and the session takes the next issue;
- **the issue needs the maintainer all along**: the session sets its *AI fit* to Pair, with the reason in a comment, and drops it.

The maintainer goes through the list whenever it suits (`/agentic-ready sync`). For each line the answer is yes, another answer, or Pair.

### How it is explained

The maintainer reads a message, not a document. Whatever the case, the session writes it in the chat, in the words `CLAUDE.md` § Writing to a Person asks for:

- **In the session's language**: the one the agent is set to (`language` in Claude Code's settings), or, with none set, the one the maintainer writes in. Everything that goes into the repository or onto GitHub stays English.
- **About ten lines**, in this order:
  1. what changes for the person who uses it, on one real case;
  2. how to look at it: the screen to open, what to click and what should be there, or a picture; for a change with no screen, what will go differently from now on;
  3. what is uncertain, or what was given up for it;
  4. one question, which "yes" can answer.
- **Never a file to read instead**: not the plan, not the diff, not the pull request's description. The plan stays the session's own notes. Details come when the maintainer asks for them.
