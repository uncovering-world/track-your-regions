---
name: issues-sweep
description: "Sweep Open Issues: Judge which open issues are done, duplicate, obsolete, out of date or still right, each with its proof, close the done and the duplicate ones, and bring the maintainer the rest that needs a decision. Use after a milestone closes, when every issue is read again, and when the maintainer asks to clean up the issues or the backlog."
---

# Sweep Open Issues

Judge which open issues are done, duplicate, obsolete, out of date or still right, each with its proof. Close the done and the duplicate ones, and bring the maintainer the rest that needs a decision.

It answers one question, whether an issue still says something true about the product. Picking work is `/issues`, which also names started work that stopped and issues missing from the board. A queue's items are `/queue check`. Local files and `**Built to:**` lines are `/docs-sweep`. Setting priorities is not done here.

## Arguments

$ARGUMENTS — optional: a number of issues to stop after, issue numbers to judge, `full` (every free issue again, whatever its last verdict), `report` (what the verdicts say so far), or `trial <n>` (a random sample over the product areas, with nothing closed or commented). Without one, judge everything that is due.

## Instructions

`scripts/issues-sweep.mjs` does everything that needs no judgement; its header lists the commands. The verdicts lie in `docs/local/issues-sweep/ledger.json`, each with the commit and the moment it was made at. An issue is due when it has no verdict, when it changed since, when a pull request naming it merged since, or when a file it names changed since. So the first run reads everything, a later one reads what changed, and a run that stopped goes on where it was. A guide under `docs/` that changed is no reason, since most issues name one; an ADR is.

**After a milestone closes the sweep is `full`**, whoever closed it. A milestone is about a month of work and moves what many issues rest on, also those that name none of its files. Syncer's `look` says that one is owed, and says it until the last issue is read; Syncer runs it. The first one, on 2026-12-27, read 320 issues for about 1.3 % of the week's limit.

### 1. Bring the board into step

First, because a card left In review or In progress hides its issue from the sweep, and those are often the finished ones.

```bash
node scripts/issues-sweep.mjs board          # what the board is behind on
node scripts/issues-sweep.mjs board --yes    # closed cards to Done, cards without a Status to Backlog
```

The rest is started work that nothing shows to be started. Ask the session that built it, or Syncer when none answers to it, and let the holder move the card. When nobody holds it, move it to 📋 Backlog with the reason in a comment, or to ⏳ Waiting when the issue names what it waits on (`docs/tech/work-tracking.md`). A ⏳ Waiting card that names nothing is shown by `/issues` § 3a. A trial runs `board` without `--yes`.

### 2. Fetch and pick

```bash
node scripts/issues-sweep.mjs fetch
node scripts/issues-sweep.mjs fetch --full       # instead of it, for `full`: begins a full sweep, or goes on with an unfinished one
node scripts/issues-sweep.mjs next --limit 10     # the strongest leads first
node scripts/issues-sweep.mjs next --sample 30 --seed 1 --dir <scratch>   # a trial, with a ledger of its own
```

An issue somebody holds is left out: an unfinished item of an open queue, In progress, Waiting or In review on the board, an open pull request or a branch that names it, `maintainer-check` on it or on its epic. When a held issue looks done, tell its owner and do nothing else.

### 3. Judge

Give a batch of ten to an `issue-reader`, two helpers at a time at most. Its brief is the numbers, the checkout, the `--dir` if there is one and the file to write. Record each batch as it comes, so that nothing is lost when the run stops:

```bash
node scripts/issues-sweep.mjs record <batch.json>
```

Where an issue read here shows Wikidata silent or wrong, the session, not the helper, writes it down with `node scripts/wikidata-finding.mjs add` (`docs/tech/work-tracking.md` § What Wikidata lacks or has wrong).

### 4. Read a second time

Every `done`, `duplicate` and `obsolete` goes to an `issue-second-reader`, with the same brief. Mix in about as many issues with other verdicts, and say nothing of the first answers: a reader who knows that each one was judged closable looks for the reason to agree.

```bash
node scripts/issues-sweep.mjs record <batch.json> --second
node scripts/issues-sweep.mjs report
```

Where the two differ, the issue stays open. Read it yourself only if the difference is one of fact, and record the answer with its proof.

### 5. Ask the sessions

No session sees another's plans, so nothing is closed or commented before they have seen the list. Send it (number, title, verdict, one line of proof) to Syncer and to every live session that works in this repository (`ListAgents`), and ask which of the issues it is on, counts on or would answer differently.

- An objection keeps the issue open, whatever the two readers said. Give its reason in the report.
- Wait for the answers of Syncer and of each session that is at work. While one is missing, close nothing of the area it works in, and nothing at all if you cannot tell which that is. Silence is not a yes.
- A session's yes covers its own work only: what is the maintainer's stays the maintainer's.

### 6. Act

**Done and duplicate**: close them.

```bash
node scripts/issues-sweep.mjs close <numbers>          # says what would be closed, and why the rest would not
node scripts/issues-sweep.mjs close <numbers> --yes
```

The script looks at GitHub again and refuses an issue that changed since it was judged, that somebody holds, that has open sub-issues, that was once closed and reopened, that a file on `main` names as the owner of a debt, or whose proof is not there. Do not close one it refuses in another way: fetch and judge it again. A slice of an epic keeps its ledger mark (`/feature` § 1).

**Outdated text**, after the same round of the sessions: comment on the issue what is out of date and what is left to do. Leave the body to whoever builds it. Then `fetch` and record the same batch again, or your own comment makes the issue due next time.

**Obsolete, and an issue that disagrees with an ADR**: the maintainer's, always. Nothing is closed, reworded or commented before the answer.

**Unclear, and a priority that looks odd**: only listed.

### 7. Report to the maintainer

In the chat, in the maintainer's language and in the words `CLAUDE.md` § Writing to a Person asks for:

1. how many issues were judged, how many were closed and which cards moved;
2. what "we will not do this" would mean, grouped by product area, at most ten lines, each line one group with what the visitor or curator would go without, the decision that made it obsolete, and your advice;
3. priorities that look odd, in one line;
4. one question, which "yes" to your advice can answer.

A longer list comes in parts, the next one after the answer. When the maintainer agrees, close those with `gh issue close <n> --reason "not planned"` and a comment naming the decision.
