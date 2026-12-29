---
name: coverage-check
description: "Check Catalogue Coverage: Load the survey lists, print what the catalogue holds of what a traveller expects, and say what each finding asks for. With `kinds`: bring the issues of the missing kinds into step with their order, with no database."
---

# Check Catalogue Coverage

Compare the catalogue with the survey lists and turn the report into decisions (ADR-0081): which absent places are defects, and which wait for a tier or a kind. Run it after a sync, after a change of an admission rule and after a new survey list.

**`/coverage-check kinds`** is another job and needs no database: it runs § The missing kinds below and nothing else. Run it when the gate `kinds:rank` names a kind that moved, or a kind was added, split or joined. It keeps the issues of missing kinds only: whatever else a reference city's gold finds is `/gold-review`'s (#3473).

## Arguments

$ARGUMENTS — optional: `kinds`, or region slugs to narrow the check to, separated by spaces. With none, every surveyed region is read.

## Prerequisites

Read `docs/tech/catalogue-coverage.md` § What the report says: the verdicts and the three parts of the report.

## Instructions

### 1. Load and report

```bash
./scripts/catalogue-coverage.sh load
./scripts/catalogue-coverage.sh report            # add --region <slug> per region in $ARGUMENTS
```

The load reads `db/catalogue-coverage/` and replaces the tables; when it refuses, it names the file and the line, and that is fixed before anything else. Its last line says how many filings it typed from the local Wikidata subset: with no subset built nothing is typed, every entry of a kind stands in one group, and the report's tails mean little until the subset is back. The report reads the active database: say which one it is, since a development database and a published one hold different catalogues.

Save the report as `docs/local/research/catalogue-coverage/reports/<date>.txt`, with the command that produced it on the first line. A number without its command cannot be checked later.

### 2. Compare with the report before

Keep the state beside the report, `./scripts/catalogue-coverage.sh state docs/local/research/catalogue-coverage/reports/<date>.json`. Where an earlier one is in that directory, print what moved since: `./scripts/catalogue-coverage.sh diff <earlier> <later> --whole --other-data`. It leaves out the entries the lists gained or changed since, by name, and says where another copy of Wikidata stands behind the later one. Treat each entry it calls lost as step 4 treats a defect. What a rule of an open branch does to the lists is another question, `/lists-compare`'s.

### 3. Something else at its spot

Each line of that section is a place a live kind should hold, absent by identifier, with what the catalogue holds within reach. Read each one and decide, as a traveller who knows the place:

- **The same place under another Wikidata item** (a building and the museum inside it). Find that item's id with the lookup's `search`, add it to the entry's `same_as` in the list file, and say so. The next load finds the place.
- **A named point of a serial World Heritage row** (one temple of a city's monuments). The place has no card of its own. It stays as it is: the report keeps showing it until the kind it is filed under holds it.
- **A neighbour.** Nothing to change.

Where the place is absent because Wikidata has its point, class or name wrong, that is written down with `node scripts/wikidata-finding.mjs add` (`docs/tech/work-tracking.md` § What Wikidata lacks or has wrong).

Do not decide by distance alone. Show the user the ones you could not settle.

### 4. What each live kind lacks

For every entry the section names as absent and not judged. Under a kind with a sitelinks line those are the absent entries at or over it. World Heritage and Art Museums have no line, since neither admits a place on its own sitelinks, and the section names every absent entry of theirs, the most named first. Each is judged once, into `db/catalogue-coverage/judgements.jsonl` (ADR-0116; the format and the causes are `docs/tech/catalogue-coverage.md` § `judgements.jsonl`), never into a comment:

- **Offered through another kind.** The entry is filed under two kinds and one holds it. Check that the second filing is one a traveller would make; if it is not, remove it from the list and judge nothing. If it is, and the product's rules give the thing to the kind that offers it (ADR-0102), judge it `offered-elsewhere`.
- **Absent.** Find out why before judging: read the item with the lookup's `facts` (its classes, its coordinates, its sitelinks) and look for the source's refusal in the run's changeset (`experience_sync_changes` by the item's id). Then:
  - the catalogue offers the place it is part of, or the run folded it into one: `part-of-offered`;
  - the list's identifier is the wrong one of two items, a building and the museum inside it: name the other in the entry's `same_as` and judge nothing;
  - a rule that runs today should have admitted it: `rule-defect`, with the issue that owns the rule. Search the open issues (`gh issue list --state open --limit 500 --search "<place or cause>"`); a cause an issue already owns gets the place as a named example in a comment there, and a cause no issue owns gets an issue through `/issue-create`, the place named in its Description. Several places of one cause are one issue, never one each;
  - no rule the product runs would admit it yet, the regional tier or readership: `door-missing`, with that door's issue (#628 for a museum with no work over the works line, #881 for a dig, #1436 for readership);
  - a traveller would look for it under a kind the register has and the product does not: `kind-missing`, the kind named in the note and added to the entry's filing;
  - a visitor misses nothing by the kind not offering it, a commercial gallery, a workshop: `not-a-must`.
- **Held.** A place waiting for a curator is the review queue's and is not judged; one a rule refused is judged like an absent one.

The count under the line is the surroundings or the regional tier's: name the count, judge nothing per place.

Then read the two things the ledger cannot see on its own. The report's section *Judgements whose gap has closed* lists the lines to remove: remove each. And for every issue the ledger names, `gh issue view <n> --json state -q .state`; a judgement whose issue is closed is stale too: the gap is either closed with it, or open again under another cause.

### 5. What a region offers that no guide names

The section *Offered within reach and named by no guide* lists, per region, the offered places no entry names, least known first (#1601). Read each unjudged one as a traveller who knows the region and judge it once into the ledger, by its Wikidata id with `row`, `entry` and `kind` null:

- **A traveller would go, though no guide names it**: `worth-a-visit`. The gap is the guides', not the catalogue's; the row is listed no more.
- **A visitor misses nothing by it**, a stump, a road, a course that runs underground: `not-a-must`. It stays in the panel as a finding until the kind's rule or a curator turns it away.
- **The rule that admitted it should not have**, by what the row's classes and sitelinks say: `rule-defect`, with the issue that owns the rule, found or filed as step 4 does. Several rows of one cause are one issue.

A place with no Wikidata id on the line cannot be judged; say so. A region the maintainer knows on the ground is theirs to read: Berlin and Moscow are, so their lists are put to the maintainer rather than judged here. Then remove the stale row judgements the report lists, as step 4 removes the stale entry ones.

### 6. What the surveys expect of proposed kinds

They stand in the order of `db/catalogue-coverage/missing-kinds.md`, which the lists give and no run changes. Run `node scripts/kind-issues.mjs check`: where it names anything, the issues are out of step, and § The missing kinds is owed.

### 7. Unsorted, held, shadowed, and the tail

- **Not sorted into a kind yet.** File each under a kind of the register, or propose the kind it needs, as `/coverage-survey` § 9 does.
- **In the catalogue and not offered.** A place waiting for a curator is the review queue's; a refused or lost one is named to the user with the reason the catalogue records, since a guide still sends people there. A top the calibration report calls `crowded` is in a crowded city's tail (ADR-0172): the cost of the display the maintainer accepted, reported as such and never as a gap of the kind's line.
- **Admitted and crowded out of its city** (`shadowed`). The kind admits the place and its map shows ten better-known places of its type nearby (ADR-0172), or a curator keeps it in the shadow (ADR-0180). Name each to the user: a demanded place a crowded city hides is the cost of the display, never a defect of the kind's rule, and nothing is judged for it. The report counts it beside a kind's missing rows, never among them. A crowded place a curator has not passed yet reads `held`, not `shadowed`.
- **The list's tail.** Entries with ten better-named entries of their kind and type within the kind's radius, which a crowded kind's map would not show either (`docs/tech/catalogue-coverage.md` § What a survey demands). They are never missed and never judged; say how many each region has, and read the names once as a traveller: a place you would send everyone to that sits in a tail says the list's `sources` count undersells it, which a later survey corrects, never the ledger.

### 8. Report

Tell the user, in this order: the share offered and what moved since the last report; the judgements made, by cause, and the defects among them with their issues; what each region offers that no guide names, how many were judged and how many findings stand; the stale judgements removed; whether the missing kinds' issues agree with their order; what was changed in the list files. Changes to the ledger and the list files are committed through `/commit`, as data.

## The missing kinds

For `/coverage-check kinds`. The rule and the file are `docs/tech/catalogue-coverage.md` § The order of the missing kinds (ADR-0307).

1. **See what moved.** `npm run kinds:rank -- --since origin/main` on a branch, or `--since <commit>` for the last time this ran. Then `node scripts/kind-issues.mjs check`, which reads GitHub: exit 2 means it was not read, and nothing below is claimed from it.
2. **Correct the issue of each kind that moved, or whose counts did.** Read it whole, every comment included. In its Description put right the count of entries, of regions and the named examples, from the file. Its decisions, its requirements and its borders stay as they are. A comment says what changed and why, in two sentences ("Cairo's list adds six tombs: 42 entries in 8 regions. The kind goes from place 33 to 29."). Where a count and a decision of the issue now disagree, ask the maintainer and change neither.
3. **Look for one kind that is two, and two that are one.** Read the entries of the kinds that moved, by name, and ask how a traveller looks for them and how travel products sort them (Google Places, OpenStreetMap, Wikivoyage's sections). A hotel to sleep in and a cafe to sit in are looked for apart. Propose it to the maintainer with three named places on each side, one question at a time, and do nothing before the answer. After it, the register, the filings of every list and the issues change together. `covered_by` marks a kind that another now holds.
4. **File what is missing.** A ranked kind with no issue gets one through `/issue-create`: an Epic, sub-issue of #599, its Description opening with the examples of the file and its counts, and a blocked-by link to the issue in `waits_for`. File it after step 3, so that no issue is filed for a kind about to be split or joined. Its Priority and milestone are the maintainer's: ask once for all the new ones. The number goes into the kind's `issue` in `kinds.jsonl`, and `npm run kinds:rank -- --write` follows.
5. **Put them in order, from `main`.** On a branch, stop here and come back once it is merged: two open branches would put the epic in two orders. In a checkout of `origin/main`, `node scripts/kind-issues.mjs order`, then `check` again until it finds nothing. A kind it says waits for a closed issue can be built now, or waits for something else: the kind's own issue says which. An open issue of #599 that is no kind moves out to the epic it serves.
6. **Say what was done**: which kinds moved, whose issues were corrected or filed, what is asked of the maintainer. In a pull request this is the section *What it did to the lists*.
