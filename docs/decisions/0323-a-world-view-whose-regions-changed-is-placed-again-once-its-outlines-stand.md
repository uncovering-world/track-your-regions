# ADR-0323: A world view whose regions changed is placed again once its outlines stand

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#494](https://github.com/uncovering-world/track-your-regions/issues/494)
**Narrows:** [ADR-0283](0283-the-target-models-ideas-are-taken-where-one-thing-has-several-writers-and-its-storage-is-not.md)
decision 2.3 for one derivation: where a place lies follows a change of the regions later than the commit of that change.

---

## Context

A place is in the regions its ground lies in (ADR-0207, ADR-0232 decision 5). Two things can change that: the place moves, or the
regions do. A place that moves is placed at the commit of the write that moved it, and a region closed or opened places what lies
around it at its commit (#3351, ADR-0283 decision 2.3). Nothing followed the other changes of a region: an outline written, redrawn
or cleared, and a region made, moved under another or deleted. The rows went on describing the regions as they were until an admin
pressed Region Assignment, and only a catalogue check said so, when somebody ran it.

A region's change differs from a place's in one way that decides the rest: **at its commit, what a placement reads does not exist
yet.** A member edit clears the region's outline and every derived one above it (ADR-0035, ADR-0068), and a computation an admin
starts writes them back, region by region. For all 3,831 regions of the Administrative view that took 1 h 24 min on 17 October 2026
(ADR-0122) and 52 min on 14 December. A place whose region has no outline is in no region.

## Decision

1. **Nothing is placed at the commit of a region's change. The rows from before stand until the outlines do.** Adding a division to
   Tuscany leaves the Uffizi listed in Tuscany while Tuscany has no outline.
2. **The database marks the change.** Statement triggers on `regions` add a row for the world view to `region_change_marks` when a
   region is made or deleted, or its outline, its parent or its world view is another than before. The table is only added to, so two writers never
   wait for one another. A write of derived columns alone adds nothing.
3. **The backend places every place of a marked world view again, by the admin's own full rebuild.** It looks at boot and every five
   minutes. The rebuild deletes the marks it sees before it reads the first outline, in its own transaction, so a change made while
   it runs is caught by the next look, and a failed rebuild keeps its marks. A rebuild narrowed to one source clears none.
4. **A marked world view waits** while a computation of it is queued or running, while a region that would hold places of its own has
   no outline, and until its last change is two minutes old. The last is for the editor: the rebuild shares every view's tree, and an
   edit made during it waits for the rest of it. A region above others counts only where it holds a cut of a division, whose ground
   is not compared, or a division the open regions under it do not cover, since for the rest its places come from the tree. The
   wait is asked again on the rebuild's own transaction, once no tree can change under it: the edit it waited for may have cleared
   an outline. A world view with no outline at all is
   not placed, and holds back no other.
5. **What it waits for is said where an admin looks.** A region nobody computes would hold its world view back for ever, so the
   Region Assignment panel says that places wait, why, and which regions have no outline. The catalogue check
   `place-regions-out-of-step` says of such a place that it waits.
6. **The button stays, demoted.** It is for doing it now, and the repair after a load with the triggers off.

Every other derivation of ADR-0283 decision 2.3 stays at the commit. This one waits because its input does, and for no other reason:
the mark is still the database's, so no writer has to remember it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Place at the commit of the region's change, as a place's own move is | The outline is cleared at that commit, so every place of Tuscany would leave Tuscany, and come back after a computation. A computation commits each region by itself: placing what lies around one leaf took 0.25 s on average (40 leaves of the development catalogue drawn at random, 10.2 s), about 15 min over the 3,594 leaves, for rows the next region's commit changes again |
| A queue of the changed regions, placing only what lies around each | For a single edit it is cheaper: 1.7 s for the 312 places around Toscana, against about 20 s for all 23,499 places (`docs/tech/data-assertions.md`). For a whole computation it is the 15 min above against one rebuild. It needs the same waiting for outlines, and a second way of placing beside the rebuild, which stays for the repair, with a rule of its own for which places a redraw, a move or a deletion reaches. Nobody waits for a background placement, so the seconds buy nothing. If the rebuild comes to hold editors up, the marks can name their regions and this can be built on them |
| Place at the end of a computation's run only | A region moved under another, or a deleted one that leaves every outline standing, needs no computation, and one region's compute in the editor and a drawn outline run outside the ledger. Each would stay unplaced until some later run, and a run that stopped half-way places nothing |
| Leave it to the admin's button, with a notice | The notice has to be read and acted on after every edit, which is how the rows measured in the issue came to be stale: Louvre Abu Dhabi was in no region though the leaf Abu Dhabi held it |
| Mark by a call in each writer of regions | The writers are a dozen functions and the computations beside them (`docs/tech/geometry-columns.md` § Who writes `regions`), and a forgotten call is the defect ADR-0283 decision 2.3 removes |
| Row triggers that add one mark a transaction, in place of statement triggers | It names the columns it fires on, so a write of a colour never reaches it, which a statement trigger with transition tables cannot do. But each row has to look whether its transaction has marked the view already, and the mark needs the transaction's id beside it. With an outline the statement did not write told by its stored value, the statement trigger adds 0.02 s to a colour over all 3,818 regions, so there is nothing left to save |

## Consequences

**Positive:**
- An outline computed again, a border moved and a region moved in the tree reach every list of places within minutes, unasked.
- A computation's many commits end in one placement.
- An admin reads why a world view waits, by the names of the regions that hold it back.

**Negative / Trade-offs:**
- Between a change and its placement the lists describe the regions from before. For a world view somebody edits for a week without
  computing, that is a week.
- The rebuild re-tests every place for the sake of a few, about 20 s in which a region edit or a write that moves a place waits.
  It runs once for a burst of edits.
- One region without an outline holds back every place of its world view, not only its own. The panel names it.
- Every write of regions pays for the marks. Measured on a scratch copy of the development regions: 13 to 15 ms of the 16 s that
  Indonesia's 21 MB outline takes to write, 13 ms for 2,000 regions moved under another in one statement, 1 to 17 ms for 2,000
  deleted, under 7 ms for 4,000 made. 200 leaves of 10 to 60 kB written in a commit each, as a computation writes them, took 3.0
  and 3.1 s with the marks and 3.1 to 4.2 s without. A statement that writes every leaf's outline again to the same points is the dear case: 6 s
  of its 35 s.
- A rebuild that always fails is tried every five minutes, and says so in the log each time.

## References

- Related ADRs: ADR-0035 and ADR-0068 (what clears an outline), ADR-0122 (a computation's ledger), ADR-0207 and ADR-0232 (where a
  place lies), ADR-0276 (what a computation waits for), ADR-0283 (derived at the commit)
- Related docs: `docs/tech/experiences.md` § Region assignment, `docs/tech/geometry-columns.md` § Triggers and § A place's ground,
  `docs/tech/data-assertions.md`
- Issue: #494
