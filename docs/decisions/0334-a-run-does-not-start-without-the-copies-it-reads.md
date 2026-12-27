# ADR-0334: A run does not start without the copies it reads

**Date:** 2026-12-27
**Status:** Accepted

---

## Context

A run reads copies built from public dumps: Wikidata, twelve months of readership, the redirects of
the Wikipedia editions, English Wikipedia's structure, the items Wikivoyage uses and the
OpenStreetMap layer. Their tables are unlogged, so a crash of the database empties them. They are
built again one after another over several hours, and Wikidata's comes first.

A run that starts in between reads an empty copy as an answer. ADR-0258 decision 1 lets it go on: the
readership door "stays shut only where no year of readership is read". The Kelvingrove Art Gallery
and Museum is in the catalogue for Dalí's *Christ of Saint John of the Cross*, below the editions line
and read by 188,706 people a year. With the door shut the sweep refuses the museum. On 2026-12-23, 96
places stood on readership alone, 72 of the 169 art museums among them, and the sweep's floor of half
the rows would not have stopped it.

The crash of 2026-12-23 showed a second case. The redirects stood empty for a day, and two runs read
them in silence. The way back was a circle: the build of the redirects failed because readership kept
no month to count the editions by, and readership was then folded with no redirects. Such a year
counts a renamed article under its present title alone, and it still passed as readable.

The product review decided on 2026-12-24 that such a run does not start (#3493).

## Decision

**1. A run does not start while a copy its pass reads is empty or not whole.** The start is refused
before anything is written, a dry run's as well. The refusal names the missing copies in the order to
build them, and the button that builds them.

**2. A copy the pass does not read stops nothing.** The Wikivoyage usage is not asked for outside the
place pass, nor English Wikipedia's structure in the World Heritage run. Wikidata's copy is asked for
always, with the sources set to the live service too: the marker run reads who its people were from
it, and the World Heritage run the articles that date a site's parts. The articles about houses are
asked for by their one reader itself. The count of crowded cities after a run keeps what a missing
copy last measured, and says so.

**3. A year of readership folded with no redirects at all is a missing copy.** One folded with an older
build of them is not: a few renamed articles are the whole difference.

**4. The redirects are built without readership.** While no month is kept, their build reads the
editions counted on 2026-12-27, a list in the code. Redirects first and readership after them are one
pass, in a new database as after a crash.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Let the run go on, and keep every venue the shut door held | A rule for each door and each reader: the works' Iconic mark, the finds of Archaeology and the redirects each need their own. The next reader would lack one. |
| Refuse on any empty copy, whatever the source reads | A World Heritage run would wait for the Wikivoyage usage, which it never reads. |
| Make the tables logged | Every build would write each of its rows to the write-ahead log too, for data that can be built again. |
| Take the editions from the last build's record | A crash empties that record with the redirects, and a new database has none. |

## Consequences

### Positive
- A crash costs a wait, and no place is turned away for what could not be read.
- A new database reads the twelve months of readership once, not twice.

### Negative / Trade-offs
- A database without the copies runs nothing until they are built, which takes hours.
- An edition that has crossed the line since the list was written is folded a build later.

## References

- Issue: #3493
- Narrows [ADR-0258](0258-the-readership-door-holds-what-it-admits-whatever-the-sources-gate.md) decision 1: with no year of readership the run does not start.
- Related ADRs: ADR-0056 (the door), ADR-0055 (the year and its redirects), ADR-0308 (the check of the copies)
