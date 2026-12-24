# Decompose an Epic

Read this when `/feature <epic>` was given an issue of type **Epic** (`SKILL.md` § 1). An Epic is an umbrella and is never worked on directly: the work *is* the decomposition, and it ends with sub-issues filed. No branch and no code come from an Epic. `<epic>` below is the Epic's number.

## 1. Read the slice list

The slice list is the Epic's checkbox list wherever the body keeps it: under **Requirements** when there is one, otherwise the section that holds it (#575 and #576 keep theirs under *Wishes*). Read it whole, body and thread.

- Where the Epic groups its items under headings, each group is one slice and carries whatever field the Epic states for it (#714: five stages over fourteen checkboxes → five slices, four of them with a Size and the fifth, *Community locations*, with an AI fit).
- Where the items are flat, each item is one slice (#628: six).
- Only a body with no list at all (#469 on 2026-09-02) takes the propose branch: 2–6 slices you propose and write into a Requirements section first.

## 2. The ledger

The ledger is the mark at the end of each slice's line:

- `→ #N` once its sub-issue exists, with every number when several cover one slice (#237's location editing carries `→ #583 #762`; readers test for the arrow, not for one number);
- `→ merged into #N`;
- `→ dropped: <reason>`.

An issue body has no partial edit, so a mark is written with one discipline: read the current body (`gh issue view <epic> --json body -q .body`), append the mark to that slice's line, and write the whole body back otherwise unchanged (`gh issue edit <epic> --body-file <edited copy>`, or `--body-file -` from stdin). One rewrite per mark, as each outcome happens. It is the counterpart of the `→ #N` marks `/issue-upload` § 5 keeps in its source file.

## 3. Reconcile before anything else

The ledger arrived after the sub-issues did (on 2026-09-02 no Epic carried a mark while eight held twenty sub-issues between them), so match what exists first.

1. **Skip the pass** when every sub-issue's number is already in the list. A second run (a later session, a `/fix` hand-over) then never rewrites the body or accretes `→ #583 #762 → #583 #762`.
2. **Read the Epic's sub-issues whole, closed ones included**, their bodies and not only their titles: `gh issue view <sub#> --json title,body,state` for each number `subIssues` lists, or one GraphQL pass over `subIssues(first: 100) { nodes { number title body state } }` (the connection refuses to answer without a bound, and 100 is GitHub's own cap on sub-issues per parent, so one page is the whole set). A slice whose sub-issue already shipped is covered, not missing (#574 lists #570 and #571, both closed, in its own slice text). *Open* is the right filter only for what to point the user at afterwards.
3. **Match each against the slice list by what it covers**, never by title or count (what makes #766 cover #587's first slice, the same branch and tables, is in #766's body), and show the user the matches.
4. **Only then write `→ #N`** on every slice a sub-issue covers:
   - Skip any sub-issue whose number is already anywhere in the list. The guard is keyed on the number, never on the line, as in `/issue-create` § 4 and `/issue-upload` § 5: a later judgement may match #641 to a different slice than the run that marked it, and a second `→ #641` would retire a slice that issue does not cover.
   - Append to a mark the line already carries rather than being stopped by it: `→ #583` becomes `→ #583 #762` when #762 is matched to that slice later (a sub-issue added by hand on github.com, say).
5. **An unmatched sub-issue never gets a line appended here.** Whether it was a new slice or a spin-off was the question its creator answered at filing (`/issue-create` § 3), and the list changes only on a person's say-so there.

Three live shapes:

- #237's "edit experience locations" is covered by #583 and #762, and its "edit content items" by #731.
- #587's first slice, *Land slice 1: disputed-territories schema + sync on main*, is covered by #766 (the same branch and tables), while its other six sub-issues are decisions spun out of the umbrella and match no slice: one mark, not zero and not seven.
- #497's one sub-issue #264 (a component assigned to a country its object does not name) covers none of its eight heuristics, so nothing is marked and all eight remain to file.

## 4. File what is left

With every slice marked after that, tell the user and point at the open sub-issues. Otherwise there are unmarked slices left: a decomposition that stopped short is resumed from the first unmarked slice, never refused. Say which reading you took before creating anything.

- **A slice you merge or drop** gets its `→ merged into #N` or `→ dropped: <reason>` mark on the Epic, so the reason outlives the session.
- **Each other slice is made the way `/issue-create` §§ 2–5 make one**: the repo's body shape, `--type`, area labels, a proposed Priority / Size / Theme / AI fit confirmed by the user, and `scripts/board.sh add` for the fields and the board.
- **It is created with** `--parent <epic>`, with the Epic's milestone when it has one, and `--blocked-by` every open blocker the Epic carries: a sub-issue does not inherit its parent's dependencies, and #628, blocked by the category decision #758, must not mint unblocked slices.
- **Its `→ #N` mark on the Epic's item** is written by that same `/issue-create` § 4 step right after each `gh issue create`, the one owner of that write. Never append it here a second time, and never in a batch at the end, so an interrupted run leaves an accurate ledger.

File the whole list in one run, then stop and let the user pick a slice.
