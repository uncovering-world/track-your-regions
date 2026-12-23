# ADR-0306: A work holds the range of dates its source gives

**Date:** 2026-12-23
**Status:** Accepted
**Issue:** [#3354](https://github.com/uncovering-world/track-your-regions/issues/3354)
**Built on:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md) (a date as precisely as its source states it), [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md) (the works)

---

## Context

A work holds one date. Its source often gives two: a museum's label for the *Last Judgment* reads "1536–1541", and Wikidata states the
same with a first and a last date beside the date itself. Of the 1,714 works of the development catalogue on 2026-12-23, 361 have an
earliest and a latest date in the local copy of Wikidata and 27 a start and an end.

The rule of #2724 read such a work from its first date alone, as an approximate one: the *Last Judgment* read "about 1536", a date no
museum gives it, and the end was lost.

The pair does not say what it means. For the *Last Supper* it is how long Leonardo painted, for the Venus de Milo some year between the
two that nobody can name. Wikidata writes both with either pair of properties, and a label writes both with one dash.

## Decision

1. **A work holds the range its source dates it to**: a first date and, where one is given, a last. Each is a date of the catalogue
   with its own year, month, day, span and circa. A work with one date has no last one.
2. **The range says neither how long the making took nor how sure the date is.** No screen and no rule reads either out of it.
3. **It is read from the one inception a run reads**: its earliest and latest date (`P1319`, `P1326`), else its start and end (`P580`,
   `P582`). An end alone, a last date before the first and a range wholly outside the date it qualifies are no range, and the date alone
   is read as before, by #2724's rule where one bound is given. That rule is narrowed for works only: places keep it.
4. **An end is read to the year at the finest**, as a label gives it, and two ends of one year are one date: *Liberty Leading the
   People*, October to December 1830, reads "1830". A date stated to a day with no range keeps its day.
5. **Circa on the statement is circa on both ends.** The source says it of the date as a whole. A bound by itself makes nothing circa:
   "1494–1498", not "about 1494". Circa on one end alone is held and worded where a curator's correction leaves one end as it was.
6. **Two dates of one work are a disagreement, never a range.** The first a date can hold is read, as before.
7. **The range is one fact.** One claim (`made`) covers both ends, a run's change of either is one change on the review card, and one
   function words it on every screen.
8. **A rule that asks a work's age reads the whole range.** "Made before AD 500" means the last date is before it. A sculpture stays in
   its museum of archaeology ([ADR-0229](0229-a-museum-of-archaeology-keeps-the-old-sculpture-the-find-rule-refuses.md)) unless all of its range is
   1500 or later, since a work that may be older is kept there as an undated one is: the Coatlicue is dated 1487 to 1520.
9. **A last date the work never held passes the gate unasked.** Where a reader sees one date, and the range the source gives holds that
   date or meets it at its own precision, the range is the first value for a fact the catalogue did not hold, and the source did not
   change its word. "About 1503" becomes 1503 to 1506 with nobody asked, and the run's record says so (`first-date`). A curator is asked
   as before where the two do not meet, as 2000 and 1899 to 1900, where a range replaces a range or shrinks to one date, and where a
   curator claimed or answered the work's date.

A work made again later, as the Great Buddha of Nara was, is not a range and is not covered here.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| One date with a margin of years | 1494 to 1498 becomes 1496 ± 2, a middle year no source states, and every screen turns it back into the two that were given |
| Two facts, how long it was made and how sure the date is | No source says which of the two its pair is, so every one would be a guess, and a curator would be asked what a museum does not say |
| The range as text | Nothing can check, order or compare it, and a curator could not correct one end |
| A list of periods, as a place has | A place stands, closes and opens again; a work has one time of making, and a table of rows would hold one row for every work |

## Consequences

**Positive:**
- A work reads as its label does, and neither end is lost.
- The table refuses a last date before the first, by the functions that hold a place's periods.

**Negative / Trade-offs:**
- "1494–1498" does not tell the reader which of the two meanings it has. Neither does the label.
- A month or a day given to an end is dropped. The few works with one lose a precision no label prints.
- A range that passes unasked and is wrong is seen by a reader before a curator. Of the 350 works whose date changes, 348 pass.

## References

- Related ADRs: ADR-0217, ADR-0225, ADR-0229 (the cut of 1500)
- Related docs: `docs/tech/experiences.md` § Treasures (artworks/artifacts), `docs/tech/shared-frontend-patterns.md`
- Issues: #3354, #2724, #2651
