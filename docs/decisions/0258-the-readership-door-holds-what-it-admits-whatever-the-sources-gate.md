# ADR-0258: The readership door holds what it admits, whatever the source's gate

**Date:** 2026-12-15
**Status:** Accepted — decision 1 narrowed by [ADR-0334](0334-a-run-does-not-start-without-the-copies-it-reads.md): with no year of readership the run does not start

---

## Context

ADR-0056 opens a second door to a kind's world tier: a work under the sitelinks line that the world
reads at the tier's bar admits its holder. Its decision 5 asks that a curator read every venue the
door admits, with its flags, because what no run can see arrives through it first: a museum closed
for refurbishment (Tate Liverpool), one that has not opened (the Art Mill Museum in Doha), a work
rarely on view (Dürer's *Young Hare*). ADR-0057 decision 5 asks the same of its own door, which is
not built.

When those decisions were written, the only hold a run had was its source's curation gate
(`requires_curation`, ADR-0025), which an admin sets for the whole source. So decision 5 tied the door
to the gate: an admin turns the gate on before the first run that opens the door, and a run opens it
only while the gate is on (`readershipDoorFor` asked `gateIsOn()`). ADR-0164 decision 1 says the same
of Archaeology's finds door: "The door is shut while the source's curator gate is off."

Two things have changed since.

- **A run can hold one arrival.** The upsert inserts a new membership `pending` when the run marks it
  (`arrivesHeld`, `experienceUpsert.ts`), whatever the source's gate. A delisted World Heritage site
  taken in from Wikidata arrives that way (`delistedSites.ts`).
- **A database is built with its gates off.** A build from an empty database has no curator, so it
  clears each gated source's gate for its runs and sets it back after them (ADR-0257 decision 5,
  `BUILD_GATE=off`). The door then stays shut through every run of the build.

The rebuild of 2026-12-15 measured the result against the dev database, whose gates are on (#2129):

| | Build from empty | Dev |
|---|---:|---:|
| Art Museums admitted | 98 | 177 |
| of them through the door (`held-work`) | 0 | 79 (71 still pending) |
| Archaeology admissions through the door | 13 | 38 |

All 79 museums missing from the build are dev's door admissions, and dev's latest run saw every one
of them again. The build reads the same works with the same twelve months of readership: the
Thyssen-Bornemisza through Dalí's *Dream Caused by the Flight of a Bee* (107,392 views a year),
Kelvingrove through Dalí's *Christ of Saint John of the Cross* (188,706), the Peggy Guggenheim
Collection through Magritte's *Empire of Lights* (111,149). What the catalogue holds depended on
how the database was built, which no product decision asked for.

## Decision

This narrows the mechanism of ADR-0056 decision 5, ADR-0057 decision 5 and ADR-0164 decision 1.
What they ask stands: a curator reads every venue the door admits, with its flags.

**1. The door reads the year whatever the source's gate says.** `readershipDoorFor` does not ask the
gate. The door stays shut only where no year of readership is read (#1650). It is shut then for every
source, and the run's log says so.

**2. A venue the door alone admits arrives held for a curator, whatever the source's gate.** The
pipeline marks it (`doorArrival`). The writer passes the mark to the upsert (`arrivesHeld`), which
inserts the membership `pending`, with no `published_at`. That is the insert a gated source's
arrival goes through. The curator's question is the same as before: the work, its year's reading and
the burst flag, on the membership's `admission_code` (`held-work`). This adds no state, column,
table or move: `CURATION_MOVES` (`@tyr/shared/lifecycle`) is unchanged.

**3. Everything else the gate decided, it still decides.** These follow the source's gate as before:
- a venue the line admits, which arrives `pending` under a gated source and published otherwise;
- the works and links a venue brings, which arrive held under a gated source
  (`workArrivesHeldSql` in `treasureWriter.ts`, over `contentArrivesHeldSql`);
- a change to a visible work's name, makers, date or picture, which a gated source holds for a
  curator (`HELD_WORK`).

The Iconic badge was never the gate's. A work's `is_iconic` is a measurement, like its sitelinks
count, and the treasure writer writes it on a stored work under every source, the door's badge
(`readIconic`) as much as the line's. This ADR leaves it so. A membership that exists keeps its
state, as it does on every run.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the coupling, and have the build keep its gates on (`BUILD_GATE=keep`) | Every arrival of a gated source would wait, and a database with no curator would hold its whole catalogue. ADR-0257 decision 5 rejected that for a build. The door needs a hold of its own, not the source's. |
| Open the door with the gate off and publish what it admits | Contradicts ADR-0056 decision 5. Tate Liverpool, closed for refurbishment until 2027, and the Art Mill Museum, not yet open, would reach a traveller without a curator having read them. |
| Hold every arrival coded `held-work` | The code is a reason, not a hold. It also names ADR-0103's museum, held for a famous find no kind shows, which is no door arrival. The door marks what it admitted instead. |
| A state or column of its own for a door arrival | `pending` already says that a person has not read it, and `admission_code` already says why it is in. The transition regime (#2646) allows no new state, column or table in an area not yet moved. |
| Hold a membership that exists when the door brings it back | `CURATION_MOVES` has no move from `auto` to `pending` (ADR-0070). A run never hides what a reader can see. |

## Consequences

**Positive:**
- A database built from empty admits through the door what a gated one does. The 79 museums the
  build lost arrive there, held for the curator of the database the build becomes.
- The door's arrivals wait for a person on every source, gated or not. The rule of ADR-0056
  decision 5 no longer depends on an admin having turned a gate on first.
- No run logs "The readership door is shut: the source's curator gate is off" any more.

**Negative / Trade-offs:**
- A build's door arrivals wait in a database that has no curator yet. They are the review queue's
  first work once the database has curators, and a visitor sees none of them until then. On dev, 71
  of the 79 still wait.
- The door now opens under an ungated source too, so its Iconic badge reaches works there that it
  did not reach before. A curator does not read the badge on any source, the line's included.
- A place that the line admitted and published, that a later run refused and that the door then brings
  back is restored as it stood. It is not held, because the run restores an admission and inserts no
  membership.
- Some arrivals under a kind's line still rely on their source's gate for a curator's reading:
  - ADR-0103's museum, held for a famous find no kind shows;
  - Archaeology's antiquities departments (ADR-0058 decision 2);
  - a place the frame of ADR-0175 admits under the editions line by a guide's mark or its readers
    (ADR-0161 decision 2 and ADR-0167, as ADR-0175 took them in).

  This ADR leaves them as they are. A build with its gates off publishes them unread.

## References

- Narrows: ADR-0056 decision 5 (and its amendment "Decision 5 as a run checks it"), ADR-0164
  decision 1 ("The door is shut while the source's curator gate is off"); amends ADR-0057 decision 5
  while it is Draft
- Related ADRs: ADR-0025, ADR-0070, ADR-0162, ADR-0165, ADR-0257
- Related docs: `docs/tech/experiences.md` § Art Museums, § Archaeology
- Issues: #3050, #2129
