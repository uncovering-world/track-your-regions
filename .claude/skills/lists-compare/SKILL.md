---
name: lists-compare
description: "Compare the Catalogue with the Lists Before and After a Rule: Run a branch's changed rule on a copy of the development database, print what the survey lists, the calibration lists and the gold standard lost and gained by it, and write the section of the pull request's description. Use before opening a pull request that changes what a run admits, matches or writes, or what a reader is offered, and after its first real run."
---

# Compare the Catalogue with the Lists

Say what a changed rule does to the catalogue before it merges (ADR-0308). The rule, what owes it and a filled example are `docs/tech/development-guide.md` § What a changed rule did to the lists.

## Arguments

$ARGUMENTS — the issue or the branch, and optionally the ids of the sources to run. Or `after <pull request>`, once its rule has run on the stand.

## Prerequisites

Read the guide's section, and `docs/tech/catalogue-coverage.md` § What the report says.

## Instructions

### 1. Is it owed, and which way

`npm run gates -- run stack` names `./scripts/rule-copy.sh` where the branch touches what owes it. Then read the diff:

- **No row can move** (a refactoring, a log line, a progress bar, a type): write one line in the section, "No row moves", with what shows it, such as the specs that pin the answer. Stop here.
- **The rule is applied when a page is read** (what a list offers, what a crowded city hides, which value is shown): no run is needed. Read the state twice on the development database, with the base's code and with the branch's (§ 3 without the copy). Both states name the last run: where a run ended between the two, read both again.
- **The rule is applied by a run**: go on with § 2.

Name the sources the rule reaches. A source of the place pass runs the whole pass. Where the branch adds a kind or changes the classes of one, the surroundings dry run is owed besides (`docs/tech/filling-a-kind.md` § 11.3), and its table goes into the same section.

### 2. Make the copy

```bash
./scripts/rule-copy.sh status         # the base, and when it was made
./scripts/rule-copy.sh make <name>    # seconds; the issue's number is a good name
```

Where `make` says a dump's copy is missing, tell the dev stack's keeper: it is built again on the stand, and the base is made after it.

Where no base stands, ask the dev stack's keeper for one (ADR-0223 decision 2). Never make it yourself: it stops the stack.

Rules merged to `main` after the base was made would show as this branch's doing. `git log --oneline --since=<the base's date> origin/main -- backend/src db packages/shared/src` lists them. Where one of them moves rows, make a second copy, run `origin/main` on it from a checkout of its own, and take that as the state before.

### 3. Read, run, read

```bash
./scripts/rule-copy.sh state <name> <dir>/before.json
./scripts/rule-copy.sh run <name> <source id>...    # the branch's migrations first, then its runs
./scripts/rule-copy.sh state <name> <dir>/after.json
./scripts/catalogue-coverage.sh diff <dir>/before.json <dir>/after.json            # cut for a description
./scripts/catalogue-coverage.sh diff <dir>/before.json <dir>/after.json --whole    # all of it
./scripts/rule-copy.sh drop <name>
```

Read the state before straight after `make`: the copy then stands without the branch's migrations, so what one of them does to the lists is a part of the difference. Where the branch has only a migration and no run, `./scripts/rule-copy.sh migrate <name>` takes the place of `run`. Where the branch's own reader needs a column its migration adds, read the state before from a checkout of `origin/main`.

A run is a heavy one: it goes behind the shared lock with a memory cap of its own, and the keeper is told. The models are not asked, so what a model decides after a run stands as it did: say so where the branch changes that step. `--with-models` asks them and costs money, so ask the keeper first.

`run` ends badly where a run failed, left no row, or had a step after it fail. The state after is then not what the rule makes: find the cause and run again on a new copy.

Drop the copy as soon as the second state is read, however the run ended. While a copy stands, no dump build starts. A geometry computation still can, so tell the stand's keeper before a run.

### 4. Judge it

- **Each entry lost gets a word**: meant, and why; or a defect, fixed on the branch or owned by an issue. Read its reason in the report. A lost top of a calibration list that is meant is put to the maintainer before the merge, with the place named.
- **Read a few of the places outside the lists by eye**, five or more, as a traveller who stood there: is the place still what the catalogue says? A mistake that is Wikidata's is written down with `node scripts/wikidata-finding.mjs add` (`docs/tech/work-tracking.md` § What Wikidata lacks or has wrong).
- **A difference never blocks the merge by itself.** A loss without a word does.

### 5. Write the section

*What it did to the lists*, in the folded part, after the guide's example. The whole difference goes into a comment on the pull request where the description cuts it. *What changes* gives the result in one plain sentence with a real place.

### After the merge

For `after <pull request>`: once the rule has run on the stand, the keeper names the run. Read the state, compare it with the one read before that run, and write a comment. Where a copy of Wikidata was built between the two, `diff` refuses them: add `--other-data`, and say that the data moved too. The comment goes on the pull request: the same as foreseen, or what differs and why.
