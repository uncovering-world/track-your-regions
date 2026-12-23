# ADR-0308: A changed rule is run on a copy of the database and says what it did to the lists

**Date:** 2026-12-23
**Status:** Accepted

---

## Context

Three hand-made descriptions say what the catalogue should hold: the survey lists, the calibration
lists (ADR-0081) and the gold standard (ADR-0270). CI checks their form alone, since its database is
empty. The comparison with the catalogue was started by hand, and nothing said when.

So a rule merged without a word on what it did to them. The first runs of Skyscrapers refused the
cathedral and the main square of Santa Cruz de la Sierra. A change of the types of places of worship
promised that Sacré-Cœur in Paris would become a church by itself, and the first dry run after the
merge held all 88 corrections for a curator.

On 2026-12-23 the maintainer decided that whoever changes a rule of the catalogue compares it with the
lists before and after, and that the difference is a part of the pull request's description. The state
after has to be known before the merge, and a run writes to the catalogue everybody shares.

## Decision

1. **A changed rule is run on a copy of the development database before it merges**, with the branch's
   own code, as the admin panel would run it (`runSource`). The state before is read before the branch's
   migrations are applied to the copy, so what they do is seen too. The copy is a clone that shares its blocks
   with the database it was made from (`file_copy_method = clone`, PostgreSQL 18 on btrfs), so it takes
   seconds and only the disk of what is written to it. A run by hand is refused on any other database.
2. **The stand's keeper makes the base the copies are cloned from**, once a week, after a regular run
   and at an idle stand, since a clone needs a database nobody is connected to. The base is dropped
   before the next dump build. While a copy stands a build is refused, and one a schedule makes due waits:
   the blocks it replaces would stay on the disk.
3. **One reader reads both states.** It is the code of the coverage report, of the gold standard's
   comparison and of the list a reader is offered. It keeps what it read in a file, and a second command
   prints what two such files differ in. Two states over other lists or another copy of Wikidata are
   compared only where that is asked for, over the entries both ask alike.
4. **What owes the comparison is read from the files a branch touches**: the modules a run or a reader's
   list goes through, the domain files that decide what a place shows, and the migrations. The gate map
   holds the list, and `/pr-create` refuses a description without the section. A branch that moves no row says so in
   one line, with what shows it.
5. **Each entry lost has a word**: meant, and why, or a defect with its owner. A lost top of a
   calibration list that is meant is put to the maintainer before the merge.
6. **It is read again after the first real run**, and a regular run with no change of a rule is compared
   too, so that a loss that comes from the data is seen.

This narrows ADR-0270 decision 3, which leaves the comparison to measurement slots and to the report
before a release. It is owed by a change of a rule as well. The rest of that decision stands: a
difference never blocks a merge by itself.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Teach the reports to read a dry run's changes | A second reader of the catalogue's rules. A dry run lists the fields it would write, and leaves out what follows a run: the joins of two places, their regions, what a crowded city hides |
| Restore a dump for each branch | Eleven minutes and 119 GB each. 148 GB are free |
| Copy the catalogue without the dumps' tables | A run reads its places from them |
| Let the branch clone the stand's own database | Everybody has to disconnect from it, so the stand stops for every branch |
| A new base every night | Before and after need the same rows, not fresh ones, and each base stops the stand |
| Compare after the merge alone | A loss is then found on the shared catalogue, and undone there |
| Block the merge on a loss | A rule that refuses a wrong place loses an entry rightly. A person judges it |

## Consequences

**Positive:**
- A lost cathedral is seen before the merge, by name.
- The state before and the state after stand on the same rows and the same dumps.

**Negative / Trade-offs:**
- A base of up to a week lacks the newest rows, and rules merged after it show as the branch's own
  unless they are run on a second copy.
- Copy-on-write scatters the files of a database that is written to while a copy stands.
- The modules a run goes through hold more than rules. Of the sixty pull requests merged before this
  one, 39 would have owed the section, and part of them one line.

## References

- Related ADRs: [ADR-0081](0081-a-kind-is-a-record-before-it-is-code-and-an-expectation-is-listed-before-the-catalogue-holds-it.md),
  [ADR-0175](0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md),
  [ADR-0223](0223-a-queue-keeps-two-pull-requests-open-at-most-and-the-dev-stacks-keeper-holds-no-queue.md),
  [ADR-0270](0270-the-reference-cities-gold-standard-is-written-in-the-models-shape-and-is-right-by-assumption.md),
  [ADR-0307](0307-the-kinds-the-catalogue-lacks-stand-in-one-order-the-survey-lists-give.md)
- Related docs: `docs/tech/development-guide.md` § What a changed rule did to the lists
- PR / issue: #3459
