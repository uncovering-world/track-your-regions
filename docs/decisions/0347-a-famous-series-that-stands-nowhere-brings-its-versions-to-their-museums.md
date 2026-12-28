# ADR-0347: A famous series that stands nowhere brings its versions to their museums

**Date:** 2026-12-28
**Status:** Accepted
**Narrows:** [ADR-0345](0345-a-famous-work-no-source-places-is-asked-about-on-a-card-of-its-own.md) decision 2

---

## Context

Cézanne painted *The Card Players* five times. Wikidata has an item for the series, which 35 Wikipedias write about, and one for each
painting. The series' item leads to no museum we show, and the paintings have one Wikipedia article or none, so the museums' run placed the
series nowhere and never read the paintings. ADR-0345 decision 2 then asks a curator where the series is shown. The question takes one
place, and the paintings hang in four museums that visitors can enter.

Measured on 2026-12-28 by the museums' run on a copy of the development catalogue, 3 of the 34 works to be asked about are such series:
*The Card Players*, *The Execution of Emperor Maximilian* and Monet's *Water Lilies*.

A version the artist made again is a work of its own (ADR-0225 decision 26, confirmed by the maintainer on 2026-11-17). The run already
shows it in the series' place, where the series hangs in several museums (ADR-0340).

## Decision

**1. A painting series at the museums' fame line that the run places nowhere brings its versions.** Each goes to the museum its own item
names, with its own name, year and picture, and with the fame of the series, as a version that takes a series' place has.

**2. Such a series is not asked about.** Where at least one version stands in a museum, the source has answered. Where none does, the
series is asked about as ADR-0345 says.

**3. It admits no museum.** A version goes to the museums the run admits for their other works, and to those its source already holds.

**4. Each version meets the gate as any new work.** Nothing of the series was on show there, so ADR-0340 decision 3 holds.

Decisions 1 and 2 follow from the maintainer's rule on versions. Decisions 3 and 4 keep what ADR-0340 and the admission rules say.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Leave the question to a curator | One answer places the series in one museum, with a picture that belongs to another |
| Let the curator name several places | The curator would copy by hand what the paintings' items already state |
| Keep the question and only leave out the series | Nobody would place the paintings, since each is below the fame line |

## Consequences

- A visitor to the Courtauld Gallery finds its *Card Players* there, and so does one to the Metropolitan Museum, once a curator has passed them.
- A version Wikidata does not name, or names without a museum, stays unknown and is not asked about.
- A work that only says it is part of the series counts as its version and gets the series' fame, a study included.

## References

- Related ADRs: ADR-0225 decision 26, ADR-0340, ADR-0345
- Related docs: `docs/tech/experiences.md` § Art Museums
- PR / issue: #1733, #1751
