# ADR-0340: A version of a series readers see is shown at once

**Date:** 2026-12-28
**Status:** Accepted
**Narrows:** [ADR-0230](0230-a-museums-first-works-pass-the-gate.md) decision 2

---

## Context

A version the artist made again is a work of its own (ADR-0225 decision 26). Matisse's *Dance* is
one work in the catalogue, linked to MoMA and to the Hermitage, and both museums show the
Hermitage's picture and year. The run now writes the version each museum holds in place of the
series (#1733): *Dance (I)*, 1909, at MoMA and *Dance II*, 1910, at the Hermitage.

ADR-0230 decision 2 holds a work that arrives where a reader already sees works of the same
source. Each version is such an arrival. Read over the development catalogue on 2026-12-28, the
rule puts 22 versions in place of 10 series at 17 museums. Held, each would wait for a curator,
and the series, with a picture that belongs to another museum, would stay on show until then.

The gate asks about what a visible place has gained. A version adds nothing to the museum. It
corrects a work readers already see there, from the same source that placed the series.

## Decision

The maintainer decided this on 2026-12-28.

**1. A version that takes the place of a series readers see at that museum passes the gate.** The
version's work and its link are written `auto` on insert. Readers see the series there when its
link is offered and published (`linkedForReaderSql`) and its work is published. The answer is read
once per museum, before the first work is written, as ADR-0230 decision 1 reads its own.

**2. The series leaves in the same run.** Its link is withdrawn once a version of it is readable
at the museum, under the works floor as every withdrawal is (ADR-0044). While no version is
readable there, the series stays on show.

**3. Everywhere else the version meets the gate as any new work.** That is so where the series'
link at the museum waits for a curator, was refused or is already withdrawn. A link of the version
that a curator refused stays refused.

**4. The rule moves no stored row.** A version stored `pending` keeps that state, since there is no
`pending` to `auto` move (ADR-0070). A version that passed keeps `auto` on a later run, when the
series is no longer on show.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Hold all 22 versions for a curator, as ADR-0230 decision 2 does | A picture of another museum's painting stays on show until each card is answered, and the card asks about a correction the source already states. |
| Pass a version wherever the run places one | Where a curator refused the series, or has not read it yet, readers see nothing to correct, and the version would come in past an open or answered question. |
| Publish a version already stored `pending` | That needs the `pending` to `auto` move ADR-0070 refuses. |

## Consequences

**Positive:**
- A visitor to MoMA's page sees *Dance (I)* with its own year and picture after one run, and no
  curator is asked.
- The museum never shows a gap: the series goes only once a version is readable there.

**Negative / Trade-offs:**
- A wrong version reaches readers without a look, as a wrong first work does (ADR-0230). A curator
  can correct its fields but not refuse it, since only an unread work is refused (ADR-0053). It
  leaves the wall once the source no longer places it there (ADR-0044).
- On a run the works floor stops from withdrawing, the version and the series are both on show
  until the next run that may withdraw.
- A new version written first at a museum where the series waits is stored `pending`. It then waits
  for a curator at every museum, and the series stays on show where it was.

## References

- Related ADRs: ADR-0230 (the gate over works, narrowed here), ADR-0231 (a source's first works),
  ADR-0225 decision 26 (a version is a work of its own), ADR-0044 (withdrawal and its floor),
  ADR-0053 (a curator's refusal), ADR-0070 (the moves the gate allows)
- Related docs: `docs/tech/experiences.md` § Art Museums
- PR / issue: #1733
